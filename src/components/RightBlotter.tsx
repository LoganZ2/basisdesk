import { useEffect, useMemo, useState } from 'react';
import { buildQuantDeskMemo } from '../engine/quantEngine';
import { buildExecutionArtifacts, evaluatePreTradeRisk } from '../engine/riskGate';
import type {
  AnalyzedMarket,
  ExecutionStrategy,
  SoSoValueMacroState,
  StagedTicketRecord,
  TradeTicketInput,
} from '../types';

interface RightBlotterProps {
  market: AnalyzedMarket;
  macro: SoSoValueMacroState;
  autoHedgeNonce: number;
  stagedTickets: StagedTicketRecord[];
  onStageTicket: (ticket: StagedTicketRecord) => void;
}

function formatCountdown(nextFundingMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nextFundingMs - nowMs) / 1000));
  const mm = Math.floor((diffSec % 3600) / 60);
  const ss = diffSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function RightBlotter({
  market,
  macro,
  autoHedgeNonce,
  stagedTickets,
  onStageTicket,
}: RightBlotterProps) {
  const [strategy, setStrategy] = useState<ExecutionStrategy>(
    market.hasSpotPair && market.fundingAprPct > 0 ? 'DELTA_NEUTRAL_CARRY' : 'PERP_SHORT',
  );
  const [notionalUsd, setNotionalUsd] = useState<number>(5000);
  const [leverage, setLeverage] = useState<number>(2);
  const [maxSpreadBps, setMaxSpreadBps] = useState<number>(35);
  const [stopLossPct, setStopLossPct] = useState<number>(8);
  const [useMakerLimit, setUseMakerLimit] = useState<boolean>(true);
  const [isArmed, setIsArmed] = useState<boolean>(false);
  const [exportFormat, setExportFormat] = useState<'PYTHON' | 'JSON'>('PYTHON');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Reset armed state and smart-select strategy when market or auto-hedge changes
  useEffect(() => {
    setIsArmed(false);
    if (market.hasSpotPair && market.fundingAprPct > 0) {
      setStrategy('DELTA_NEUTRAL_CARRY');
    } else if (market.fundingAprPct < 0) {
      setStrategy('PERP_LONG');
    } else {
      setStrategy('PERP_SHORT');
    }
    setLeverage((prev) => Math.min(prev, Math.max(1, Math.min(3, market.maxLeverage))));
  }, [market.symbol, market.hasSpotPair, market.fundingAprPct, market.maxLeverage, autoHedgeNonce]);

  const ticketInput: TradeTicketInput = useMemo(
    () => ({
      symbol: market.symbol,
      strategy,
      notionalUsd,
      leverage,
      maxSpreadBps,
      stopLossPct,
      useMakerLimit,
    }),
    [market.symbol, strategy, notionalUsd, leverage, maxSpreadBps, stopLossPct, useMakerLimit],
  );

  const evaluation = useMemo(
    () => evaluatePreTradeRisk(market, ticketInput),
    [market, ticketInput],
  );

  const memo = useMemo(() => buildQuantDeskMemo(market, macro), [market, macro]);

  // Auto-disarm if risk evaluation becomes blocked after parameter edit
  useEffect(() => {
    if (!evaluation.canArm && isArmed) {
      setIsArmed(false);
    }
  }, [evaluation.canArm, isArmed]);

  const handleConfirmStage = () => {
    if (!evaluation.canArm) return;
    const { pythonSdkSnippet, jsonPayload } = buildExecutionArtifacts(
      market,
      ticketInput,
      evaluation,
    );
    const record: StagedTicketRecord = {
      id: `${evaluation.checksum}-${Date.now().toString().slice(-4)}`,
      stagedAt: new Date().toISOString(),
      checksum: evaluation.checksum,
      marketSymbol: market.symbol,
      spotSymbol: strategy === 'DELTA_NEUTRAL_CARRY' ? market.spotSymbol : undefined,
      input: ticketInput,
      evaluation,
      pythonSdkSnippet,
      jsonPayload,
    };
    onStageTicket(record);
    setIsArmed(false);
  };

  const handleCopy = (id: string, content: string) => {
    navigator.clipboard?.writeText(content).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const latestStaged = stagedTickets[0];

  return (
    <aside className="blotter" aria-label="Risk-Gated Execution Blotter">
      {/* Selected Market Header */}
      <div className="blotter-header">
        <div>
          <div className="blotter-kicker">RISK-GATED EXECUTION BLOTTER · PAPER STAGE ONLY</div>
          <h2 className="blotter-symbol">
            <span>{market.symbol}</span>
            {market.hasSpotPair && (
              <span
                style={{
                  fontSize: 10.5,
                  padding: '2px 6px',
                  border: '1px solid #10b981',
                  color: '#10b981',
                }}
              >
                ↔ {market.spotDisplayName}
              </span>
            )}
          </h2>
        </div>

        <div className="blotter-price-block">
          <div className="blotter-price">
            ${market.markPrice.toFixed(Math.min(6, Math.max(2, market.pricePrecision)))}
          </div>
          <div
            style={{
              fontSize: 11,
              color: market.fundingAprPct >= 0 ? '#10b981' : '#f87171',
            }}
          >
            {market.fundingAprPct >= 0 ? '+' : ''}
            {market.fundingAprPct.toFixed(1)}% APR · {formatCountdown(market.nextFundingTime, nowMs)}
          </div>
        </div>
      </div>

      {/* Live Microstructure Strip */}
      <div className="blotter-sub-stats">
        <div className="b-stat">
          <div className="b-stat-label">Perp Spread</div>
          <div className="b-stat-val">{market.perpSpreadBps.toFixed(1)} bps</div>
        </div>
        <div className="b-stat">
          <div className="b-stat-label">Mark/Idx Basis</div>
          <div className="b-stat-val">
            {market.markIndexBasisBps >= 0 ? '+' : ''}
            {market.markIndexBasisBps.toFixed(1)} bps
          </div>
        </div>
        <div className="b-stat">
          <div className="b-stat-label">Tier Cap</div>
          <div className="b-stat-val">
            {evaluation.effectiveMaxLeverage}x / {(Number(evaluation.activeTier.maintenanceMarginRate) * 100).toFixed(1)}%
          </div>
        </div>
        <div className="b-stat">
          <div className="b-stat-label">Maker / Taker</div>
          <div className="b-stat-val">
            {market.makerFeeBps.toFixed(1)} / {market.takerFeeBps.toFixed(1)} bp
          </div>
        </div>
      </div>

      {/* AI Desk Strategist Memo */}
      <div className="memo-card">
        <div className="memo-top">
          <span className="memo-badge">{memo.verdict}</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: '#9ca3af' }}>
            DESK STRATEGIST MEMO
          </span>
        </div>
        <h3 className="memo-headline">{memo.headline}</h3>
        <ul className="memo-bullets">
          {memo.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
        <div className="memo-risk">RISK GUARDRAIL: {memo.riskNote}</div>
      </div>

      {/* Ticket Builder */}
      <div className="ticket-section">
        <div className="ticket-title-row">
          <span className="ticket-title">01 · Construct Order Ticket</span>
          <div className="preset-row">
            <button
              type="button"
              className="preset-btn"
              onClick={() => {
                setNotionalUsd(5000);
                setLeverage(2);
                setMaxSpreadBps(50);
                setStopLossPct(10);
                setUseMakerLimit(true);
                setIsArmed(false);
              }}
            >
              SAFE 2× $5K
            </button>
            <button
              type="button"
              className="preset-btn danger"
              onClick={() => {
                setNotionalUsd(150000);
                setLeverage(Math.max(15, market.maxLeverage + 5));
                setMaxSpreadBps(5);
                setStopLossPct(25);
                setIsArmed(false);
              }}
            >
              TEST RISK BLOCK
            </button>
          </div>
        </div>

        <div className="strategy-tabs" role="tablist" aria-label="Execution Strategy">
          <button
            type="button"
            className={`strat-btn ${strategy === 'DELTA_NEUTRAL_CARRY' ? 'active' : ''}`}
            onClick={() => {
              setStrategy('DELTA_NEUTRAL_CARRY');
              setIsArmed(false);
            }}
          >
            SPOT + SHORT PERP
          </button>
          <button
            type="button"
            className={`strat-btn ${strategy === 'PERP_SHORT' ? 'active' : ''}`}
            onClick={() => {
              setStrategy('PERP_SHORT');
              setIsArmed(false);
            }}
          >
            PERP SHORT
          </button>
          <button
            type="button"
            className={`strat-btn ${strategy === 'PERP_LONG' ? 'active' : ''}`}
            onClick={() => {
              setStrategy('PERP_LONG');
              setIsArmed(false);
            }}
          >
            PERP LONG
          </button>
        </div>

        <div className="inputs-grid">
          <div className="dark-field">
            <label htmlFor="bd-notional">Notional Leg (USD)</label>
            <input
              id="bd-notional"
              type="number"
              min={10}
              step={500}
              value={notionalUsd}
              onChange={(e) => {
                setNotionalUsd(Number(e.target.value) || 0);
                setIsArmed(false);
              }}
            />
          </div>
          <div className="dark-field">
            <label htmlFor="bd-leverage">Perp Leverage (×)</label>
            <input
              id="bd-leverage"
              type="number"
              min={1}
              max={50}
              step={1}
              value={leverage}
              onChange={(e) => {
                setLeverage(Math.max(1, Number(e.target.value) || 1));
                setIsArmed(false);
              }}
            />
          </div>
          <div className="dark-field">
            <label htmlFor="bd-spread">Max Spread Guard (bps)</label>
            <input
              id="bd-spread"
              type="number"
              min={1}
              max={500}
              step={5}
              value={maxSpreadBps}
              onChange={(e) => {
                setMaxSpreadBps(Math.max(1, Number(e.target.value) || 1));
                setIsArmed(false);
              }}
            />
          </div>
          <div className="dark-field">
            <label htmlFor="bd-stop">Hard Stop-Loss (%)</label>
            <input
              id="bd-stop"
              type="number"
              min={1}
              max={90}
              step={1}
              value={stopLossPct}
              onChange={(e) => {
                setStopLossPct(Math.max(1, Number(e.target.value) || 1));
                setIsArmed(false);
              }}
            />
          </div>
        </div>

        <div className="maker-toggle-row">
          <span>Execution Order Type:</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`small-dark-btn ${useMakerLimit ? 'active' : ''}`}
              onClick={() => {
                setUseMakerLimit(true);
                setIsArmed(false);
              }}
            >
              POST-ONLY MAKER ({market.makerFeeBps.toFixed(1)} bp)
            </button>
            <button
              type="button"
              className={`small-dark-btn ${!useMakerLimit ? 'active' : ''}`}
              onClick={() => {
                setUseMakerLimit(false);
                setIsArmed(false);
              }}
            >
              IOC TAKER ({market.takerFeeBps.toFixed(1)} bp)
            </button>
          </div>
        </div>
      </div>

      {/* 4-Gate Pre-Trade Risk Control Panel */}
      <div className="risk-panel">
        <div className="risk-header">
          <span className="ticket-title">02 · Live SoDEX 4-Gate Risk Engine</span>
          <span className={`gate-pill ${evaluation.overall}`}>
            VERDICT: {evaluation.overall} · {evaluation.checksum}
          </span>
        </div>

        <div className="gate-list">
          {evaluation.checks.map((chk) => (
            <div key={chk.id} className={`gate-row ${chk.status}`}>
              <div className="gate-row-top">
                <span style={{ fontWeight: 600 }}>{chk.label}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: '#9ca3af', fontSize: 10.5 }}>{chk.metric}</span>
                  <span className={`gate-pill ${chk.status}`}>{chk.status}</span>
                </span>
              </div>
              <div className="gate-row-detail">{chk.detail}</div>
            </div>
          ))}
        </div>

        <div className="economics-strip">
          <div className="econ-cell">
            <div className="b-stat-label">Total Capital</div>
            <div className="b-stat-val">${evaluation.totalCapitalRequiredUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="econ-cell">
            <div className="b-stat-label">Est. Daily Carry</div>
            <div
              className="b-stat-val"
              style={{ color: evaluation.estDailyCarryUsd >= 0 ? '#10b981' : '#f87171' }}
            >
              {evaluation.estDailyCarryUsd >= 0 ? '+' : ''}${evaluation.estDailyCarryUsd.toFixed(2)}
            </div>
          </div>
          <div className="econ-cell">
            <div className="b-stat-label">Net 30d Expected</div>
            <div
              className="b-stat-val"
              style={{ color: evaluation.net30dExpectedUsd >= 0 ? '#10b981' : '#f87171' }}
            >
              {evaluation.net30dExpectedUsd >= 0 ? '+' : ''}${evaluation.net30dExpectedUsd.toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit 2-Step Confirmation Gate */}
      <div className="arm-zone">
        {!evaluation.canArm ? (
          <button type="button" className="btn-arm blocked" disabled>
            EXECUTION BLOCKED BY RISK ENGINE — RESOLVE RED GATES
          </button>
        ) : !isArmed ? (
          <button
            type="button"
            className="btn-arm"
            onClick={() => setIsArmed(true)}
          >
            01 · ARM RISK TICKET ({evaluation.checksum})
          </button>
        ) : (
          <div className="armed-box">
            <div className="armed-summary">
              <strong>ARMED — HUMAN CONFIRMATION REQUIRED ({evaluation.checksum})</strong>
              <br />
              {strategy === 'DELTA_NEUTRAL_CARRY'
                ? `BUY ${evaluation.quantizedQty.toFixed(market.quantityPrecision)} ${market.spotDisplayName} SPOT + SELL ${evaluation.quantizedQty.toFixed(market.quantityPrecision)} ${market.symbol} PERP @ ${leverage}×`
                : `${strategy === 'PERP_SHORT' ? 'SELL' : 'BUY'} ${evaluation.quantizedQty.toFixed(market.quantityPrecision)} ${market.symbol} PERP @ ${leverage}× (Stop ${stopLossPct}%)`}
              <br />
              Zero real funds leave your wallet. Staging generates a signed-ready local Python SDK
              ticket.
            </div>
            <div className="armed-actions">
              <button
                type="button"
                className="btn-confirm"
                onClick={handleConfirmStage}
              >
                02 · CONFIRM &amp; STAGE TO BLOTTER
              </button>
              <button
                type="button"
                className="btn-cancel"
                onClick={() => setIsArmed(false)}
              >
                DISARM
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Staged Paper Blotter & SDK Export */}
      <div className="staged-section">
        <div className="ticket-title-row" style={{ marginBottom: 4 }}>
          <span className="ticket-title">
            03 · Staged Audit Blotter ({stagedTickets.length})
          </span>
          {latestStaged && (
            <div style={{ display: 'flex', gap: 5 }}>
              <button
                type="button"
                className={`small-dark-btn ${exportFormat === 'PYTHON' ? 'active' : ''}`}
                onClick={() => setExportFormat('PYTHON')}
              >
                PYTHON SDK
              </button>
              <button
                type="button"
                className={`small-dark-btn ${exportFormat === 'JSON' ? 'active' : ''}`}
                onClick={() => setExportFormat('JSON')}
              >
                JSON
              </button>
              <button
                type="button"
                className="small-dark-btn"
                onClick={() =>
                  handleCopy(
                    latestStaged.id,
                    exportFormat === 'PYTHON'
                      ? latestStaged.pythonSdkSnippet
                      : latestStaged.jsonPayload,
                  )
                }
              >
                {copiedId === latestStaged.id ? 'COPIED ✓' : 'COPY'}
              </button>
            </div>
          )}
        </div>

        {!latestStaged ? (
          <div style={{ fontSize: 12, color: '#9ca3af', fontFamily: 'var(--font-mono)' }}>
            No tickets staged yet. Pass all 4 SoDEX risk gates, click ARM, and confirm to export a
            zero-custody <code>sodex-python-sdk</code> execution script.
          </div>
        ) : (
          <div className="staged-item">
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#10b981' }}>
              <span>
                ✓ {latestStaged.marketSymbol} ({latestStaged.input.strategy})
              </span>
              <span>{latestStaged.checksum}</span>
            </div>
            <div style={{ color: '#9ca3af', fontSize: 10.5, marginTop: 2 }}>
              Staged {latestStaged.stagedAt.slice(11, 19)} UTC · $
              {latestStaged.input.notionalUsd.toLocaleString()} @ {latestStaged.input.leverage}× ·
              Est 30d net ${latestStaged.evaluation.net30dExpectedUsd.toFixed(2)}
            </div>
            <pre className="code-export">
              {exportFormat === 'PYTHON'
                ? latestStaged.pythonSdkSnippet
                : latestStaged.jsonPayload}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
}
