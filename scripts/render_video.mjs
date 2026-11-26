import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const TMP = `/tmp/basisdesk-video-${Date.now()}`;
fs.mkdirSync(TMP, { recursive: true });

const SCENES = [
  {
    id: '01',
    img: '01-carry-matrix.png',
    kicker: '01 / 06 · LIVE SODEX MAINNET TELEMETRY',
    caption: 'BasisDesk — Real-Time Hourly Funding Carry Matrix (100 Perps × 46 Spot Markets)',
    narration:
      'Meet BasisDesk, a one-person on-chain cash-and-carry and risk-gated execution desk built for SoDEX Mainnet and SoSoValue. Out of the box, BasisDesk streams live tickers, hourly funding rates, and margin tier rules directly from the SoDEX Mainnet gateway across one hundred perp markets and forty-six spot books, spanning tokenized equities like Nvidia and AMD, crypto majors, gold, and SoSoValue SSI indexes.',
  },
  {
    id: '02',
    img: '04-spot-perp-arb.png',
    kicker: '02 / 06 · ON-VENUE CASH-AND-CARRY ARBITRAGE',
    caption: 'Live Spot ↔ Perp Overlaps — True Net Carry After Spread & SoDEX Maker/Taker Fees',
    narration:
      'Because SoDEX lists native spot and hourly-funding perpetuals on the same ValueChain orderbook, BasisDesk automatically pairs every live spot-to-perp overlap across tokenized equities, crypto majors, and gold. Our quantitative engine computes true net carry after actual bid-ask spreads and SoDEX fee tiers, surfacing exact break-even days and thirty-day delta-neutral returns.',
  },
  {
    id: '03',
    img: '02-risk-block.png',
    kicker: '03 / 06 · LIVE 4-GATE PRE-TRADE RISK ENGINE',
    caption: 'Hard-Blocking Unsafe Leverage, Oversized Notional, Wide Spreads & Thin Liq Buffers',
    narration:
      'Insight without risk discipline blows up solo accounts. When constructing an order ticket on the dark execution blotter, BasisDesk checks four live risk gates against SoDEX symbol rules: margin tier leverage caps, notional and step-size bounds, a live spread guard, and isolated liquidation buffer. Pushing leverage past the symbol margin tier immediately triggers a hard crimson block, locking execution until risk limits are restored.',
  },
  {
    id: '04',
    img: '03-armed-staged.png',
    kicker: '04 / 06 · 2-STEP HUMAN GATE & ZERO-CUSTODY SDK',
    caption: 'ARM → STAGE Confirmation Checksum & Ready-to-Run sodex-python-sdk Export',
    narration:
      'Switching back to a disciplined two-x delta-neutral Nvidia hedge passes every risk gate with a deterministic audit checksum. After an explicit two-step confirmation, Arm then Confirm and Stage to Blotter, BasisDesk records the paper ticket and exports a ready-to-run sodex-python-sdk execution script with a live pre-sign spread assertion. Private keys never enter the browser.',
  },
  {
    id: '05',
    img: '05-sosovalue-ssi.png',
    kicker: '05 / 06 · SOSOVALUE MACRO & ON-CHAIN SSI BASKETS',
    caption: 'Live SoDEX SSI Spot Books (MAG7.ssi, DEFI.ssi, MEME.ssi, USSI) + Open API v1 Connector',
    narration:
      'BasisDesk also connects SoSoValue macro regime intelligence with live on-chain SoDEX SSI index books, tracking MAG7 dot ssi, DeFi dot ssi, Meme dot ssi, USSI, and wrapped SOSO alongside an in-memory SoSoValue Open API connector for live US spot ETF flows and market news.',
  },
  {
    id: '06',
    img: '06-mirror-router.png',
    kicker: '06 / 06 · MIRROR MULTI-CHAIN CAPITAL ROUTER',
    caption: 'Live /asset/config?name=USDC — Base $0 Bridge Withdrawals & 60s Solana Deposits',
    narration:
      'Finally, the Mirror Capital Router pulls live USDC asset configs across seven chains so a solo operator immediately spots zero-dollar Base bridge withdrawals and sixty-second Solana deposits before rebalancing margin. BasisDesk turns SoDEX and SoSoValue into a complete, risk-first on-chain finance desk.',
  },
];

function probeDuration(filePath) {
  const out = execFileSync('/opt/homebrew/bin/ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ], { encoding: 'utf8' });
  return parseFloat(out.trim());
}

function renderBroadcastSlide(scene) {
  const srcImg = path.join(SHOTS, scene.img);
  const b64 = fs.readFileSync(srcImg).toString('base64');
  const htmlPath = path.join(TMP, `slide-${scene.id}.html`);
  const pngPath = path.join(TMP, `slide-${scene.id}.png`);
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #0d0e10; }
  .frame { width: 1920px; height: 1080px; display: flex; flex-direction: column; }
  .stage {
    flex: 1; display: flex; align-items: center; justify-content: center; padding: 18px 34px 10px;
    background: #0d0e10;
  }
  .stage img {
    max-width: 100%; max-height: 954px; border: 2px solid #272b33;
    box-shadow: 0 20px 60px rgba(0,0,0,0.65);
  }
  .bar {
    height: 96px; background: #111317; border-top: 3px solid #f97316;
    display: flex; align-items: center; justify-content: space-between; padding: 0 42px;
  }
  .left { display: flex; flex-direction: column; gap: 5px; }
  .kicker { font: 700 15px/1 'Menlo', monospace; color: #f97316; letter-spacing: 0.12em; }
  .cap { font: 600 26px/1.15 Georgia, serif; color: #faf6f0; }
  .brand { font: 700 22px/1 'Menlo', monospace; color: #10b981; border: 1px solid #10b981; padding: 9px 16px; letter-spacing: 0.08em; }
</style>
</head>
<body>
  <div class="frame">
    <div class="stage"><img src="data:image/png;base64,${b64}" /></div>
    <div class="bar">
      <div class="left">
        <div class="kicker">${scene.kicker}</div>
        <div class="cap">${scene.caption}</div>
      </div>
      <div class="brand">BASISDESK · SODEX LIVE</div>
    </div>
  </div>
</body>
</html>`;
  fs.writeFileSync(htmlPath, html);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    '--disable-gpu',
    '--window-size=1920,1080',
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], { stdio: 'ignore' });
  return pngPath;
}

const segmentFiles = [];
for (const s of SCENES) {
  const slidePng = renderBroadcastSlide(s);
  const aiff = path.join(TMP, `scene-${s.id}.aiff`);
  const wav = path.join(TMP, `scene-${s.id}.wav`);
  const mp4 = path.join(TMP, `scene-${s.id}.mp4`);

  execFileSync('say', ['-v', 'Daniel', '-r', '186', '-o', aiff, s.narration]);
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-y', '-i', aiff, '-ar', '44100', '-ac', '2', wav], { stdio: 'ignore' });
  const dur = (probeDuration(wav) + 0.55).toFixed(2);

  execFileSync('/opt/homebrew/bin/ffmpeg', [
    '-y',
    '-loop', '1',
    '-i', slidePng,
    '-i', wav,
    '-c:v', 'libx264',
    '-tune', 'stillimage',
    '-pix_fmt', 'yuv420p',
    '-r', '30',
    '-c:a', 'aac',
    '-b:a', '160k',
    '-t', dur,
    '-shortest',
    mp4,
  ], { stdio: 'ignore' });

  segmentFiles.push(mp4);
  console.log(`Rendered scene ${s.id} (${dur}s)`);
}

const concatList = path.join(TMP, 'concat.txt');
fs.writeFileSync(concatList, segmentFiles.map((f) => `file '${f}'`).join('\n'));
const finalOut = path.join(ROOT, 'docs', 'basisdesk-demo.mp4');

execFileSync('/opt/homebrew/bin/ffmpeg', [
  '-y',
  '-f', 'concat',
  '-safe', '0',
  '-i', concatList,
  '-c', 'copy',
  '-movflags', '+faststart',
  finalOut,
], { stdio: 'ignore' });

const totalDur = probeDuration(finalOut);
const sizeMb = (fs.statSync(finalOut).size / (1024 * 1024)).toFixed(2);
console.log(`FINAL VIDEO: ${finalOut} (${totalDur.toFixed(1)}s, ${sizeMb} MB)`);
fs.rmSync(TMP, { recursive: true, force: true });
