import { useCallback, useEffect, useMemo, useState } from 'react';
import { LeftLedger, type LedgerTab } from './components/LeftLedger';
import { RightBlotter } from './components/RightBlotter';
import {
  analyzeMirrorUsdcRoutes,
  analyzeSodexMarkets,
  extractSsiAndEtfSpotItems,
} from './engine/quantEngine';
import { fetchSodexMainnetData, type SodexLivePayload } from './services/sodexClient';
import {
  buildBaselineMacroState,
  fetchSoSoValueLiveMacro,
} from './services/sosovalueClient';
import type { SoSoValueMacroState, StagedTicketRecord } from './types';

const TAPE_SYMBOLS = ['BTC-USD', 'ETH-USD', 'AMD-USD', 'NVDA-USD', 'AMZN-USD', 'XAUT-USD', 'SOL-USD', 'HYPE-USD'];

export function App() {
  const [sodex, setSodex] = useState<SodexLivePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LedgerTab>('CARRY');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('NVDA-USD');
  const [autoHedgeNonce, setAutoHedgeNonce] = useState(0);
  const [stagedTickets, setStagedTickets] = useState<StagedTicketRecord[]>([]);

  // Optional in-memory API key drawer (never persisted to localStorage!)
  const [showKeyDrawer, setShowKeyDrawer] = useState(false);
  const [sosoApiKey, setSosoApiKey] = useState('');
  const [macroOverride, setMacroOverride] = useState<SoSoValueMacroState | null>(null);
  const [syncingMacro, setSyncingMacro] = useState(false);

  const loadSodex = useCallback(async () => {
    setLoading(true);
    const data = await fetchSodexMainnetData();
    setSodex(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSodex();
    const interval = window.setInterval(() => {
      void loadSodex();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [loadSodex]);

  const markets = useMemo(() => {
    if (!sodex) return [];
    return analyzeSodexMarkets(
      sodex.perpsTickers,
      sodex.perpsSymbols,
      sodex.spotTickers,
      sodex.spotSymbols,
    );
  }, [sodex]);

  const ssiItems = useMemo(() => {
    if (!sodex) return [];
    return extractSsiAndEtfSpotItems(sodex.spotTickers, sodex.spotSymbols);
  }, [sodex]);

  const mirrorRoutes = useMemo(() => {
    if (!sodex) return [];
    return analyzeMirrorUsdcRoutes(sodex.usdcConfig);
  }, [sodex]);

  // Ensure initial selected symbol exists in loaded markets (prefer top Spot-hedged carry)
  useEffect(() => {
    if (markets.length === 0) return;
    const exists = markets.some((m) => m.symbol === selectedSymbol);
    if (!exists) {
      const topHedged = markets.find((m) => m.hasSpotPair && m.fundingAprPct > 0);
      setSelectedSymbol((topHedged ?? markets[0]).symbol);
    }
  }, [markets, selectedSymbol]);

  const macro = useMemo(() => {
    if (macroOverride) return macroOverride;
    return buildBaselineMacroState(markets, ssiItems);
  }, [macroOverride, markets, ssiItems]);

  const handleSyncSoSoApi = async () => {
    setSyncingMacro(true);
    const live = await fetchSoSoValueLiveMacro(sosoApiKey, markets, ssiItems);
    setMacroOverride(live);
    setSyncingMacro(false);
  };

  const selectedMarket = useMemo(() => {
    return markets.find((m) => m.symbol === selectedSymbol) ?? markets[0];
  }, [markets, selectedSymbol]);

  const tapeItems = useMemo(() => {
    const bySym = new Map(markets.map((m) => [m.symbol, m]));
    return TAPE_SYMBOLS.map((s) => bySym.get(s)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [markets]);

  const handleSelectMarket = (symbol: string, autoHedge = false) => {
    setSelectedSymbol(symbol);
    if (autoHedge) setAutoHedgeNonce((n) => n + 1);
  };

  return (
    <>
      {/* Live SoDEX Mainnet Market Telemetry Tape */}
      <div className="live-tape">
        <div className="tape-status">
          <span
            className={`pulse-dot ${sodex?.source === 'OFFLINE_SNAPSHOT' ? 'offline' : ''}`}
          />
          <span>
            {sodex?.source === 'LIVE_MAINNET'
              ? `SODEX MAINNET LIVE (${sodex.latencyMs}ms)`
              : sodex
                ? 'OFFLINE SNAPSHOT'
                : 'CONNECTING SODEX…'}
          </span>
        </div>

        <div className="tape-quotes">
          {tapeItems.map((m) => (
            <button
              key={m.symbol}
              type="button"
              className="tape-quote-btn"
              onClick={() => handleSelectMarket(m.symbol, m.hasSpotPair && m.fundingAprPct > 0)}
            >
              <span style={{ color: '#9ca3af' }}>{m.symbol.replace('-USD', '')}</span>
              <span>${m.markPrice >= 100 ? m.markPrice.toFixed(2) : m.markPrice.toFixed(4)}</span>
              <span style={{ color: m.fundingAprPct >= 0 ? '#10b981' : '#f87171' }}>
                {m.fundingAprPct >= 0 ? '+' : ''}
                {m.fundingAprPct.toFixed(0)}%
              </span>
            </button>
          ))}
        </div>

        <div className="tape-actions">
          <button
            type="button"
            className="tape-btn"
            onClick={() => void loadSodex()}
            disabled={loading}
          >
            {loading ? 'SYNCING…' : 'REFRESH'}
          </button>
          <button
            type="button"
            className={`tape-btn ${showKeyDrawer || macro.mode === 'LIVE_API' ? 'active' : ''}`}
            onClick={() => setShowKeyDrawer((v) => !v)}
          >
            {macro.mode === 'LIVE_API' ? 'SOSO API: LIVE' : 'SOSO API KEY'}
          </button>
        </div>
      </div>

      {/* Optional In-Memory SoSoValue Open API Drawer */}
      {showKeyDrawer && (
        <div className="key-drawer">
          <div className="key-field">
            <label htmlFor="soso-api-key">
              SoSoValue Open API Key (<code>x-soso-api-key</code> · kept in RAM only, never saved)
            </label>
            <input
              id="soso-api-key"
              type="password"
              placeholder="Paste free key from openapi.sosovalue.com (10k req/mo)..."
              value={sosoApiKey}
              onChange={(e) => setSosoApiKey(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="tape-btn active"
            style={{ padding: '7px 14px' }}
            onClick={() => void handleSyncSoSoApi()}
            disabled={syncingMacro}
          >
            {syncingMacro ? 'SYNCING OPENAPI…' : 'SYNC LIVE ETF & NEWS'}
          </button>
          <button
            type="button"
            className="tape-btn"
            style={{ padding: '7px 12px' }}
            onClick={() => {
              setSosoApiKey('');
              setMacroOverride(null);
              setShowKeyDrawer(false);
            }}
          >
            CLOSE / CLEAR
          </button>
        </div>
      )}

      {!sodex || !selectedMarket ? (
        <div
          style={{
            padding: 48,
            fontFamily: 'var(--font-mono)',
            textAlign: 'center',
          }}
        >
          Connecting to SoDEX Mainnet orderbooks (`mainnet-gw.sodex.dev`)…
        </div>
      ) : (
        <div className="desk-shell">
          <LeftLedger
            markets={markets}
            ssiItems={ssiItems}
            mirrorRoutes={mirrorRoutes}
            macro={macro}
            selectedSymbol={selectedMarket.symbol}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onSelectMarket={handleSelectMarket}
            fetchedAt={sodex.fetchedAt}
            source={sodex.source}
            onOpenApiKeys={() => setShowKeyDrawer(true)}
          />
          <RightBlotter
            market={selectedMarket}
            macro={macro}
            autoHedgeNonce={autoHedgeNonce}
            stagedTickets={stagedTickets}
            onStageTicket={(rec) => setStagedTickets((prev) => [rec, ...prev])}
          />
        </div>
      )}
    </>
  );
}

export default App;
