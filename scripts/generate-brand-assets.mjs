import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const publicDir = path.join(rootDir, "public");
const iconSvg = fs.readFileSync(path.join(publicDir, "icon.svg"), "utf8");

const browser = await chromium.launch({ headless: true });

async function renderIcon(size, outName) {
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  try {
    const p = await ctx.newPage();
    await p.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent;}
        svg{display:block;width:${size}px;height:${size}px;}
      </style></head><body>${iconSvg}</body></html>`,
      { waitUntil: "load" },
    );
    await p.screenshot({ path: path.join(publicDir, outName), omitBackground: true });
  } finally {
    await ctx.close();
  }
}

try {
  await renderIcon(48, "icon-48.png");
  await renderIcon(180, "icon-180.png");
  await renderIcon(512, "icon-512.png");

  // 1200x630 OG / Social Card (harmonized with ReproSnap Chrono Shutter family)
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const inlineIcon = iconSvg.replace(/width="128"\s+height="128"/, 'width="84" height="84"');
  await p.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{
        width:1200px;height:630px;overflow:hidden;
        background:radial-gradient(circle at 14% 12%, #1b2434 0%, #0b0e16 48%, #05070c 100%);
        color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,system-ui,sans-serif;
        display:grid;grid-template-columns:1.08fr 0.92fr;gap:40px;align-items:center;padding:54px 62px;
        position:relative;
      }
      .grid-bg{
        position:absolute;inset:0;pointer-events:none;opacity:.11;
        background-image:linear-gradient(to right, rgba(148,163,184,.25) 1px, transparent 1px),
                         linear-gradient(to bottom, rgba(148,163,184,.25) 1px, transparent 1px);
        background-size:44px 44px;
      }
      .glow{
        position:absolute;left:-70px;top:-70px;width:440px;height:440px;border-radius:999px;pointer-events:none;
        background:radial-gradient(circle, rgba(16,185,129,.16) 0%, rgba(16,185,129,0) 68%);
      }
      .left{position:relative;z-index:1;display:flex;flex-direction:column;gap:20px;}
      .brand{display:flex;align-items:center;gap:16px;}
      .brand-meta{display:flex;flex-direction:column;gap:4px;}
      .brand-name{font-size:33px;font-weight:800;letter-spacing:-0.04em;color:#ffffff;}
      .brand-name span{font-weight:500;color:#cbd5e1;}
      .brand-name i{font-style:normal;color:#34d399;}
      .brand-sub{font-size:14.5px;font-weight:600;color:#94a3b8;}
      h1{font-size:40px;line-height:1.15;letter-spacing:-0.035em;font-weight:800;color:#f8fafc;}
      h1 em{font-style:normal;color:#ffffff;border-bottom:3px solid #10b981;padding-bottom:2px;}
      .desc{font-size:17.5px;line-height:1.52;color:#b6c0d1;max-width:540px;}
      .pills{display:flex;flex-wrap:nowrap;gap:8px;margin-top:4px;}
      .pill{
        padding:7px 12px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;
        background:rgba(255,255,255,.06);border:1px solid rgba(148,163,184,.28);color:#e2e8f0;
      }
      .pill.ok{background:rgba(16,185,129,.15);border-color:rgba(52,211,153,.42);color:#a7f3d0;}
      .right{
        position:relative;z-index:1;background:#0e121b;border:1px solid rgba(255,255,255,.12);
        border-radius:18px;padding:22px;box-shadow:0 28px 70px rgba(0,0,0,.68);
        display:flex;flex-direction:column;gap:14px;
      }
      .win-bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid #1e2433;}
      .win-title{font-size:13px;font-weight:700;color:#cbd5e1;}
      .seal{font-size:12px;font-weight:700;color:#a7f3d0;background:#052e16;border:1px solid #10b981;padding:3px 10px;border-radius:999px;}
      .nodes{display:grid;gap:10px;}
      .node{
        display:flex;align-items:center;justify-content:space-between;gap:12px;
        padding:12px 14px;border-radius:11px;background:#070a12;border:1px solid #1e293b;
      }
      .node.vault{border-color:rgba(16,185,129,.45);background:rgba(16,185,129,.06);}
      .node strong{font-size:13.5px;font-family:'Cascadia Code','Consolas',monospace;color:#f8fafc;display:block;}
      .node small{font-size:12px;color:#94a3b8;}
      .st{font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:#052e16;color:#86efac;border:1px solid #16a34a;white-space:nowrap;}
      .foot{display:flex;justify-content:space-between;align-items:center;font-size:12.5px;color:#94a3b8;padding-top:4px;font-family:'Cascadia Code','Consolas',monospace;}
    </style></head><body>
      <div class="grid-bg"></div>
      <div class="glow"></div>
      <div class="left">
        <div class="brand">
          ${inlineIcon}
          <div class="brand-meta">
            <span class="brand-name">Repro<span>Web Agent</span><i>.</i></span>
            <span class="brand-sub">Repro Suite · WWAW 0.3 / MCP / A2A Diagnostic Node</span>
          </div>
        </div>
        <h1>Zero-Leak Browser<br/><em>Diagnostic</em> &amp; Repro Node.</h1>
        <p class="desc">Isolate sensitive traces locally in sly_data, diagnose causal failure chains, and synthesize SHA-256 sealed Playwright specs.</p>
        <div class="pills">
          <span class="pill ok">sly_data Zero-Leak</span>
          <span class="pill">WWAW 0.3 · MCP</span>
          <span class="pill">SHA-256 Audit Seal</span>
        </div>
      </div>
      <div class="right">
        <div class="win-bar">
          <span class="win-title">Declarative Topology · reproweb.network.json</span>
          <span class="seal">● Seal Verified ✓</span>
        </div>
        <div class="nodes">
          <div class="node vault">
            <div><strong>causal_privacy_analyzer</strong><small>11-rule local redaction · 2.5s causal chain</small></div>
            <span class="st">0 Leaks</span>
          </div>
          <div class="node">
            <div><strong>playwright_spec_builder</strong><small>Deterministic semantic locators · $0 tokens</small></div>
            <span class="st">Synthesized</span>
          </div>
          <div class="node">
            <div><strong>conformance_gatekeeper</strong><small>Assertion lint + tamper-evident SHA-256 seal</small></div>
            <span class="st">5/5 PASS</span>
          </div>
        </div>
        <div class="foot"><span>reproweb-agent.vercel.app</span><span>ReproSnap Ecosystem</span></div>
      </div>
    </body></html>`,
    { waitUntil: "load" },
  );
  await p.screenshot({ path: path.join(publicDir, "og-card.png") });
  await ctx.close();

  for (const f of ["icon.svg", "icon-48.png", "icon-180.png", "icon-512.png", "og-card.png"]) {
    console.log(f.padEnd(16), fs.statSync(path.join(publicDir, f)).size, "bytes");
  }
} finally {
  await browser.close();
}
