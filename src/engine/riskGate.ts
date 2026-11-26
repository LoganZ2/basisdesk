import type {
  AnalyzedMarket,
  GateStatus,
  MarginTier,
  RiskEvaluation,
  RiskGateCheck,
  TradeTicketInput,
} from '../types';

export function resolveMarginTier(tiers: MarginTier[], notionalUsd: number): MarginTier {
  const sorted = [...tiers].sort(
    (a, b) => Number(a.maxNotionalValue) - Number(b.maxNotionalValue),
  );
  for (const tier of sorted) {
    if (notionalUsd <= Number(tier.maxNotionalValue)) {
      return tier;
    }
  }
  return (
    sorted[sorted.length - 1] ?? {
      maxNotionalValue: '1000000',
      maintenanceMarginRate: '0.05',
      maxLeverage: 5,
      maintenanceDeduction: '0',
    }
  );
}

export function snapDownToStep(value: number, step: number): number {
  if (!(step > 0)) return value;
  const inv = Math.round(1 / step);
  if (inv > 0 && Math.abs(inv * step - 1) < 1e-6) {
    return Math.floor(value * inv + 1e-9) / inv;
  }
  return Math.floor(value / step) * step;
}

export function snapToTick(price: number, tickSize: number): number {
  if (!(tickSize > 0)) return price;
  return Math.round(price / tickSize) * tickSize;
}

function deterministicChecksum(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `BD-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export function evaluatePreTradeRisk(
  market: AnalyzedMarket,
  input: TradeTicketInput,
): RiskEvaluation {
  const notionalUsd = Math.max(0, Number(input.notionalUsd) || 0);
  const leverage = Math.max(1, Number(input.leverage) || 1);
  const maxSpreadBps = Math.max(1, Number(input.maxSpreadBps) || 25);
  const stopLossPct = Math.max(0.5, Number(input.stopLossPct) || 5);

  const isDeltaNeutral = input.strategy === 'DELTA_NEUTRAL_CARRY';
  const isShortPerp = input.strategy === 'DELTA_NEUTRAL_CARRY' || input.strategy === 'PERP_SHORT';
  const refPrice = isShortPerp ? market.bidPx || market.markPrice : market.askPx || market.markPrice;
  const snappedLimitPrice = snapToTick(refPrice, market.tickSize);
  const rawQty = snappedLimitPrice > 0 ? notionalUsd / snappedLimitPrice : 0;
  const quantizedQty = snapDownToStep(rawQty, market.stepSize);

  const activeTier = resolveMarginTier(market.marginTiers, notionalUsd);
  const effectiveMaxLeverage = Math.min(market.maxLeverage, activeTier.maxLeverage);
  const mmr = Number(activeTier.maintenanceMarginRate) || 0.05;
  const deduction = Number(activeTier.maintenanceDeduction) || 0;

  const perpMarginRequiredUsd = notionalUsd / leverage;
  const spotCapitalRequiredUsd = isDeltaNeutral ? notionalUsd : 0;
  const totalCapitalRequiredUsd = perpMarginRequiredUsd + spotCapitalRequiredUsd;

  // Isolated liquidation distance: (IM - MM + deduction) / notional
  const mmUsd = Math.max(0, notionalUsd * mmr - deduction);
  const liqBufferRatio = notionalUsd > 0 ? Math.max(0, (perpMarginRequiredUsd - mmUsd) / notionalUsd) : 0;
  const liquidationBufferPct = liqBufferRatio * 100;

  const estLiquidationPrice = isShortPerp
    ? snappedLimitPrice * (1 + liqBufferRatio)
    : Math.max(0, snappedLimitPrice * (1 - liqBufferRatio));

  // Gate 1: Margin Tier & Leverage Cap
  const leverageStatus: GateStatus =
    leverage > effectiveMaxLeverage
      ? 'BLOCK'
      : isDeltaNeutral && leverage > 4
        ? 'WARN'
        : 'PASS';

  const gate1: RiskGateCheck = {
    id: 'MARGIN_TIER',
    label: 'Margin Tier & Leverage Cap',
    status: leverageStatus,
    metric: `${leverage}x / ${effectiveMaxLeverage}x max (MMR ${(mmr * 100).toFixed(1)}%)`,
    detail:
      leverage > effectiveMaxLeverage
        ? `Blocked: Requested ${leverage}x exceeds SoDEX tier cap (${effectiveMaxLeverage}x for <= $${Number(activeTier.maxNotionalValue).toLocaleString()} notional).`
        : isDeltaNeutral && leverage > 4
          ? `Warning: Carry perp legs above 4x risk short-squeeze margin calls despite spot hedge.`
          : `Within live SoDEX marginTier cap (<= $${Number(activeTier.maxNotionalValue).toLocaleString()} notional).`,
  };

  // Gate 2: Symbol Spec & Notional Limits
  const notionalBlocked =
    market.status !== 'TRADING' ||
    notionalUsd < market.minNotional ||
    (market.maxNotional > 0 && notionalUsd > market.maxNotional) ||
    quantizedQty < market.minQuantity ||
    (isDeltaNeutral && !market.hasSpotPair);

  const gate2: RiskGateCheck = {
    id: 'SYMBOL_SPEC',
    label: 'SoDEX Symbol & Hedge Rules',
    status: notionalBlocked ? 'BLOCK' : 'PASS',
    metric: `${quantizedQty.toFixed(market.quantityPrecision)} ${market.baseCoin} · step ${market.stepSize}`,
    detail:
      isDeltaNeutral && !market.hasSpotPair
        ? `Blocked: ${market.symbol} has no native SoDEX spot leg for on-venue delta-neutral carry. Switch to Perp Short/Long.`
        : market.status !== 'TRADING'
          ? `Blocked: Market status is ${market.status} (not TRADING).`
          : notionalUsd < market.minNotional
            ? `Blocked: Notional $${notionalUsd.toFixed(0)} is below SoDEX minNotional ($${market.minNotional}).`
            : market.maxNotional > 0 && notionalUsd > market.maxNotional
              ? `Blocked: Notional $${notionalUsd.toLocaleString()} exceeds single-order maxNotional ($${market.maxNotional.toLocaleString()}).`
              : quantizedQty < market.minQuantity
                ? `Blocked: Quantized size ${quantizedQty} is below minQuantity (${market.minQuantity}).`
                : `Passes live tickSize (${market.tickSize}), stepSize (${market.stepSize}), and notional corridor ($${market.minNotional}–$${market.maxNotional > 0 ? market.maxNotional.toLocaleString() : '∞'}).`,
  };

  // Gate 3: Spread Guard & Carry Economics
  const combinedSpreadBps = isDeltaNeutral
    ? market.perpSpreadBps + (market.spotSpreadBps ?? 0)
    : market.perpSpreadBps;
  const feeBpsPerSide = input.useMakerLimit
    ? market.makerFeeBps + (isDeltaNeutral ? (market.spotMakerFeeBps ?? 3.5) : 0)
    : market.takerFeeBps + (isDeltaNeutral ? (market.spotTakerFeeBps ?? 6.5) : 0);
  const estFrictionBps = 2 * feeBpsPerSide + (input.useMakerLimit ? combinedSpreadBps * 0.35 : combinedSpreadBps);
  const estRoundTripFrictionUsd = (notionalUsd * estFrictionBps) / 10_000;

  // Signed daily funding USD for chosen perp side (Short Perp receives positive funding!)
  const periodsPerDay = 86400 / (market.fundingIntervalSec > 0 ? market.fundingIntervalSec : 3600);
  const signedDailyFundingRate = (isShortPerp ? 1 : -1) * market.fundingRatePerPeriod * periodsPerDay;
  const estDailyCarryUsd = notionalUsd * signedDailyFundingRate;
  const net30dExpectedUsd = estDailyCarryUsd * 30 - estRoundTripFrictionUsd;

  const spreadStatus: GateStatus =
    combinedSpreadBps > maxSpreadBps
      ? 'BLOCK'
      : isDeltaNeutral && signedDailyFundingRate <= 0
        ? 'BLOCK'
        : net30dExpectedUsd <= 0
          ? 'WARN'
          : 'PASS';

  const gate3: RiskGateCheck = {
    id: 'SPREAD_CARRY',
    label: 'Spread Guard & Carry Edge',
    status: spreadStatus,
    metric: `${combinedSpreadBps.toFixed(1)} bps spread · $${estDailyCarryUsd >= 0 ? '+' : ''}${estDailyCarryUsd.toFixed(2)}/day`,
    detail:
      combinedSpreadBps > maxSpreadBps
        ? `Blocked: Live orderbook spread (${combinedSpreadBps.toFixed(1)} bps) exceeds your ${maxSpreadBps} bps guard.`
        : isDeltaNeutral && signedDailyFundingRate <= 0
          ? `Blocked: Funding is negative (${market.fundingAprPct.toFixed(1)}% APR) — Long Spot + Short Perp would bleed carry.`
          : net30dExpectedUsd <= 0
            ? `Warning: 30-day carry ($${(estDailyCarryUsd * 30).toFixed(2)}) does not clear estimated round-trip friction ($${estRoundTripFrictionUsd.toFixed(2)}).`
            : `Spread within ${maxSpreadBps} bps guard; projected 30d net carry $${net30dExpectedUsd >= 0 ? '+' : ''}${net30dExpectedUsd.toFixed(2)} after fees.`,
  };

  // Gate 4: Liquidation & Stop Buffer
  const liqStatus: GateStatus =
    liquidationBufferPct < 8
      ? 'BLOCK'
      : !isDeltaNeutral && stopLossPct >= liquidationBufferPct
        ? 'BLOCK'
        : liquidationBufferPct < 14
          ? 'WARN'
          : 'PASS';

  const gate4: RiskGateCheck = {
    id: 'LIQ_BUFFER',
    label: 'Liquidation & Stop Buffer',
    status: liqStatus,
    metric: `${liquidationBufferPct.toFixed(1)}% buffer · Liq ${estLiquidationPrice.toFixed(market.pricePrecision)}`,
    detail:
      liquidationBufferPct < 8
        ? `Blocked: Perp leg liquidation distance (${liquidationBufferPct.toFixed(1)}%) is below 8% hard safety floor.`
        : !isDeltaNeutral && stopLossPct >= liquidationBufferPct
          ? `Blocked: Stop-loss (${stopLossPct}%) sits outside liquidation distance (${liquidationBufferPct.toFixed(1)}%).`
          : liquidationBufferPct < 14
            ? `Warning: Buffer (${liquidationBufferPct.toFixed(1)}%) is tight for 24/7 volatility; lower leverage to widen buffer.`
            : `Healthy ${liquidationBufferPct.toFixed(1)}% distance to est. perp liquidation (${estLiquidationPrice.toFixed(market.pricePrecision)}).`,
  };

  const checks = [gate1, gate2, gate3, gate4];
  const hasBlock = checks.some((c) => c.status === 'BLOCK');
  const hasWarn = checks.some((c) => c.status === 'WARN');
  const overall: GateStatus = hasBlock ? 'BLOCK' : hasWarn ? 'WARN' : 'PASS';

  const checksum = deterministicChecksum(
    `${market.symbol}|${input.strategy}|${notionalUsd}|${leverage}|${quantizedQty}|${snappedLimitPrice}|${overall}`,
  );

  return {
    overall,
    canArm: !hasBlock,
    checks,
    activeTier,
    effectiveMaxLeverage,
    quantizedQty,
    snappedLimitPrice,
    perpMarginRequiredUsd,
    spotCapitalRequiredUsd,
    totalCapitalRequiredUsd,
    estLiquidationPrice,
    liquidationBufferPct,
    estDailyCarryUsd,
    estRoundTripFrictionUsd,
    net30dExpectedUsd,
    checksum,
  };
}

export function buildExecutionArtifacts(
  market: AnalyzedMarket,
  input: TradeTicketInput,
  evaluation: RiskEvaluation,
): { pythonSdkSnippet: string; jsonPayload: string } {
  const isDeltaNeutral = input.strategy === 'DELTA_NEUTRAL_CARRY';
  const perpSide = input.strategy === 'PERP_LONG' ? 'BUY' : 'SELL';
  const orderType = input.useMakerLimit ? 'LIMIT_POST_ONLY' : 'LIMIT_IOC';

  const legs: Array<Record<string, unknown>> = [];
  if (isDeltaNeutral && market.spotSymbol) {
    legs.push({
      venue: 'SODEX_SPOT',
      symbol: market.spotSymbol,
      side: 'BUY',
      orderType,
      price: Number((market.spotAskPx ?? market.lastPx).toFixed(market.pricePrecision)),
      quantity: Number(evaluation.quantizedQty.toFixed(market.quantityPrecision)),
      notionalUsd: Number(input.notionalUsd.toFixed(2)),
    });
  }
  legs.push({
    venue: 'SODEX_PERPS',
    symbol: market.symbol,
    side: perpSide,
    orderType,
    leverage: input.leverage,
    price: Number(evaluation.snappedLimitPrice.toFixed(market.pricePrecision)),
    quantity: Number(evaluation.quantizedQty.toFixed(market.quantityPrecision)),
    notionalUsd: Number(input.notionalUsd.toFixed(2)),
    reduceOnly: false,
    riskStopPct: input.stopLossPct,
  });

  const payloadObj = {
    protocol: 'BasisDesk-v1',
    checksum: evaluation.checksum,
    network: 'SoDEX-Mainnet (ValueChain)',
    strategy: input.strategy,
    riskVerdict: evaluation.overall,
    maxSpreadGuardBps: input.maxSpreadBps,
    legs,
  };

  const jsonPayload = JSON.stringify(payloadObj, null, 2);

  const pythonSdkSnippet = `# BasisDesk Risk-Gated Execution Ticket (${evaluation.checksum})
# Run locally with your own SoDEX API credentials — keys NEVER enter the browser.
import os, requests

BASE = "https://mainnet-gw.sodex.dev/api/v1"
SYMBOL = "${market.symbol}"
MAX_SPREAD_BPS = ${input.maxSpreadBps}

# 1. Re-verify live SoDEX top-of-book spread before signing
ticker = next(t for t in requests.get(f"{BASE}/perps/markets/tickers").json()["data"] if t["symbol"] == SYMBOL)
bid, ask = float(ticker["bidPx"]), float(ticker["askPx"])
spread_bps = ((ask - bid) / ((ask + bid) / 2)) * 10000
assert spread_bps <= MAX_SPREAD_BPS, f"Spread guard tripped: {spread_bps:.2f} bps"

# 2. Submit via sodex-python-sdk using local env key (never stored in UI)
# pip install sodex-sdk
order_ticket = ${jsonPayload}
print("Verified live spread:", round(spread_bps, 2), "bps — ready to sign:", order_ticket["checksum"])
`;

  return { pythonSdkSnippet, jsonPayload };
}
