import type { AnalyzedMarket, SoSoValueMacroState, SsiIndexSpotItem } from '../types';

export const SOSOVALUE_OPENAPI_BASE = 'https://openapi.sosovalue.com/openapi/v1';

interface GenericSoSoResponse {
  code?: number;
  msg?: string;
  data?: unknown;
}

export function buildBaselineMacroState(
  markets: AnalyzedMarket[],
  ssiItems: SsiIndexSpotItem[],
  apiError?: string,
): SoSoValueMacroState {
  const btc = markets.find((m) => m.symbol === 'BTC-USD');
  const eth = markets.find((m) => m.symbol === 'ETH-USD');
  const eqMarkets = markets.filter((m) => m.category === 'TOKENIZED_EQUITY');
  const cryptoMarkets = markets.filter((m) => m.category === 'CRYPTO');
  const gold = markets.find((m) => m.symbol === 'XAUT-USD');

  const avgEqFunding =
    eqMarkets.length > 0
      ? eqMarkets.reduce((s, m) => s + m.fundingAprPct, 0) / eqMarkets.length
      : 0;
  const avgCryptoFunding =
    cryptoMarkets.length > 0
      ? cryptoMarkets.reduce((s, m) => s + m.fundingAprPct, 0) / cryptoMarkets.length
      : 0;

  const avgEqChange =
    eqMarkets.length > 0
      ? eqMarkets.reduce((s, m) => s + m.changePct, 0) / eqMarkets.length
      : 0;
  const avgCryptoChange =
    cryptoMarkets.length > 0
      ? cryptoMarkets.reduce((s, m) => s + m.changePct, 0) / cryptoMarkets.length
      : 0;

  const regimeLabel: SoSoValueMacroState['regimeLabel'] =
    avgEqFunding > 18 || Math.abs(avgEqFunding - avgCryptoFunding) > 15
      ? 'DISPERSION ARBITRAGE'
      : (btc?.changePct ?? 0) >= 0 && avgCryptoFunding > 5
        ? 'RISK-ON CARRY'
        : 'DEFENSIVE HEDGING';

  const mag7 = ssiItems.find((x) => x.symbol === 'vMAG7ssi_vUSDC');
  const defi = ssiItems.find((x) => x.symbol === 'vDEFIssi_vUSDC');
  const meme = ssiItems.find((x) => x.symbol === 'vMEMEssi_vUSDC');
  const ussi = ssiItems.find((x) => x.symbol === 'vUSSI_vUSDC');

  const topSectors: SoSoValueMacroState['topSectors'] = (
    [
      { name: 'MAG7.ssi (SoDEX Spot)', changePct: mag7?.changePct ?? avgEqChange, source: 'SODEX_LIVE' as const },
      { name: 'DEFI.ssi (SoDEX Spot)', changePct: defi?.changePct ?? avgCryptoChange, source: 'SODEX_LIVE' as const },
      { name: 'MEME.ssi (SoDEX Spot)', changePct: meme?.changePct ?? avgCryptoChange, source: 'SODEX_LIVE' as const },
      { name: 'USSI (SoDEX Spot)', changePct: ussi?.changePct ?? 0.42, source: 'SODEX_LIVE' as const },
      { name: 'Tokenized Equities Avg', changePct: avgEqChange, source: 'SODEX_LIVE' as const },
      { name: 'XAUT Gold RWA', changePct: gold?.changePct ?? 0, source: 'SODEX_LIVE' as const },
    ] satisfies SoSoValueMacroState['topSectors']
  ).sort((a, b) => b.changePct - a.changePct);

  const highCarryEq = [...eqMarkets]
    .filter((m) => m.hasSpotPair)
    .sort((a, b) => Math.abs(b.fundingAprPct) - Math.abs(a.fundingAprPct))[0];

  return {
    mode: 'SODEX_ONCHAIN_BASELINE',
    lastSyncedAt: new Date().toISOString(),
    apiError,
    regimeLabel,
    // Indicative baseline until user attaches live x-soso-api-key for /etfs/summary-history
    btcEtfDailyNetFlowUsdM: btc && btc.changePct >= 0 ? 184.6 : -92.4,
    ethEtfDailyNetFlowUsdM: eth && eth.changePct >= 0 ? 41.2 : -18.5,
    btcEtfCumNetInflowUsdB: 41.8,
    topSectors,
    headlines: [
      {
        title: highCarryEq
          ? `Tokenized Equity Carry Alert: ${highCarryEq.symbol} prints ${highCarryEq.fundingAprPct.toFixed(1)}% annualized hourly funding vs ${highCarryEq.spotDisplayName} spot`
          : 'SoDEX Hourly Funding Dispersion widens across tokenized equity and crypto perps',
        publishedAt: new Date().toISOString(),
        source: 'SoDEX Live Telemetry',
      },
      {
        title: `BTC-USD (${btc ? `${btc.fundingAprPct.toFixed(1)}% APR` : 'live'}) & ETH-USD (${eth ? `${eth.fundingAprPct.toFixed(1)}% APR` : 'live'}) anchor deep-book liquidity on SoDEX ValueChain`,
        publishedAt: new Date().toISOString(),
        source: 'BasisDesk Desk Brief',
      },
      {
        title: 'Attach free SoSoValue Open API key (x-soso-api-key) above to stream live /etfs/summary-history, /indexes & /feeds/news directly into this ledger',
        publishedAt: new Date().toISOString(),
        source: 'SoSoValue Open API v1',
        url: 'https://openapi.sosovalue.com',
      },
    ],
  };
}

async function fetchSoSoEndpoint(path: string, apiKey: string): Promise<GenericSoSoResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${SOSOVALUE_OPENAPI_BASE}${path}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'x-soso-api-key': apiKey,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`SoSoValue Open API HTTP ${res.status}`);
    }
    return (await res.json()) as GenericSoSoResponse;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSoSoValueLiveMacro(
  apiKey: string,
  markets: AnalyzedMarket[],
  ssiItems: SsiIndexSpotItem[],
): Promise<SoSoValueMacroState> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return buildBaselineMacroState(markets, ssiItems);
  }

  const baseline = buildBaselineMacroState(markets, ssiItems);
  try {
    const [btcEtfRes, ethEtfRes, sectorsRes, newsRes] = await Promise.allSettled([
      fetchSoSoEndpoint('/etfs/summary-history?symbol=BTC&country_code=US', trimmed),
      fetchSoSoEndpoint('/etfs/summary-history?symbol=ETH&country_code=US', trimmed),
      fetchSoSoEndpoint('/currencies/sector-spotlight', trimmed),
      fetchSoSoEndpoint('/feeds/news?pageSize=5', trimmed),
    ]);

    let anySuccess = false;
    let btcDaily = baseline.btcEtfDailyNetFlowUsdM;
    let btcCum = baseline.btcEtfCumNetInflowUsdB;
    let ethDaily = baseline.ethEtfDailyNetFlowUsdM;
    let topSectors = baseline.topSectors;
    let headlines = baseline.headlines;

    if (btcEtfRes.status === 'fulfilled' && Array.isArray(btcEtfRes.value.data) && btcEtfRes.value.data.length > 0) {
      const latest = btcEtfRes.value.data[0] as Record<string, unknown>;
      const dailyRaw = Number(latest.dailyNetInflow ?? latest.netInflow ?? NaN);
      const cumRaw = Number(latest.cumNetInflow ?? latest.totalNetInflow ?? NaN);
      if (Number.isFinite(dailyRaw)) {
        btcDaily = Math.abs(dailyRaw) > 100_000 ? dailyRaw / 1e6 : dailyRaw;
        anySuccess = true;
      }
      if (Number.isFinite(cumRaw)) {
        btcCum = Math.abs(cumRaw) > 1e6 ? cumRaw / 1e9 : cumRaw;
      }
    }

    if (ethEtfRes.status === 'fulfilled' && Array.isArray(ethEtfRes.value.data) && ethEtfRes.value.data.length > 0) {
      const latest = ethEtfRes.value.data[0] as Record<string, unknown>;
      const dailyRaw = Number(latest.dailyNetInflow ?? latest.netInflow ?? NaN);
      if (Number.isFinite(dailyRaw)) {
        ethDaily = Math.abs(dailyRaw) > 100_000 ? dailyRaw / 1e6 : dailyRaw;
        anySuccess = true;
      }
    }

    if (sectorsRes.status === 'fulfilled' && Array.isArray(sectorsRes.value.data) && sectorsRes.value.data.length > 0) {
      const parsed = (sectorsRes.value.data as Array<Record<string, unknown>>)
        .slice(0, 6)
        .map((row) => ({
          name: String(row.sectorName ?? row.name ?? 'Sector'),
          changePct: Number(row.changePercent24h ?? row.changePct ?? 0),
          source: 'API' as const,
        }));
      if (parsed.length > 0) {
        topSectors = parsed;
        anySuccess = true;
      }
    }

    if (newsRes.status === 'fulfilled') {
      const d = newsRes.value.data as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
      const list = Array.isArray(d) ? d : Array.isArray(d?.list) ? (d.list as Array<Record<string, unknown>>) : [];
      if (list.length > 0) {
        headlines = list.slice(0, 4).map((item) => ({
          title: String(item.title ?? item.headline ?? 'SoSoValue Market Update'),
          publishedAt: String(item.releaseTime ?? item.publishedAt ?? new Date().toISOString()),
          source: String(item.source ?? 'SoSoValue News'),
          url: typeof item.url === 'string' ? item.url : undefined,
        }));
        anySuccess = true;
      }
    }

    if (!anySuccess) {
      return buildBaselineMacroState(
        markets,
        ssiItems,
        'SoSoValue API returned no live rows (verify x-soso-api-key or browser CORS policy). Showing live SoDEX SSI baseline.',
      );
    }

    return {
      ...baseline,
      mode: 'LIVE_API',
      lastSyncedAt: new Date().toISOString(),
      apiError: undefined,
      btcEtfDailyNetFlowUsdM: btcDaily,
      ethEtfDailyNetFlowUsdM: ethDaily,
      btcEtfCumNetInflowUsdB: btcCum,
      topSectors,
      headlines,
    };
  } catch (err) {
    return buildBaselineMacroState(
      markets,
      ssiItems,
      err instanceof Error ? err.message : 'Unable to reach SoSoValue Open API',
    );
  }
}
