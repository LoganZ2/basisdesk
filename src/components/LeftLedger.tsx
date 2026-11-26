import { useMemo, useState } from 'react';
import type {
  AnalyzedMarket,
  AssetCategory,
  MirrorRouteSummary,
  SoSoValueMacroState,
  SsiIndexSpotItem,
} from '../types';

export type LedgerTab = 'CARRY' | 'SPOT_PERP' | 'MACRO_SSI' | 'MIRROR';

interface LeftLedgerProps {
  markets: AnalyzedMarket[];
  ssiItems: SsiIndexSpotItem[];
  mirrorRoutes: MirrorRouteSummary[];
  macro: SoSoValueMacroState;
  selectedSymbol: string;
  activeTab: LedgerTab;
  onTabChange: (tab: LedgerTab) => void;
  onSelectMarket: (symbol: string, autoHedge?: boolean) => void;
  fetchedAt: string;
  source: 'LIVE_MAINNET' | 'OFFLINE_SNAPSHOT';
  onOpenApiKeys: () => void;
}

type CategoryFilter = 'ALL' | 'SPOT_HEDGED' | AssetCategory;
type SortKey = 'SCORE' | 'ABS_APR' | 'VOLUME' | 'BREAKEVEN';

function formatUsdCompact(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function formatPrice(p: number, prec: number): string {
  const safePrec = Math.min(6, Math.max(2, prec));
  if (p >= 1000) return p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return p.toFixed(safePrec);
}

export function LeftLedger({
  markets,
  ssiItems,
  mirrorRoutes,
  macro,
  selectedSymbol,
  activeTab,
  onTabChange,
  onSelectMarket,
  fetchedAt,
  source,
  onOpenApiKeys,
}: LeftLedgerProps) {
  const [catFilter, setCatFilter] = useState<CategoryFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('SCORE');
  const [search, setSearch] = useState('');
  const [transferAmountUsd, setTransferAmountUsd] = useState(10000);

  const spotHedgedMarkets = useMemo(
    () =>
      markets
        .filter((m) => m.hasSpotPair)
        .sort((a, b) => b.fundingAprPct - a.fundingAprPct),
    [markets],
  );

  const topCarryMarket = useMemo(() => {
    const positiveHedged = spotHedgedMarkets.filter((m) => m.fundingAprPct > 0);
    return positiveHedged[0] ?? markets[0];
  }, [spotHedgedMarkets, markets]);

  const totalPerpVol = useMemo(
    () => markets.reduce((sum, m) => sum + m.volume24hUsd, 0),
    [markets],
  );

  const zeroFeeRoute = useMemo(
    () => mirrorRoutes.find((r) => r.isZeroFee) ?? mirrorRoutes[0],
    [mirrorRoutes],
  );
  const fastestRoute = useMemo(
    () => mirrorRoutes.find((r) => r.isFastest) ?? mirrorRoutes[0],
    [mirrorRoutes],
  );

  const filteredMarkets = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list = markets.filter((m) => {
      if (catFilter === 'SPOT_HEDGED' && !m.hasSpotPair) return false;
      if (
        catFilter !== 'ALL' &&
        catFilter !== 'SPOT_HEDGED' &&
        m.category !== catFilter
      ) {
        return false;
      }
      if (q && !m.symbol.toUpperCase().includes(q) && !m.baseCoin.toUpperCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'ABS_APR') return Math.abs(b.fundingAprPct) - Math.abs(a.fundingAprPct);
      if (sortBy === 'VOLUME') return b.volume24hUsd - a.volume24hUsd;
      if (sortBy === 'BREAKEVEN') {
        const ae = a.breakEvenDays ?? 9999;
        const be = b.breakEvenDays ?? 9999;
        return ae - be;
      }
      return b.carryQualityScore - a.carryQualityScore || b.volume24hUsd - a.volume24hUsd;
    });
  }, [markets, catFilter, sortBy, search]);

  const utcStamp = new Date(fetchedAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  return (
    <main className="broadsheet">
      {/* Newspaper Folio Metadata Bar */}
      <div className="folio-meta">
        <span>VOL. III · SODEX VALUECHAIN × SOSOVALUE RESEARCH</span>
        <span>
          {source === 'LIVE_MAINNET' ? 'MAINNET TELEMETRY' : 'OFFLINE SNAPSHOT'} · {utcStamp}
        </span>
        <span>ONE-PERSON ON-CHAIN FINANCE DESK</span>
      </div>

      {/* Broadsheet Editorial Masthead */}
      <header className="masthead">
        <h1 className="masthead-title">BASISDESK</h1>
        <p className="masthead-deck">
          Cross-asset hourly carry intelligence, live Spot ↔ Perp cash-and-carry arbitrage across
          tokenized equities, crypto &amp; gold, SoSoValue SSI macro context, and margin-tier
          pre-trade risk control on SoDEX Mainnet.
        </p>
      </header>

      {/* 4-Cell Hairline KPI Strip */}
      <section className="kpi-strip" aria-label="Live SoDEX desk metrics">
        <div
          className="kpi-cell highlight"
          onClick={() => topCarryMarket && onSelectMarket(topCarryMarket.symbol, true)}
          title="Load top Spot-hedged carry pair into Risk Blotter"
        >
          <span className="kpi-label">Top Spot-Hedged Carry</span>
          <span className="kpi-val">
            {topCarryMarket
              ? `${topCarryMarket.symbol} ${topCarryMarket.fundingAprPct >= 0 ? '+' : ''}${topCarryMarket.fundingAprPct.toFixed(1)}%`
              : '—'}
          </span>
          <span className="kpi-sub">
            {topCarryMarket?.spotDisplayName
              ? `vs ${topCarryMarket.spotDisplayName} · Click to hedge →`
              : 'Annualized hourly funding'}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Live Spot ↔ Perp Pairs</span>
          <span className="kpi-val">{spotHedgedMarkets.length} OVERLAPS</span>
          <span className="kpi-sub">
            Equities, Crypto majors, SOSO &amp; XAUT
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">24h SoDEX Perp Turnover</span>
          <span className="kpi-val">{formatUsdCompact(totalPerpVol)}</span>
          <span className="kpi-sub">Across {markets.length} active hourly books</span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Mirror USDC Optimal Route</span>
          <span className="kpi-val">
            {zeroFeeRoute ? `${zeroFeeRoute.chainName.replace('_ETH', '')} $${zeroFeeRoute.withdrawFeeUsd}` : 'BASE $0'}
          </span>
          <span className="kpi-sub">
            Fastest deposit: {fastestRoute ? `${fastestRoute.chainName} (${fastestRoute.estimatedDepositSeconds}s)` : 'SOL (60s)'}
          </span>
        </div>
      </section>

      {/* Works-in-Progress Style Ruled Section Navigation */}
      <nav className="section-strip" aria-label="Desk views">
        <button
          type="button"
          className={`section-tab ${activeTab === 'CARRY' ? 'active' : ''}`}
          onClick={() => onTabChange('CARRY')}
        >
          <span>01 CARRY MATRIX</span>
          <span>{markets.length}</span>
        </button>
        <button
          type="button"
          className={`section-tab ${activeTab === 'SPOT_PERP' ? 'active' : ''}`}
          onClick={() => onTabChange('SPOT_PERP')}
        >
          <span>02 SPOT × PERP ARB</span>
          <span>{spotHedgedMarkets.length}</span>
        </button>
        <button
          type="button"
          className={`section-tab ${activeTab === 'MACRO_SSI' ? 'active' : ''}`}
          onClick={() => onTabChange('MACRO_SSI')}
        >
          <span>03 SOSOVALUE &amp; SSI</span>
          <span>{ssiItems.length}</span>
        </button>
        <button
          type="button"
          className={`section-tab ${activeTab === 'MIRROR' ? 'active' : ''}`}
          onClick={() => onTabChange('MIRROR')}
        >
          <span>04 MIRROR ROUTER</span>
          <span>{mirrorRoutes.length}</span>
        </button>
      </nav>

      {/* TAB 01: CARRY MATRIX */}
      {activeTab === 'CARRY' && (
        <section>
          <div className="filter-bar">
            <div className="filter-group">
              {(
                [
                  ['ALL', 'All'],
                  ['SPOT_HEDGED', `Spot-Hedged (${spotHedgedMarkets.length})`],
                  ['TOKENIZED_EQUITY', 'Tokenized Equities'],
                  ['CRYPTO', 'Crypto'],
                  ['COMMODITY_RWA', 'Gold / Oil'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`filter-btn ${catFilter === key ? 'active' : ''}`}
                  onClick={() => setCatFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="search-sort">
              <input
                type="text"
                className="paper-input"
                placeholder="Filter ticker (AMD, BTC...)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filter markets"
              />
              <select
                className="paper-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort markets"
              >
                <option value="SCORE">Sort: Carry Score</option>
                <option value="ABS_APR">Sort: |Funding APR|</option>
                <option value="VOLUME">Sort: 24h Volume</option>
                <option value="BREAKEVEN">Sort: Break-Even Days</option>
              </select>
            </div>
          </div>

          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Market &amp; Hedge Leg</th>
                  <th>Mark Price</th>
                  <th>24h Vol</th>
                  <th>Funding APR</th>
                  <th>Spread</th>
                  <th>Break-Even</th>
                  <th>Net 30d</th>
                  <th>Score</th>
                  <th>Desk</th>
                </tr>
              </thead>
              <tbody>
                {filteredMarkets.slice(0, 36).map((m) => (
                  <tr
                    key={m.symbol}
                    className={m.symbol === selectedSymbol ? 'selected-row' : ''}
                    onClick={() => onSelectMarket(m.symbol, false)}
                  >
                    <td>
                      <div className="sym-primary">{m.symbol}</div>
                      <div className="sym-sub">
                        {m.hasSpotPair && <span className="tag-chip spot">SPOT HEDGE</span>}
                        {m.category === 'TOKENIZED_EQUITY' && <span className="tag-chip eq">EQUITY</span>}
                        {m.category === 'COMMODITY_RWA' && <span className="tag-chip rwa">RWA</span>}
                        {m.category === 'CRYPTO' && <span className="tag-chip">CRYPTO</span>}
                        <span>max {m.maxLeverage}x</span>
                      </div>
                    </td>
                    <td>
                      <div>{formatPrice(m.markPrice, m.pricePrecision)}</div>
                      <div className={m.changePct >= 0 ? 'num-pos' : 'num-neg'} style={{ fontSize: 10.5 }}>
                        {m.changePct >= 0 ? '+' : ''}
                        {m.changePct.toFixed(2)}%
                      </div>
                    </td>
                    <td>{formatUsdCompact(m.volume24hUsd)}</td>
                    <td className={m.fundingAprPct >= 0 ? 'num-pos' : 'num-neg'}>
                      {m.fundingAprPct >= 0 ? '+' : ''}
                      {m.fundingAprPct.toFixed(1)}%
                    </td>
                    <td>{m.perpSpreadBps.toFixed(1)} bps</td>
                    <td>{m.breakEvenDays !== null ? `${m.breakEvenDays.toFixed(1)}d` : '—'}</td>
                    <td className={m.net30dCarryPct >= 0 ? 'num-pos' : 'num-neg'}>
                      {m.net30dCarryPct >= 0 ? '+' : ''}
                      {m.net30dCarryPct.toFixed(2)}%
                    </td>
                    <td>
                      <span className="score-bar-wrap">
                        <span>{m.carryQualityScore}</span>
                        <span className="score-bar">
                          <span className="score-bar-fill" style={{ width: `${m.carryQualityScore}%` }} />
                        </span>
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="inspect-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMarket(m.symbol, m.hasSpotPair && m.fundingAprPct > 0);
                        }}
                      >
                        {m.symbol === selectedSymbol ? 'LOADED' : 'LOAD →'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 02: SPOT x PERP CASH-AND-CARRY ARBITRAGE */}
      {activeTab === 'SPOT_PERP' && (
        <section>
          <div className="editorial-callout">
            <h3>On-Venue Delta-Neutral Cash-and-Carry ({spotHedgedMarkets.length} Live SoDEX Pairs)</h3>
            <p>
              Unlike single-asset perp DEXs, SoDEX lists native Spot and Hourly-Funding Perps on the
              same ValueChain orderbook across tokenized equities (AMD, NVDA, AMZN, TSLA, SPCX, ANT),
              crypto majors, SOSO, and Gold (XAUT). Buy Spot + Short Perp locks in positive hourly
              funding while neutralizing directional price beta.
            </p>
          </div>

          <div className="ledger-table-wrap" style={{ marginTop: 12 }}>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Spot ↔ Perp Pair</th>
                  <th>Spot Ask</th>
                  <th>Perp Bid</th>
                  <th>Entry Basis</th>
                  <th>Hourly APR</th>
                  <th>RT Cost</th>
                  <th>Break-Even</th>
                  <th>Net 30d</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {spotHedgedMarkets.map((m) => (
                  <tr
                    key={m.symbol}
                    className={m.symbol === selectedSymbol ? 'selected-row' : ''}
                    onClick={() => onSelectMarket(m.symbol, true)}
                  >
                    <td>
                      <div className="sym-primary">
                        {m.spotDisplayName} ↔ {m.symbol}
                      </div>
                      <div className="sym-sub">
                        <span>{m.spotSymbol}</span>
                        {m.category === 'TOKENIZED_EQUITY' && <span className="tag-chip eq">EQUITY</span>}
                      </div>
                    </td>
                    <td>{formatPrice(m.spotAskPx ?? m.lastPx, m.pricePrecision)}</td>
                    <td>{formatPrice(m.bidPx, m.pricePrecision)}</td>
                    <td className={(m.spotPerpBasisBps ?? 0) >= 0 ? 'num-pos' : 'num-neg'}>
                      {(m.spotPerpBasisBps ?? 0) >= 0 ? '+' : ''}
                      {(m.spotPerpBasisBps ?? 0).toFixed(1)} bps
                    </td>
                    <td className={m.fundingAprPct >= 0 ? 'num-pos' : 'num-neg'}>
                      {m.fundingAprPct >= 0 ? '+' : ''}
                      {m.fundingAprPct.toFixed(1)}%
                    </td>
                    <td>{m.roundTripCostBps.toFixed(1)} bps</td>
                    <td>{m.breakEvenDays !== null ? `${m.breakEvenDays.toFixed(1)}d` : '—'}</td>
                    <td className={m.net30dCarryPct >= 0 ? 'num-pos' : 'num-neg'}>
                      {m.net30dCarryPct >= 0 ? '+' : ''}
                      {m.net30dCarryPct.toFixed(2)}%
                    </td>
                    <td>
                      <button
                        type="button"
                        className="inspect-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMarket(m.symbol, true);
                        }}
                      >
                        HEDGE →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 03: SOSOVALUE MACRO & LIVE SSI INDEXES */}
      {activeTab === 'MACRO_SSI' && (
        <section>
          <div className="editorial-callout">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h3>SoSoValue Macro Regime: {macro.regimeLabel}</h3>
              <button type="button" className="inspect-btn" onClick={onOpenApiKeys}>
                {macro.mode === 'LIVE_API' ? 'OPEN API CONNECTED ✓' : 'ATTACH x-soso-api-key →'}
              </button>
            </div>
            <p>
              {macro.mode === 'LIVE_API'
                ? 'Streaming live US Spot ETF net inflows, sector spotlight, and headlines directly from openapi.sosovalue.com/openapi/v1.'
                : 'Showing live on-chain SoDEX quotes for SoSoValue SSI Index tokens (MAG7ssi, DEFIssi, MEMEssi, USSI) & WSOSO paired with institutional regime baselines. Paste a free SoSoValue Open API key (10k req/mo) to stream live ETF flow history in-browser.'}
            </p>
            {macro.apiError && (
              <p style={{ marginTop: 6, color: '#991b1b', fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                API Notice: {macro.apiError}
              </p>
            )}
          </div>

          <div className="macro-grid">
            <div className="macro-box">
              <div className="kpi-label">US BTC Spot ETF Daily Flow</div>
              <div className={`kpi-val ${macro.btcEtfDailyNetFlowUsdM >= 0 ? 'num-pos' : 'num-neg'}`}>
                {macro.btcEtfDailyNetFlowUsdM >= 0 ? '+' : ''}${macro.btcEtfDailyNetFlowUsdM.toFixed(1)}M
              </div>
              <div className="kpi-sub">
                Cum. Net Inflow: ${macro.btcEtfCumNetInflowUsdB.toFixed(1)}B (
                {macro.mode === 'LIVE_API' ? 'SoSoValue API' : 'Baseline'})
              </div>
            </div>
            <div className="macro-box">
              <div className="kpi-label">US ETH Spot ETF Daily Flow</div>
              <div className={`kpi-val ${macro.ethEtfDailyNetFlowUsdM >= 0 ? 'num-pos' : 'num-neg'}`}>
                {macro.ethEtfDailyNetFlowUsdM >= 0 ? '+' : ''}${macro.ethEtfDailyNetFlowUsdM.toFixed(1)}M
              </div>
              <div className="kpi-sub">
                Guides ETH-USD carry durability &amp; basis crowding
              </div>
            </div>
            <div className="macro-box">
              <div className="kpi-label">Active SSI &amp; ETF Books</div>
              <div className="kpi-val">{ssiItems.length} LIVE SPOT</div>
              <div className="kpi-sub">Quoted live from mainnet-gw.sodex.dev</div>
            </div>
          </div>

          <h4
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              margin: '16px 0 6px',
            }}
          >
            Live On-Chain SoSoValue SSI Indexes &amp; Tokenized ETFs on SoDEX Spot
          </h4>
          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Index / Token</th>
                  <th>Type</th>
                  <th>Live Price</th>
                  <th>24h Chg</th>
                  <th>Spread</th>
                  <th>24h Volume</th>
                </tr>
              </thead>
              <tbody>
                {ssiItems.map((item) => (
                  <tr key={item.symbol}>
                    <td>
                      <div className="sym-primary">{item.displayName}</div>
                      <div className="sym-sub">{item.description}</div>
                    </td>
                    <td>
                      <span className={`tag-chip ${item.kind === 'SSI_INDEX' ? 'spot' : 'eq'}`}>
                        {item.kind.replace('_', ' ')}
                      </span>
                    </td>
                    <td>${item.lastPx.toFixed(item.lastPx >= 10 ? 2 : 4)}</td>
                    <td className={item.changePct >= 0 ? 'num-pos' : 'num-neg'}>
                      {item.changePct >= 0 ? '+' : ''}
                      {item.changePct.toFixed(2)}%
                    </td>
                    <td>{item.spreadBps.toFixed(1)} bps</td>
                    <td>{formatUsdCompact(item.volume24hUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              margin: '16px 0 6px',
            }}
          >
            Sector Momentum &amp; Desk Briefings
          </h4>
          <div className="sector-list">
            {macro.topSectors.map((sec) => (
              <div key={sec.name} className="sector-row">
                <span>{sec.name}</span>
                <span className={sec.changePct >= 0 ? 'num-pos' : 'num-neg'}>
                  {sec.changePct >= 0 ? '+' : ''}
                  {sec.changePct.toFixed(2)}%
                </span>
              </div>
            ))}
          </div>

          <ul className="headline-list">
            {macro.headlines.map((h, i) => (
              <li key={i}>
                <div className="headline-title">{h.title}</div>
                <div className="headline-meta">
                  {h.source} · {h.publishedAt.slice(0, 16).replace('T', ' ')}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* TAB 04: MIRROR MULTI-CHAIN CAPITAL ROUTER */}
      {activeTab === 'MIRROR' && (
        <section>
          <div className="editorial-callout">
            <h3>Mirror Protocol Live USDC Capital Router</h3>
            <p>
              Pulled live from <code>GET /api/v1/asset/config?name=USDC</code>. Compare settlement
              speed, withdrawal fees, and Bridge vs Custody rails before funding your ValueChain
              margin account. Note that <strong>BASE_ETH Bridge charges $0 withdraw fee</strong>{' '}
              while <strong>Solana settles deposits in 60 seconds</strong>.
            </p>
          </div>

          <div className="filter-bar">
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
              SIMULATE REBALANCE AMOUNT (USDC):
            </div>
            <div className="search-sort">
              <input
                type="number"
                min={10}
                step={500}
                className="paper-input"
                value={transferAmountUsd}
                onChange={(e) => setTransferAmountUsd(Math.max(5, Number(e.target.value) || 0))}
                aria-label="Simulated USDC transfer amount"
              />
            </div>
          </div>

          <div className="ledger-table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Network &amp; Rail</th>
                  <th>Withdraw Fee</th>
                  <th>Fee Impact</th>
                  <th>Est. Deposit</th>
                  <th>Min Dep / Wd</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {mirrorRoutes.map((r) => {
                  const feeBps = transferAmountUsd > 0 ? (r.withdrawFeeUsd / transferAmountUsd) * 10_000 : 0;
                  return (
                    <tr
                      key={`${r.chainName}-${r.channel}`}
                      className={r.isZeroFee ? 'selected-row' : ''}
                    >
                      <td>
                        <div className="sym-primary">
                          {r.chainName} · {r.channel}
                        </div>
                        <div className="sym-sub">
                          {r.isZeroFee && <span className="tag-chip spot">$0 WITHDRAW</span>}
                          {r.isFastest && <span className="tag-chip eq">FASTEST 60S</span>}
                          <span>
                            {r.tokenAddress.length > 18
                              ? `${r.tokenAddress.slice(0, 8)}…${r.tokenAddress.slice(-6)}`
                              : r.tokenAddress}
                          </span>
                        </div>
                      </td>
                      <td className={r.isZeroFee ? 'num-pos' : ''}>${r.withdrawFeeUsd.toFixed(2)}</td>
                      <td>{feeBps.toFixed(2)} bps</td>
                      <td>{r.estimatedDepositSeconds}s</td>
                      <td>
                        ${r.minDepositUsd} / ${r.minWithdrawUsd}
                      </td>
                      <td>
                        <span className="tag-chip spot">
                          {r.allowDeposit && r.allowWithdraw ? 'ACTIVE' : 'PARTIAL'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
