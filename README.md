# BasisDesk — One-Person On-Chain Carry, Basis & Risk-Gated Execution Desk

**Built for the SoSoValue × SoDEX Buildathon (Wave 3)**

> *From live cross-asset telemetry to margin-tier risk validation and zero-custody `sodex-python-sdk` execution — designed for solo on-chain traders operating across tokenized equities, crypto majors, commodities, and SoSoValue SSI indexes.*

- **Live Web App:** https://loganz2.github.io/basisdesk/
- **Repository:** https://github.com/LoganZ2/basisdesk
- **License:** Apache-2.0

---

## Why BasisDesk?

SoDEX (`mainnet-gw.sodex.dev`) is one of the only on-chain CLOBs where **Tokenized Equities** (`NVDA`, `AMD`, `AMZN`, `AAPL`, `TSLA`, `SPCX`, `ANT`), **Crypto Majors** (`BTC`, `ETH`, `SOL`, `HYPE`, `SOSO`), **Gold & Energy RWAs** (`XAUT`, `BRENTOIL`), and **SoSoValue SSI Index Baskets** (`MAG7ssi`, `DEFIssi`, `MEMEssi`, `USSI`) trade side-by-side with **hourly funding** (`fundingInterval = 3600s`) and **32 native Spot ↔ Perp overlapping pairs**.

During active dispersion windows, tokenized equity perps frequently print **60%–160%+ annualized hourly funding** against their own on-venue SoDEX spot pairs — yet solo traders lack an integrated desk that:
1. Calculates **true net carry** after actual live top-of-book spreads and SoDEX maker/taker fees (**Break-Even Days** & **Net 30-Day Carry**),
2. Pairs SoDEX microstructure with **SoSoValue Open API** ETF flows, sector spotlight, and live on-chain **SSI index** pricing,
3. Enforces **hard pre-trade risk controls** directly against SoDEX's live `marginTiers`, `stepSize`, `tickSize`, `minNotional`, `maxNotional`, spread guard, and liquidation distance,
4. Requires an explicit **2-step human confirmation gate (`ARM → CONFIRM & STAGE`)** and exports a zero-custody **`sodex-python-sdk`** script so private keys **never touch the browser**.

---

## Live Production APIs Integrated

### 1. SoDEX Mainnet REST (`https://mainnet-gw.sodex.dev/api/v1`, browser-native CORS)
| Endpoint | Purpose in BasisDesk |
| --- | --- |
| `GET /perps/markets/tickers` | Real-time mark/index prices, bid/ask spreads, hourly `fundingRate`, `nextFundingTime`, 24h turnover & OI across 100 live perp markets |
| `GET /perps/markets/symbols` | Live `marginTiers[]`, `maxLeverage`, `fundingInterval`, `makerFee`, `takerFee`, `tickSize`, `stepSize`, `minNotional`, `maxNotional` |
| `GET /spot/markets/tickers` | Live Spot prices & bid/ask spreads across 46 markets including 32 Spot↔Perp pairs, `WSOSO_vUSDC`, and SoSoValue SSI indexes |
| `GET /spot/markets/symbols` | Spot precision, fee schedules, and base-coin normalization (`vBTC_vUSDC` ↔ `BTC-USD`, `WSOSO_vUSDC` ↔ `SOSO-USD`) |
| `GET /asset/config?name=USDC` | Live Mirror Protocol multi-chain USDC capital router across 7 chains (highlighting `BASE_ETH` `$0` bridge withdrawals & `SOL` `60s` deposits) |

### 2. SoSoValue Open API (`https://openapi.sosovalue.com/openapi/v1`, header `x-soso-api-key`)
- Optional in-memory API key drawer (strictly RAM-only, never written to `localStorage`) streaming:
  - `GET /etfs/summary-history?symbol=BTC&country_code=US` & `ETH`
  - `GET /currencies/sector-spotlight`
  - `GET /feeds/news`
- When unauthenticated, BasisDesk combines live SoDEX on-chain **SSI index** spot quotes (`vMAG7ssi_vUSDC`, `vDEFIssi_vUSDC`, `vMEMEssi_vUSDC`, `vUSSI_vUSDC`, `WSOSO_vUSDC`) with transparent baseline regime indicators so judges can inspect the full workflow immediately without credentials.

---

## 4-Gate Pre-Trade Risk Engine & Security Model

Before any trade ticket can be armed or exported, `src/engine/riskGate.ts` evaluates four deterministic gates against live SoDEX symbol rules:

1. **Margin Tier & Leverage Cap (`MARGIN_TIER`)** — Resolves the exact `marginTiers[]` bracket for the user's notional size and **BLOCKS** any leverage above `Math.min(symbol.maxLeverage, activeTier.maxLeverage)`.
2. **SoDEX Symbol & Hedge Rules (`SYMBOL_SPEC`)** — Enforces `status === "TRADING"`, `minNotional`, `maxNotional`, `stepSize` quantization, `tickSize` snapping, and verifies a native SoDEX spot pair exists before permitting `DELTA_NEUTRAL_CARRY`.
3. **Spread Guard & Carry Edge (`SPREAD_CARRY`)** — **BLOCKS** execution if live combined bid-ask spread exceeds the trader's bps guard or if negative funding would bleed carry on a short-perp hedge.
4. **Liquidation & Stop Buffer (`LIQ_BUFFER`)** — Computes isolated liquidation price using live `maintenanceMarginRate` and `maintenanceDeduction`, **BLOCKING** tickets with `< 8%` liquidation buffer or a stop-loss placed beyond liquidation.

**Zero-Custody Guarantee:** BasisDesk never asks for seed phrases, private keys, or signing approvals in the browser. Passing all 4 gates unlocks a **2-Step Human Confirmation (`01 ARM → 02 CONFIRM & STAGE`)** that records a deterministic checksum (`BD-XXXXXXXX`) and exports a ready-to-run `sodex-python-sdk` script with a live spread re-check assertion.

---

## Quick Start

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

All 15 quantitative and risk-engine unit tests (`tests/basisdesk.test.ts`) execute deterministically against captured SoDEX Mainnet schemas.
