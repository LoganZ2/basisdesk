export interface MarginTier {
  maxNotionalValue: string;
  maintenanceMarginRate: string;
  maxLeverage: number;
  maintenanceDeduction: string;
}

export interface PerpTickerRaw {
  symbol: string;
  lastPx: string;
  lastSz: string;
  openPx: string;
  highPx: string;
  lowPx: string;
  volume: string;
  quoteVolume: string;
  vwap: string;
  change: string;
  changePct: number;
  askPx: string;
  askSz: string;
  bidPx: string;
  bidSz: string;
  openTime: number;
  closeTime: number;
  fundingRate: string;
  nextFundingTime: number;
  indexPrice: string;
  markPrice: string;
  openInterest: string;
}

export interface PerpSymbolRaw {
  id: number;
  name: string;
  displayName: string;
  baseCoin: string;
  quoteCoin: string;
  openInterestCapUSD: string;
  pricePrecision: number;
  tickSize: string;
  minPrice: string;
  quantityPrecision: number;
  stepSize: string;
  minQuantity: string;
  maxQuantity: string;
  minNotional: string;
  maxNotional: string;
  maxLeverage: number;
  initLeverage: number;
  marginTiers: MarginTier[];
  fundingInterval: number;
  makerFee: string;
  takerFee: string;
  status: string;
}

export interface SpotTickerRaw {
  symbol: string;
  lastPx: string;
  openPx: string;
  highPx: string;
  lowPx: string;
  volume: string;
  quoteVolume: string;
  change: string;
  changePct: number;
  askPx: string;
  askSz: string;
  bidPx: string;
  bidSz: string;
  openTime: number;
  closeTime: number;
}

export interface SpotSymbolRaw {
  id: number;
  name: string;
  displayName: string;
  baseCoin: string;
  quoteCoin: string;
  pricePrecision: number;
  tickSize: string;
  quantityPrecision: number;
  stepSize: string;
  minQuantity: string;
  minNotional: string;
  makerFee: string;
  takerFee: string;
  status: string;
}

export interface MirrorRouteLeg {
  bridgeAddress?: string;
  minDepositAmount: string;
  minWithdrawAmount: string;
  withdrawFee: string;
  allowDeposit: boolean;
  allowWithdraw: boolean;
  estimatedDepositSeconds: number;
}

export interface MirrorChainRaw {
  chainName: string;
  isNativeToken: boolean;
  tokenAddress?: string;
  bridge?: MirrorRouteLeg;
  custody?: MirrorRouteLeg;
}

export interface AssetConfigRaw {
  assetName: string;
  valueChainMetadata: {
    tokenName: string;
    tokenSymbol: string;
    tokenDecimals: number;
    evmAddress: string;
    isNativeToken: boolean;
  };
  sodexMetadata: {
    id: number;
    name: string;
    tokenPrice: string;
    marginRatio: string;
  };
  chains: MirrorChainRaw[];
}

export type AssetCategory =
  | 'TOKENIZED_EQUITY'
  | 'CRYPTO'
  | 'COMMODITY_RWA'
  | 'INDEX_ETF';

export interface AnalyzedMarket {
  symbol: string;
  baseCoin: string;
  category: AssetCategory;
  status: string;
  lastPx: number;
  bidPx: number;
  askPx: number;
  markPrice: number;
  indexPrice: number;
  changePct: number;
  volume24hUsd: number;
  openInterestUsd: number;
  fundingRatePerPeriod: number;
  fundingIntervalSec: number;
  fundingAprPct: number;
  nextFundingTime: number;
  markIndexBasisBps: number;
  perpSpreadBps: number;
  makerFeeBps: number;
  takerFeeBps: number;
  maxLeverage: number;
  minNotional: number;
  maxNotional: number;
  tickSize: number;
  stepSize: number;
  minQuantity: number;
  pricePrecision: number;
  quantityPrecision: number;
  marginTiers: MarginTier[];
  // Spot overlap (present on 32 live SoDEX pairs!)
  hasSpotPair: boolean;
  spotSymbol?: string;
  spotDisplayName?: string;
  spotLastPx?: number;
  spotBidPx?: number;
  spotAskPx?: number;
  spotVolume24hUsd?: number;
  spotSpreadBps?: number;
  spotTakerFeeBps?: number;
  spotMakerFeeBps?: number;
  spotPerpBasisBps?: number;
  // Quantitative carry metrics
  recommendedStrategy: 'CASH_AND_CARRY_SHORT_PERP' | 'REVERSE_CARRY_LONG_PERP' | 'PERP_DIRECTIONAL_MONITOR';
  roundTripCostBps: number;
  dailyFundingBps: number;
  breakEvenDays: number | null;
  net30dCarryPct: number;
  carryQualityScore: number;
}

export interface SsiIndexSpotItem {
  symbol: string;
  displayName: string;
  kind: 'SSI_INDEX' | 'TOKENIZED_ETF' | 'ECOSYSTEM_TOKEN';
  description: string;
  lastPx: number;
  changePct: number;
  volume24hUsd: number;
  spreadBps: number;
}

export interface MirrorRouteSummary {
  chainName: string;
  channel: 'BRIDGE' | 'CUSTODY';
  withdrawFeeUsd: number;
  minDepositUsd: number;
  minWithdrawUsd: number;
  estimatedDepositSeconds: number;
  allowDeposit: boolean;
  allowWithdraw: boolean;
  tokenAddress: string;
  bridgeAddress?: string;
  isZeroFee: boolean;
  isFastest: boolean;
}

export interface SoSoValueMacroState {
  mode: 'LIVE_API' | 'SODEX_ONCHAIN_BASELINE';
  lastSyncedAt: string;
  apiError?: string;
  regimeLabel: 'RISK-ON CARRY' | 'DISPERSION ARBITRAGE' | 'DEFENSIVE HEDGING';
  btcEtfDailyNetFlowUsdM: number;
  ethEtfDailyNetFlowUsdM: number;
  btcEtfCumNetInflowUsdB: number;
  topSectors: Array<{ name: string; changePct: number; source: 'API' | 'SODEX_LIVE' }>;
  headlines: Array<{ title: string; publishedAt: string; source: string; url?: string }>;
}

export type ExecutionStrategy = 'DELTA_NEUTRAL_CARRY' | 'PERP_SHORT' | 'PERP_LONG';

export interface TradeTicketInput {
  symbol: string;
  strategy: ExecutionStrategy;
  notionalUsd: number;
  leverage: number;
  maxSpreadBps: number;
  stopLossPct: number;
  useMakerLimit: boolean;
}

export type GateStatus = 'PASS' | 'WARN' | 'BLOCK';

export interface RiskGateCheck {
  id: 'MARGIN_TIER' | 'SYMBOL_SPEC' | 'SPREAD_CARRY' | 'LIQ_BUFFER';
  label: string;
  status: GateStatus;
  metric: string;
  detail: string;
}

export interface RiskEvaluation {
  overall: GateStatus;
  canArm: boolean;
  checks: RiskGateCheck[];
  activeTier: MarginTier;
  effectiveMaxLeverage: number;
  quantizedQty: number;
  snappedLimitPrice: number;
  perpMarginRequiredUsd: number;
  spotCapitalRequiredUsd: number;
  totalCapitalRequiredUsd: number;
  estLiquidationPrice: number;
  liquidationBufferPct: number;
  estDailyCarryUsd: number;
  estRoundTripFrictionUsd: number;
  net30dExpectedUsd: number;
  checksum: string;
}

export interface StagedTicketRecord {
  id: string;
  stagedAt: string;
  checksum: string;
  marketSymbol: string;
  spotSymbol?: string;
  input: TradeTicketInput;
  evaluation: RiskEvaluation;
  pythonSdkSnippet: string;
  jsonPayload: string;
}

export interface DeskMemo {
  verdict: 'ACTIONABLE CARRY' | 'SELECTIVE HEDGE' | 'HIGH FRICTION — MONITOR' | 'NEGATIVE CARRY — REVERSE ONLY';
  headline: string;
  bullets: string[];
  riskNote: string;
  source: 'QUANT_ENGINE' | 'OPENROUTER_LLM';
}
