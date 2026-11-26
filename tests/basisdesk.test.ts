import { describe, expect, it } from 'vitest';
import snapshot from '../src/data/fallbackSnapshot.json';
import {
  analyzeMirrorUsdcRoutes,
  analyzeSodexMarkets,
  annualizeFundingPct,
  buildQuantDeskMemo,
  classifyAsset,
  computeSpreadBps,
  extractSsiAndEtfSpotItems,
} from '../src/engine/quantEngine';
import {
  buildExecutionArtifacts,
  evaluatePreTradeRisk,
  resolveMarginTier,
  snapDownToStep,
  snapToTick,
} from '../src/engine/riskGate';
import { buildBaselineMacroState } from '../src/services/sosovalueClient';
import type {
  AssetConfigRaw,
  PerpSymbolRaw,
  PerpTickerRaw,
  SpotSymbolRaw,
  SpotTickerRaw,
} from '../src/types';

const perpsTickers = snapshot.perpsTickers as unknown as PerpTickerRaw[];
const perpsSymbols = snapshot.perpsSymbols as unknown as PerpSymbolRaw[];
const spotTickers = snapshot.spotTickers as unknown as SpotTickerRaw[];
const spotSymbols = snapshot.spotSymbols as unknown as SpotSymbolRaw[];
const usdcConfig = snapshot.usdcConfig as unknown as AssetConfigRaw;

describe('BasisDesk Quantitative Engine (Live SoDEX Snapshot)', () => {
  const markets = analyzeSodexMarkets(perpsTickers, perpsSymbols, spotTickers, spotSymbols);
  const ssiItems = extractSsiAndEtfSpotItems(spotTickers, spotSymbols);
  const macro = buildBaselineMacroState(markets, ssiItems);

  it('classifies tokenized equities, commodities, ETFs, and crypto accurately', () => {
    expect(classifyAsset('NVDA')).toBe('TOKENIZED_EQUITY');
    expect(classifyAsset('AMD')).toBe('TOKENIZED_EQUITY');
    expect(classifyAsset('SPCX')).toBe('TOKENIZED_EQUITY');
    expect(classifyAsset('XAUT')).toBe('COMMODITY_RWA');
    expect(classifyAsset('BRENTOIL')).toBe('COMMODITY_RWA');
    expect(classifyAsset('MAG7ssi')).toBe('INDEX_ETF');
    expect(classifyAsset('BTC')).toBe('CRYPTO');
  });

  it('annualizes hourly funding rates (fundingInterval = 3600s) accurately', () => {
    // 0.0000125 per hour * 24 * 365 = 10.95% APR
    expect(annualizeFundingPct(0.0000125, 3600)).toBeCloseTo(10.95, 2);
    // 0.0001 per 8h = 10.95% APR
    expect(annualizeFundingPct(0.0001, 28800)).toBeCloseTo(10.95, 2);
  });

  it('computes bid-ask spread in basis points cleanly', () => {
    expect(computeSpreadBps(99.95, 100.05)).toBeCloseTo(10.0, 2);
    expect(computeSpreadBps(0, 100)).toBe(0);
  });

  it('matches live SoDEX Spot <-> Perp overlaps across Crypto, Equities, Gold, and SOSO', () => {
    expect(markets.length).toBeGreaterThanOrEqual(80);
    const overlaps = markets.filter((m) => m.hasSpotPair);
    expect(overlaps.length).toBeGreaterThanOrEqual(25);

    const btc = markets.find((m) => m.symbol === 'BTC-USD');
    expect(btc?.hasSpotPair).toBe(true);
    expect(btc?.spotSymbol).toBe('vBTC_vUSDC');

    const nvda = markets.find((m) => m.symbol === 'NVDA-USD');
    expect(nvda?.hasSpotPair).toBe(true);
    expect(nvda?.category).toBe('TOKENIZED_EQUITY');

    const xaut = markets.find((m) => m.symbol === 'XAUT-USD');
    expect(xaut?.hasSpotPair).toBe(true);
    expect(xaut?.spotSymbol).toBe('vXAUt_vUSDC');
    expect(xaut?.category).toBe('COMMODITY_RWA');

    const amd = markets.find((m) => m.symbol === 'AMD-USD');
    expect(amd?.hasSpotPair).toBe(true);
    expect(amd?.spotSymbol).toBe('vAMD_vUSDC');
  });

  it('extracts live SoSoValue SSI Index tokens & tokenized ETFs from SoDEX spot', () => {
    expect(ssiItems.length).toBeGreaterThanOrEqual(8);
    const names = ssiItems.map((i) => i.symbol);
    expect(names).toContain('vMAG7ssi_vUSDC');
    expect(names).toContain('vDEFIssi_vUSDC');
    expect(names).toContain('vMEMEssi_vUSDC');
    expect(names).toContain('WSOSO_vUSDC');
  });

  it('ranks Mirror Protocol USDC capital routes identifying BASE $0 bridge & SOL 60s speed', () => {
    const routes = analyzeMirrorUsdcRoutes(usdcConfig);
    expect(routes.length).toBeGreaterThanOrEqual(7);
    const baseBridge = routes.find((r) => r.chainName === 'BASE_ETH' && r.channel === 'BRIDGE');
    expect(baseBridge?.isZeroFee).toBe(true);
    expect(baseBridge?.withdrawFeeUsd).toBe(0);

    const sol = routes.find((r) => r.chainName === 'SOL');
    expect(sol?.isFastest).toBe(true);
    expect(sol?.estimatedDepositSeconds).toBe(60);
  });

  it('builds a coherent Desk Strategist Memo grounded in live market data', () => {
    const btc = markets.find((m) => m.symbol === 'BTC-USD')!;
    const memo = buildQuantDeskMemo(btc, macro);
    expect(memo.bullets).toHaveLength(3);
    expect(memo.headline).toContain('BTC-USD');
    expect(memo.riskNote.length).toBeGreaterThan(20);
  });
});

describe('BasisDesk 4-Gate Pre-Trade Risk Control Engine', () => {
  const markets = analyzeSodexMarkets(perpsTickers, perpsSymbols, spotTickers, spotSymbols);
  const btc = markets.find((m) => m.symbol === 'BTC-USD')!;
  const aapl = markets.find((m) => m.symbol === 'AAPL-USD')!;

  it('snaps quantities down to stepSize and prices cleanly to tickSize', () => {
    expect(snapDownToStep(1.2349, 0.001)).toBeCloseTo(1.234, 6);
    expect(snapToTick(100.126, 0.01)).toBeCloseTo(100.13, 6);
  });

  it('resolves exact SoDEX marginTier based on position notional', () => {
    const tier1 = resolveMarginTier(aapl.marginTiers, 50_000);
    expect(tier1.maxLeverage).toBe(10);
    const tier2 = resolveMarginTier(aapl.marginTiers, 500_000);
    expect(tier2.maxLeverage).toBe(5);
  });

  it('PASSES safe 2x cash-and-carry ticket on BTC-USD and generates SDK export artifacts', () => {
    const input = {
      symbol: btc.symbol,
      strategy: 'DELTA_NEUTRAL_CARRY' as const,
      notionalUsd: 5000,
      leverage: 2,
      maxSpreadBps: 50,
      stopLossPct: 10,
      useMakerLimit: true,
    };
    const ev = evaluatePreTradeRisk(btc, input);
    expect(ev.canArm).toBe(true);
    expect(ev.overall).not.toBe('BLOCK');
    expect(ev.checks.every((c) => c.status !== 'BLOCK')).toBe(true);
    expect(ev.checksum).toMatch(/^BD-[0-9A-F]{8}$/);

    const { pythonSdkSnippet, jsonPayload } = buildExecutionArtifacts(btc, input, ev);
    expect(pythonSdkSnippet).toContain('mainnet-gw.sodex.dev');
    expect(pythonSdkSnippet).toContain(ev.checksum);
    const parsed = JSON.parse(jsonPayload) as { legs: Array<{ venue: string }> };
    expect(parsed.legs).toHaveLength(2);
    expect(parsed.legs[0].venue).toBe('SODEX_SPOT');
    expect(parsed.legs[1].venue).toBe('SODEX_PERPS');
  });

  it('BLOCKS excessive leverage above live SoDEX marginTier cap', () => {
    const ev = evaluatePreTradeRisk(aapl, {
      symbol: aapl.symbol,
      strategy: 'PERP_SHORT',
      notionalUsd: 20_000,
      leverage: 20, // AAPL-USD maxLeverage is 10
      maxSpreadBps: 100,
      stopLossPct: 5,
      useMakerLimit: true,
    });
    expect(ev.canArm).toBe(false);
    expect(ev.overall).toBe('BLOCK');
    const marginGate = ev.checks.find((c) => c.id === 'MARGIN_TIER');
    expect(marginGate?.status).toBe('BLOCK');
  });

  it('BLOCKS notional below SoDEX minNotional or above single-order maxNotional', () => {
    const tooSmall = evaluatePreTradeRisk(aapl, {
      symbol: aapl.symbol,
      strategy: 'PERP_SHORT',
      notionalUsd: 3, // minNotional = 10
      leverage: 2,
      maxSpreadBps: 100,
      stopLossPct: 10,
      useMakerLimit: true,
    });
    expect(tooSmall.canArm).toBe(false);
    expect(tooSmall.checks.find((c) => c.id === 'SYMBOL_SPEC')?.status).toBe('BLOCK');

    const tooBig = evaluatePreTradeRisk(aapl, {
      symbol: aapl.symbol,
      strategy: 'PERP_SHORT',
      notionalUsd: 500_000, // maxNotional = 125000
      leverage: 2,
      maxSpreadBps: 100,
      stopLossPct: 10,
      useMakerLimit: true,
    });
    expect(tooBig.canArm).toBe(false);
    expect(tooBig.checks.find((c) => c.id === 'SYMBOL_SPEC')?.status).toBe('BLOCK');
  });

  it('BLOCKS delta-neutral carry when selected perp has no native SoDEX spot pair', () => {
    const perpOnly = markets.find((m) => !m.hasSpotPair)!;
    const ev = evaluatePreTradeRisk(perpOnly, {
      symbol: perpOnly.symbol,
      strategy: 'DELTA_NEUTRAL_CARRY',
      notionalUsd: 2000,
      leverage: 2,
      maxSpreadBps: 200,
      stopLossPct: 10,
      useMakerLimit: true,
    });
    expect(ev.canArm).toBe(false);
    expect(ev.checks.find((c) => c.id === 'SYMBOL_SPEC')?.status).toBe('BLOCK');
  });

  it('BLOCKS directional trade whose stop-loss lies beyond liquidation distance', () => {
    const ev = evaluatePreTradeRisk(btc, {
      symbol: btc.symbol,
      strategy: 'PERP_LONG',
      notionalUsd: 5000,
      leverage: 8, // ~12% liq distance
      maxSpreadBps: 100,
      stopLossPct: 20, // stop-loss outside liquidation!
      useMakerLimit: true,
    });
    expect(ev.canArm).toBe(false);
    expect(ev.checks.find((c) => c.id === 'LIQ_BUFFER')?.status).toBe('BLOCK');
  });

  it('BLOCKS order when live orderbook spread exceeds user Spread Guard', () => {
    const wideSpreadMarket = { ...btc, perpSpreadBps: 45 };
    const ev = evaluatePreTradeRisk(wideSpreadMarket, {
      symbol: btc.symbol,
      strategy: 'PERP_SHORT',
      notionalUsd: 5000,
      leverage: 2,
      maxSpreadBps: 10,
      stopLossPct: 10,
      useMakerLimit: true,
    });
    expect(ev.canArm).toBe(false);
    expect(ev.checks.find((c) => c.id === 'SPREAD_CARRY')?.status).toBe('BLOCK');
  });
});
