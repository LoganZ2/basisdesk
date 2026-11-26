import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const htmlPath = path.join(ROOT, 'docs', '_icon_render.html');
const pngPath = path.join(ROOT, 'docs', 'basisdesk-icon.png');

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 512px; height: 512px; overflow: hidden; background: #0d0e10; }
  .wrap {
    width: 512px; height: 512px; display: grid; grid-template-columns: 1fr 1fr;
    border: 14px solid #141414; box-sizing: border-box; position: relative;
  }
  .left {
    background: #faf6f0; display: flex; flex-direction: column; justify-content: space-between;
    padding: 36px 26px; border-right: 6px solid #141414;
  }
  .right {
    background: #0d0e10;
    background-image: linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px);
    background-size: 32px 32px;
    display: flex; flex-direction: column; justify-content: space-between; padding: 36px 26px;
  }
  .kicker { font: 700 22px/1 'Menlo', monospace; letter-spacing: 0.14em; }
  .big-b { font: 700 230px/0.82 Georgia, serif; color: #141414; margin-left: -6px; }
  .big-d { font: 700 230px/0.82 Georgia, serif; color: #f97316; margin-left: -6px; }
  .tag-l { font: 700 20px/1 'Menlo', monospace; color: #123626; background: #d4e4dc; padding: 8px 10px; border: 2px solid #141414; display: inline-block; }
  .tag-r { font: 700 20px/1 'Menlo', monospace; color: #10b981; border: 2px solid #10b981; padding: 8px 10px; display: inline-block; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="left">
      <div class="kicker" style="color:#52504c">SPOT</div>
      <div class="big-b">B</div>
      <div><span class="tag-l">CARRY</span></div>
    </div>
    <div class="right">
      <div class="kicker" style="color:#f97316">PERP</div>
      <div class="big-d">D</div>
      <div><span class="tag-r">RISK ✓</span></div>
    </div>
  </div>
</body>
</html>`;

fs.writeFileSync(htmlPath, html);
execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new',
  '--disable-gpu',
  '--window-size=512,512',
  `--screenshot=${pngPath}`,
  `file://${htmlPath}`,
]);
fs.unlinkSync(htmlPath);
console.log('Generated crisp 512x512 icon:', pngPath);
