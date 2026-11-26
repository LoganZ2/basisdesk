import type {
  AnalyzedMarket,
  AssetCategory,
  AssetConfigRaw,
  DeskMemo,
  MirrorRouteSummary,
  PerpSymbolRaw,
  PerpTickerRaw,
  SoSoValueMacroState,
  SpotSymbolRaw,
  SpotTickerRaw,
  SsiIndexSpotItem,
} from '../types';

const TOKENIZED_EQUITIES = new Set([
  'AAPL', 'GOOGL', 'MSFT', 'AMZN', 'META', 'NVDA', 'AMD', 'TSLA', 'TSM', 'MU',
  'INTC', 'AVGO', 'MRVL', 'MSTR', 'COIN', 'HOOD', 'CRWD', 'CRWV', 'NKE', 'MCD',
  'NBIS', 'SPCX', 'ANT', 'SKHX', 'SKHY', 'SAMSUNG', 'CXMT', 'SNDK', 'KORU',
  'MINIMAX', 'ZHIPU', 'NIULAI', 'CRCL', 'CL', 'STRC', 'LITE',
]);

const COMMODITIES_RWA = new Set([
  'XAUT', 'PAXG', 'BRENTOIL', 'WTIOIL', 'COPPER', 'SILVER', 'GOLD', 'OIL', 'NATGAS',
]);

const INDEX_ETFS = new Set([
  'USTECH100', 'SPX500', 'EWY', 'QQQ', 'VOO', 'VGT', 'SMH', 'SCHD', 'VYM', 'BOXX',
  'MAG7SSI', 'DEFISSI', 'MEMESSI', 'USSI',
]);

export function classifyAsset(baseCoin: string): AssetCategory {
  const upper = baseCoin.toUpperCase().replace(/^V/, '');
  if (INDEX_ETFS.has(upper) || upper.endsWith('SSI')) return 'INDEX_ETF';
  if (COMMODITIES_RWA.has(upper)) return 'COMMODITY_RWA';
  if (TOKENIZED_EQUITIES.has(upper)) return 'TOKENIZED_EQUITY';
  return 'CRYPTO';
}

export function annualizeFundingPct(fundingRatePerPeriod: number, fundingIntervalSec: number): number {
  const safeInterval = fundingIntervalSec > 0 ? fundingIntervalSec : 3600;
  const periodsPerYear = (365 * 86400) / safeInterval;
  return fundingRatePerPeriod * periodsPerYear * 100;
}

export function computeSpreadBps(bidPx: number, askPx: number): number {
  if (!(bidPx > 0) || !(askPx > 0) || askPx < bidPx) return 0;
  const mid = (bidPx + askPx) / 2;
  return ((askPx - bidPx) / mid) * 10_000;
}

export function analyzeSodexMarkets(
  perpsTickers: PerpTickerRaw[],
  perpsSymbols: PerpSymbolRaw[],
  spotTickers: SpotTickerRaw[],
  spotSymbols: SpotSymbolRaw[],
): AnalyzedMarket[] {
  const perpSymByName = new Map(perpsSymbols.map((s) => [s.name.toUpperCase(), s]));
  const spotTickerByName = new Map(spotTickers.map((t) => [t.symbol.toUpperCase(), t]));

  // Map normalized base coin -> SpotSymbolRaw (e.g. "BTC" -> vBTC_vUSDC, "SOSO" -> WSOSO_vUSDC)
  const spotByBase = new Map<string, SpotSymbolRaw>();
  for (const s of spotSymbols) {
    const base = s.displayName.split('/')[0].trim().toUpperCase();
    spotByBase.set(base, s);
  }

  const results: AnalyzedMarket[] = [];

  for (const ticker of perpsTickers) {
    const spec = perpSymByName.get(ticker.symbol.toUpperCase());
    if (!spec) continue;

    const lastPx = Number(ticker.lastPx) || Number(ticker.markPrice) || 0;
    const bidPx = Number(ticker.bidPx) || lastPx;
    const askPx = Number(ticker.askPx) || lastPx;
    const markPrice = Number(ticker.markPrice) || lastPx;
    const indexPrice = Number(ticker.indexPrice) || markPrice;
    const volume24hUsd = Number(ticker.quoteVolume) || 0;
    const openInterestUsd = (Number(ticker.openInterest) || 0) * markPrice;
    const fundingRatePerPeriod = Number(ticker.fundingRate) || 0;
    const fundingIntervalSec = spec.fundingInterval || 3600;
    const fundingAprPct = annualizeFundingPct(fundingRatePerPeriod, fundingIntervalSec);
    const markIndexBasisBps = indexPrice > 0 ? ((markPrice - indexPrice) / indexPrice) * 10_000 : 0;
    const perpSpreadBps = computeSpreadBps(bidPx, askPx);
    const makerFeeBps = (Number(spec.makerFee) || 0.00012) * 10_000;
    const takerFeeBps = (Number(spec.takerFee) || 0.0004) * 10_000;

    const matchedSpotSpec = spotByBase.get(spec.baseCoin.toUpperCase());
    const matchedSpotTicker = matchedSpotSpec
      ? spotTickerByName.get(matchedSpotSpec.name.toUpperCase())
      : undefined;

    const hasSpotPair = Boolean(matchedSpotSpec && matchedSpotTicker && Number(matchedSpotTicker.lastPx) > 0);
    const spotLastPx = matchedSpotTicker ? Number(matchedSpotTicker.lastPx) : undefined;
    const spotBidPx = matchedSpotTicker ? Number(matchedSpotTicker.bidPx) || spotLastPx : undefined;
    const spotAskPx = matchedSpotTicker ? Number(matchedSpotTicker.askPx) || spotLastPx : undefined;
    const spotVolume24hUsd = matchedSpotTicker ? Number(matchedSpotTicker.quoteVolume) || 0 : undefined;
    const spotSpreadBps =
      spotBidPx && spotAskPx ? computeSpreadBps(spotBidPx, spotAskPx) : undefined;
    const spotTakerFeeBps = matchedSpotSpec ? (Number(matchedSpotSpec.takerFee) || 0.00065) * 10_000 : undefined;
    const spotMakerFeeBps = matchedSpotSpec ? (Number(matchedSpotSpec.makerFee) || 0.00035) * 10_000 : undefined;

    // Positive basis means Perp Bid trades richer than Spot Ask (ideal for Long Spot + Short Perp)
    const spotPerpBasisBps =
      hasSpotPair && spotAskPx && spotAskPx > 0
        ? ((bidPx - spotAskPx) / spotAskPx) * 10_000
        : undefined;

    const periodsPerDay = 86400 / (fundingIntervalSec > 0 ? fundingIntervalSec : 3600);
    const dailyFundingBps = Math.abs(fundingRatePerPeriod) * periodsPerDay * 10_000;

    // Round-trip cost: for Spot-hedged cash-and-carry = 2*(perpTaker + spotTaker) + perpSpread + spotSpread
    // For directional perp monitor = 2*perpTaker + perpSpread
    const roundTripCostBps = hasSpotPair
      ? 2 * (takerFeeBps + (spotTakerFeeBps ?? 6.5)) + perpSpreadBps + (spotSpreadBps ?? 0)
      : 2 * takerFeeBps + perpSpreadBps;

    const netCarry30dBps =
      dailyFundingBps * 30 +
      (hasSpotPair && fundingRatePerPeriod > 0 && spotPerpBasisBps !== undefined ? spotPerpBasisBps : 0) -
      roundTripCostBps;
    const net30dCarryPct = netCarry30dBps / 100;

    const effectiveBreakEvenCost =
      hasSpotPair && fundingRatePerPeriod > 0 && spotPerpBasisBps !== undefined
        ? Math.max(0, roundTripCostBps - spotPerpBasisBps)
        : roundTripCostBps;

    const breakEvenDays =
      dailyFundingBps > 0.05 ? effectiveBreakEvenCost / dailyFundingBps : null;

    const recommendedStrategy: AnalyzedMarket['recommendedStrategy'] =
      hasSpotPair && fundingRatePerPeriod > 0
        ? 'CASH_AND_CARRY_SHORT_PERP'
        : fundingRatePerPeriod < 0
          ? 'REVERSE_CARRY_LONG_PERP'
          : 'PERP_DIRECTIONAL_MONITOR';

    // Quality score 0..100 favoring high annualized carry, spot-hedgeable pairs, tight spreads, real 24h liquidity
    const aprComponent = Math.min(42, Math.abs(fundingAprPct) * 0.45);
    const liquidityComponent = Math.min(26, Math.log10(Math.max(100, volume24hUsd + 100)) * 4.2);
    const spreadPenalty = Math.min(25, (perpSpreadBps + (spotSpreadBps ?? 0)) * 0.4);
    const spotHedgeBonus = hasSpotPair && fundingRatePerPeriod > 0 ? 18 : hasSpotPair ? 8 : 0;
    const breakEvenBonus = breakEvenDays !== null && breakEvenDays <= 3 ? 14 : breakEvenDays !== null && breakEvenDays <= 10 ? 7 : 0;
    const carryQualityScore = Math.max(
      0,
      Math.min(100, Math.round(aprComponent + liquidityComponent + spotHedgeBonus + breakEvenBonus - spreadPenalty)),
    );

    results.push({
      symbol: ticker.symbol,
      baseCoin: spec.baseCoin,
      category: classifyAsset(spec.baseCoin),
      status: spec.status,
      lastPx,
      bidPx,
      askPx,
      markPrice,
      indexPrice,
      changePct: Number(ticker.changePct) || 0,
      volume24hUsd,
      openInterestUsd,
      fundingRatePerPeriod,
      fundingIntervalSec,
      fundingAprPct,
      nextFundingTime: ticker.nextFundingTime,
      markIndexBasisBps,
      perpSpreadBps,
      makerFeeBps,
      takerFeeBps,
      maxLeverage: spec.maxLeverage,
      minNotional: Number(spec.minNotional) || 10,
      maxNotional: Number(spec.maxNotional) || 0,
      tickSize: Number(spec.tickSize) || 0.01,
      stepSize: Number(spec.stepSize) || 0.001,
      minQuantity: Number(spec.minQuantity) || 0.001,
      pricePrecision: spec.pricePrecision,
      quantityPrecision: spec.quantityPrecision,
      marginTiers: spec.marginTiers,
      hasSpotPair,
      spotSymbol: matchedSpotSpec?.name,
      spotDisplayName: matchedSpotSpec?.displayName,
      spotLastPx,
      spotBidPx,
      spotAskPx,
      spotVolume24hUsd,
      spotSpreadBps,
      spotTakerFeeBps,
      spotMakerFeeBps,
      spotPerpBasisBps,
      recommendedStrategy,
      roundTripCostBps,
      dailyFundingBps,
      breakEvenDays,
      net30dCarryPct,
      carryQualityScore,
    });
  }

  return results.sort((a, b) => b.carryQualityScore - a.carryQualityScore || b.volume24hUsd - a.volume24hUsd);
}

const SSI_METADATA: Record<
  string,
  { kind: SsiIndexSpotItem['kind']; description: string }
> = {
  vMAG7ssi_vUSDC: {
    kind: 'SSI_INDEX',
    description: 'SoSoValue Magnificent 7 Crypto Index (market-cap weighted top-7 protocols)',
  },
  vDEFIssi_vUSDC: {
    kind: 'SSI_INDEX',
    description: 'SoSoValue DeFi Sector Index tracking leading on-chain liquidity protocols',
  },
  vMEMEssi_vUSDC: {
    kind: 'SSI_INDEX',
    description: 'SoSoValue High-Beta Meme Basket Index with automatic monthly rebalance',
  },
  vUSSI_vUSDC: {
    kind: 'SSI_INDEX',
    description: 'SoSoValue US-Domiciled Crypto Assets Index (policy & ETF beneficiary basket)',
  },
  WSOSO_vUSDC: {
    kind: 'ECOSYSTEM_TOKEN',
    description: 'Wrapped SoSoValue Governance & Ecosystem Token on ValueChain',
  },
  vVOO_vUSDC: {
    kind: 'TOKENIZED_ETF',
    description: 'Tokenized S&P 500 Equity Benchmark ETF (24/7 on-chain settlement)',
  },
  vQQQ_vUSDC: {
    kind: 'TOKENIZED_ETF',
    description: 'Tokenized Nasdaq-100 Growth Tech ETF on SoDEX Spot',
  },
  vSMH_vUSDC: {
    kind: 'TOKENIZED_ETF',
    description: 'Tokenized Semiconductor Sector ETF (NVDA / TSM / AMD / AVGO proxy)',
  },
  vVGT_vUSDC: {
    kind: 'TOKENIZED_ETF',
    description: 'Tokenized US Information Technology ETF',
  },
  vBOXX_vUSDC: {
    kind: 'TOKENIZED_ETF',
    description: 'Tokenized T-Bill Box-Spread Yield Cash-Equivalent Collateral',
  },
};

export function extractSsiAndEtfSpotItems(
  spotTickers: SpotTickerRaw[],
  spotSymbols: SpotSymbolRaw[],
): SsiIndexSpotItem[] {
  const symMap = new Map(spotSymbols.map((s) => [s.name, s]));
  const items: SsiIndexSpotItem[] = [];

  for (const ticker of spotTickers) {
    const meta = SSI_METADATA[ticker.symbol];
    if (!meta) continue;
    const sym = symMap.get(ticker.symbol);
    const bid = Number(ticker.bidPx) || Number(ticker.lastPx) || 0;
    const ask = Number(ticker.askPx) || Number(ticker.lastPx) || 0;
    items.push({
      symbol: ticker.symbol,
      displayName: sym?.displayName ?? ticker.symbol,
      kind: meta.kind,
      description: meta.description,
      lastPx: Number(ticker.lastPx) || 0,
      changePct: Number(ticker.changePct) || 0,
      volume24hUsd: Number(ticker.quoteVolume) || 0,
      spreadBps: computeSpreadBps(bid, ask),
    });
  }

  return items.sort((a, b) => {
    const rank = { SSI_INDEX: 0, ECOSYSTEM_TOKEN: 1, TOKENIZED_ETF: 2 };
    return rank[a.kind] - rank[b.kind] || b.volume24hUsd - a.volume24hUsd;
  });
}

export function analyzeMirrorUsdcRoutes(usdcConfig: AssetConfigRaw): MirrorRouteSummary[] {
  const rows: MirrorRouteSummary[] = [];
  for (const chain of usdcConfig.chains) {
    if (chain.bridge) {
      rows.push({
        chainName: chain.chainName,
        channel: 'BRIDGE',
        withdrawFeeUsd: Number(chain.bridge.withdrawFee) || 0,
        minDepositUsd: Number(chain.bridge.minDepositAmount) || 0,
        minWithdrawUsd: Number(chain.bridge.minWithdrawAmount) || 0,
        estimatedDepositSeconds: chain.bridge.estimatedDepositSeconds,
        allowDeposit: chain.bridge.allowDeposit,
        allowWithdraw: chain.bridge.allowWithdraw,
        tokenAddress: chain.tokenAddress ?? 'Native Gas Asset',
        bridgeAddress: chain.bridge.bridgeAddress,
        isZeroFee: Number(chain.bridge.withdrawFee) === 0,
        isFastest: false,
      });
    }
    if (chain.custody) {
      rows.push({
        chainName: chain.chainName,
        channel: 'CUSTODY',
        withdrawFeeUsd: Number(chain.custody.withdrawFee) || 0,
        minDepositUsd: Number(chain.custody.minDepositAmount) || 0,
        minWithdrawUsd: Number(chain.custody.minWithdrawAmount) || 0,
        estimatedDepositSeconds: chain.custody.estimatedDepositSeconds,
        allowDeposit: chain.custody.allowDeposit,
        allowWithdraw: chain.custody.allowWithdraw,
        tokenAddress: chain.tokenAddress ?? 'Native Gas Asset',
        isZeroFee: Number(chain.custody.withdrawFee) === 0,
        isFastest: false,
      });
    }
  }

  const minSec = Math.min(...rows.map((r) => r.estimatedDepositSeconds));
  for (const r of rows) {
    if (r.estimatedDepositSeconds === minSec) r.isFastest = true;
  }

  return rows.sort((a, b) => a.withdrawFeeUsd - b.withdrawFeeUsd || a.estimatedDepositSeconds - b.estimatedDepositSeconds);
}

export function buildQuantDeskMemo(
  market: AnalyzedMarket,
  macro: SoSoValueMacroState,
): DeskMemo {
  const absApr = Math.abs(market.fundingAprPct);
  const isPositiveCarry = market.fundingRatePerPeriod > 0;
  const breakEvenText =
    market.breakEvenDays !== null ? `${market.breakEvenDays.toFixed(1)} days` : 'N/A (near-zero funding)';

  let verdict: DeskMemo['verdict'] = 'HIGH FRICTION — MONITOR';
  if (market.hasSpotPair && isPositiveCarry && market.net30dCarryPct > 1.0 && market.perpSpreadBps <= 20) {
    verdict = 'ACTIONABLE CARRY';
  } else if (!isPositiveCarry && absApr >= 20) {
    verdict = 'NEGATIVE CARRY — REVERSE ONLY';
  } else if (market.hasSpotPair && market.net30dCarryPct > 0.25) {
    verdict = 'SELECTIVE HEDGE';
  }

  const headline = market.hasSpotPair
    ? isPositiveCarry
      ? `${market.symbol} vs ${market.spotDisplayName}: +${market.fundingAprPct.toFixed(1)}% hourly-compounded carry (${breakEvenText} break-even)`
      : `${market.symbol} trades at negative funding (${market.fundingAprPct.toFixed(1)}% APR); avoid shorting perp against spot`
    : `${market.symbol} is Perp-only on SoDEX (${market.fundingAprPct >= 0 ? '+' : ''}${market.fundingAprPct.toFixed(1)}% APR) — requires cross-venue or directional stop discipline`;

  const bullets: string[] = [
    `Microstructure: Mark ${market.markPrice.toFixed(market.pricePrecision)} vs Index ${market.indexPrice.toFixed(market.pricePrecision)} (${market.markIndexBasisBps >= 0 ? '+' : ''}${market.markIndexBasisBps.toFixed(1)} bps basis), live top-of-book spread ${market.perpSpreadBps.toFixed(1)} bps.`,
    market.hasSpotPair
      ? `Cash-and-Carry Edge: Buy ${market.spotDisplayName} spot (${market.spotAskPx?.toFixed(market.pricePrecision)}) + Short ${market.symbol} perp (${market.bidPx.toFixed(market.pricePrecision)}) captures ${market.spotPerpBasisBps !== undefined ? `${market.spotPerpBasisBps >= 0 ? '+' : ''}${market.spotPerpBasisBps.toFixed(1)} bps` : '0 bps'} entry basis; round-trip taker+spread friction is ${market.roundTripCostBps.toFixed(1)} bps (${market.net30dCarryPct >= 0 ? '+' : ''}${market.net30dCarryPct.toFixed(2)}% net 30d).`
      : `Execution Cost: No native SoDEX spot hedge paired for ${market.baseCoin}; round-trip taker+spread drag is ${market.roundTripCostBps.toFixed(1)} bps with 24h volume $${(market.volume24hUsd / 1e6).toFixed(2)}M.`,
    `Macro Alignment (${macro.regimeLabel}): BTC ETF daily flow ${macro.btcEtfDailyNetFlowUsdM >= 0 ? '+' : ''}$${macro.btcEtfDailyNetFlowUsdM.toFixed(1)}M; ${market.category === 'TOKENIZED_EQUITY' ? 'tokenized stock perps exhibit elevated hourly carry during US equity market hours & off-hours dispersion.' : 'keep leverage <= 3x on carry legs to survive intraday funding flips.'}`,
  ];

  const riskNote =
    market.perpSpreadBps > 25
      ? `Spread warning (${market.perpSpreadBps.toFixed(1)} bps): switch to Post-Only Maker Limit (${market.makerFeeBps.toFixed(1)} bps fee) before arming.`
      : `Tier-1 SoDEX cap allows up to ${market.maxLeverage}x leverage; BasisDesk recommends <= 3x on delta-neutral hedges so perp margin absorbs sharp upside rallies without auto-deleveraging.`;

  return {
    verdict,
    headline,
    bullets,
    riskNote,
    source: 'QUANT_ENGINE',
  };
}
