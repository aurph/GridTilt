#!/usr/bin/env node
// GridTilt terminal dashboard. Pulls live API, renders an ANSI board.
// Usage: gridtilt            one-shot snapshot
//        gridtilt --watch    live, refreshes every 60s (Ctrl-C to quit)
//        gridtilt --watch 30 custom interval in seconds
const B = "https://gridtilt.com";
const O = "\x1b[38;5;208m";   // GridTilt orange
const CY = "\x1b[38;5;51m";   // cyan (AMD)
const DIM = "\x1b[38;5;244m";
const GN = "\x1b[38;5;42m";
const RD = "\x1b[38;5;203m";
const BD = "\x1b[1m";
const R = "\x1b[0m";
const W = 66;

const args = process.argv.slice(2);
const watch = args.includes("--watch") || args.includes("-w");
const iArg = args.find((a) => /^\d+$/.test(a));
const interval = Math.max(10, iArg ? +iArg : 60) * 1000;

const get = async (e) => {
  try { const r = await fetch(`${B}/api/${e}`, { signal: AbortSignal.timeout(15000) }); return await r.json(); }
  catch { return null; }
};
const pad = (s, n) => { const len = s.replace(/\x1b\[[0-9;]*m/g, "").length; return s + " ".repeat(Math.max(0, n - len)); };
const bar = (v, max, w, col) => { const n = Math.round((v / max) * w); return col + "█".repeat(n) + DIM + "░".repeat(w - n) + R; };
const sign = (n) => n == null ? DIM + "  —  " + R : (n >= 0 ? GN + "+" + n.toFixed(1) + "%" : RD + n.toFixed(1) + "%") + R;
const num = (n) => n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : String(n);

const line = () => O + "├" + "─".repeat(W) + "┤" + R;
const top = () => O + "┌" + "─".repeat(W) + "┐" + R;
const bot = () => O + "└" + "─".repeat(W) + "┘" + R;
const row = (s) => O + "│" + R + " " + pad(s, W - 2) + " " + O + "│" + R;
const head = (s) => O + "│" + R + " " + BD + O + pad(s, W - 2) + R + " " + O + "│" + R;

async function render() {
  const [kpi, cl, dl, gpu, ec] = await Promise.all([
    get("kpis"), get("clusters/metrics"), get("deals/metrics"), get("gpu-prices/metrics"), get("gpu-economics"),
  ]);
  const out = [];
  out.push(top());
  out.push(head(`GRID${R}${DIM}·${R}${BD}${O}TILT   ${R}${DIM}AI Power Infrastructure · ${watch ? "live ●" : "snapshot"}`));
  out.push(line());
  if (kpi) {
    out.push(head("MARKET"));
    out.push(row(`${pad("AI Power Index", 18)}${BD}${O}${pad(String(kpi.aiPowerIndex), 8)}${R}${bar(kpi.aiPowerIndex, 100, 22, O)}`));
    out.push(row(`${pad("Grid Stress", 18)}${BD}${pad(String(kpi.gridStress), 8)}${R}${bar(kpi.gridStress, 100, 22, RD)}`));
    out.push(row(`${pad("SMR Policy", 18)}${BD}${pad(String(kpi.smrPolicyScore), 8)}${R}${bar(kpi.smrPolicyScore, 10, 22, GN)}`));
    out.push(row(`${DIM}NVDA ${sign(kpi.constituents.nvdaChange)}${DIM}  CEG ${sign(kpi.constituents.cegChange)}${DIM}  VST ${sign(kpi.constituents.vstChange)}`));
    out.push(line());
  }
  if (cl) {
    out.push(head("COMPUTE BUILDOUT"));
    out.push(row(`${BD}${cl.clusterCount}${R} clusters   ${BD}${(cl.totalPlannedMW/1000).toFixed(0)} GW${R} planned   ${BD}${(cl.operationalMW/1000).toFixed(1)} GW${R} live`));
    out.push(row(`${BD}${num(cl.totalGpus)}${R} GPUs mapped across ${cl.byOperator.length}+ operators`));
    const mx = Math.max(...cl.byOperator.slice(0,4).map(o=>o.plannedMW));
    cl.byOperator.slice(0,4).forEach(o => out.push(row(`${pad(o.operator, 20)}${bar(o.plannedMW, mx, 20, O)} ${DIM}${(o.plannedMW/1000).toFixed(1)}GW`)));
    out.push(line());
  }
  if (dl) {
    out.push(head("POWER DEALS"));
    out.push(row(`${BD}${dl.dealCount}${R} deals   ${BD}${(dl.totalContractedMW/1000).toFixed(1)} GW${R} contracted   top: ${BD}${O}${dl.topBuyer}${R}`));
    const mx = Math.max(...dl.byType.map(t=>t.mw));
    dl.byType.forEach(t => out.push(row(`${pad(t.key, 20)}${bar(t.mw, mx, 20, CY)} ${DIM}${(t.mw/1000).toFixed(1)}GW`)));
    out.push(line());
  }
  if (gpu && ec) {
    out.push(head("GPU RENTAL  ·  $/GPU-hr"));
    const rows = gpu.rows.slice().sort((a,b)=>b.current-a.current).slice(0,6);
    const mx = Math.max(...rows.map(r=>r.current));
    rows.forEach(r => {
      const col = r.vendor === "AMD" ? CY : O;
      out.push(row(`${col}${pad(r.model, 8)}${R}${BD}${pad("$"+r.current, 8)}${R}${bar(r.current, mx, 20, col)} ${sign(r.changes?.y1)}`));
    });
    const cheap = ec.rows[0];
    out.push(row(`${DIM}cheapest compute: ${CY}${cheap.model}${DIM} at $${cheap.usdPerPflopHr}/PFLOP-hr`));
    out.push(line());
  }
  const stamp = new Date().toISOString().slice(0,16).replace("T"," ");
  out.push(row(`${DIM}gridtilt.com   ·   ${watch ? `refreshing every ${interval/1000}s · ` : ""}${stamp} UTC`));
  out.push(bot());
  return "\n" + out.join("\n") + "\n";
}

if (watch) {
  process.stdout.write("\x1b[?25l"); // hide cursor
  const cleanup = () => { process.stdout.write("\x1b[?25h\n"); process.exit(0); };
  process.on("SIGINT", cleanup);
  const tick = async () => {
    const frame = await render();
    process.stdout.write("\x1b[2J\x1b[H" + frame + DIM + "  Ctrl-C to quit" + R + "\n");
  };
  await tick();
  setInterval(tick, interval);
} else {
  console.log(await render());
}
