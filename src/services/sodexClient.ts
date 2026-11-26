import fallbackSnapshot from '../data/fallbackSnapshot.json';
import type {
  AssetConfigRaw,
  PerpSymbolRaw,
  PerpTickerRaw,
  SpotSymbolRaw,
  SpotTickerRaw,
} from '../types';

export const SODEX_REST_BASE = 'https://mainnet-gw.sodex.dev/api/v1';

export interface SodexLivePayload {
  source: 'LIVE_MAINNET' | 'OFFLINE_SNAPSHOT';
  fetchedAt: string;
  latencyMs: number;
  perpsTickers: PerpTickerRaw[];
  perpsSymbols: PerpSymbolRaw[];
  spotTickers: SpotTickerRaw[];
  spotSymbols: SpotSymbolRaw[];
  usdcConfig: AssetConfigRaw;
  error?: string;
}

interface SodexEnvelope<T> {
  code?: number;
  data: T;
}

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    const json = (await res.json()) as SodexEnvelope<T>;
    if (!json || json.data === undefined) {
      throw new Error(`Unexpected response envelope from ${url}`);
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSodexMainnetData(): Promise<SodexLivePayload> {
  const started = performance.now();
  try {
    const [perpsTickers, perpsSymbols, spotTickers, spotSymbols, usdcConfigs] = await Promise.all([
      fetchJson<PerpTickerRaw[]>(`${SODEX_REST_BASE}/perps/markets/tickers`),
      fetchJson<PerpSymbolRaw[]>(`${SODEX_REST_BASE}/perps/markets/symbols`),
      fetchJson<SpotTickerRaw[]>(`${SODEX_REST_BASE}/spot/markets/tickers`),
      fetchJson<SpotSymbolRaw[]>(`${SODEX_REST_BASE}/spot/markets/symbols`),
      fetchJson<AssetConfigRaw[]>(`${SODEX_REST_BASE}/asset/config?name=USDC`),
    ]);
    const latencyMs = Math.round(performance.now() - started);
    return {
      source: 'LIVE_MAINNET',
      fetchedAt: new Date().toISOString(),
      latencyMs,
      perpsTickers,
      perpsSymbols,
      spotTickers,
      spotSymbols,
      usdcConfig: usdcConfigs[0] ?? (fallbackSnapshot.usdcConfig as AssetConfigRaw),
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const snap = fallbackSnapshot as unknown as {
      capturedAt: string;
      perpsTickers: PerpTickerRaw[];
      perpsSymbols: PerpSymbolRaw[];
      spotTickers: SpotTickerRaw[];
      spotSymbols: SpotSymbolRaw[];
      usdcConfig: AssetConfigRaw;
    };
    return {
      source: 'OFFLINE_SNAPSHOT',
      fetchedAt: snap.capturedAt,
      latencyMs,
      perpsTickers: snap.perpsTickers,
      perpsSymbols: snap.perpsSymbols,
      spotTickers: snap.spotTickers,
      spotSymbols: snap.spotSymbols,
      usdcConfig: snap.usdcConfig,
      error: err instanceof Error ? err.message : 'Network error reaching mainnet-gw.sodex.dev',
    };
  }
}
