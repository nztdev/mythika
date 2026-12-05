/* chess/perf-logic.js — turns raw frame times into something readable. Pure functions, no page code (so it can be tested). */

export function summarize(frameMs){
  const n = frameMs.length;
  if (!n) return null;
  const s = [...frameMs].sort((a, b) => a - b), at = (p) => s[Math.min(n - 1, Math.floor(n * p))];
  const mean = frameMs.reduce((a, b) => a + b, 0) / n;
  return { frames: n, seconds: frameMs.reduce((a, b) => a + b, 0) / 1000, avgFps: 1000 / mean, medianMs: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99),
           worstMs: s[n - 1], over33: frameMs.filter((x) => x > 33.4).length };
}

// A phone refreshes at 60 Hz (some at 120), so 55+ with no long frames is as smooth as it gets.
export function verdict(sum){
  if (!sum) return { level: 'none', text: 'No data yet' };
  if (sum.avgFps >= 55 && sum.p95Ms <= 20) return { level: 'great', text: 'Smooth' };
  if (sum.avgFps >= 40 && sum.p95Ms <= 34) return { level: 'ok', text: 'Playable, with some hitches' };
  return { level: 'poor', text: 'Struggling' };
}

export function formatReport({ summary, snap }){
  const f = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '?'), c = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '?');
  const v = verdict(summary);
  return [
    'MYTHIKA chess performance test',
    summary ? `Verdict: ${v.text} (${f(summary.avgFps)} fps average)` : 'Verdict: no frames were measured',
    summary ? `Frames: ${summary.frames} in ${f(summary.seconds, 0)} s · median ${f(summary.medianMs)} ms · 95% under ${f(summary.p95Ms)} ms · worst ${f(summary.worstMs)} ms · over 33 ms: ${summary.over33}` : '',
    `Board: ${snap.skinCount} statue${snap.skinCount === 1 ? '' : 's'}, ${c(snap.skinTris)} triangles in figures (budget ${c(snap.budget)})`,
    `Drawn per frame: ${c(snap.drawCalls)} draw calls, ${c(snap.triangles)} triangles · geometries ${c(snap.geometries)} · textures ${c(snap.textures)}`,
    `Device: ${snap.device} · pixel ratio ${f(snap.dpr, 1)} · canvas ${snap.canvas} · GPU: ${snap.gpu}`,
    `Stress test (statues on the Shadow's side): ${snap.stress ? 'ON' : 'off'}`,
  ].filter(Boolean).join('\n');
}

// The table from "Compare settings": one line per option, the best marked, each with its gain over the first (current) setting.
export function formatComparison(results){
  const f = (n) => (Number.isFinite(n) ? n.toFixed(1) : '?');
  const ok = results.filter((r) => r.summary);
  if (!ok.length) return 'Compare settings: nothing was measured';
  const base = ok[0].summary.avgFps, best = ok.reduce((b, r) => (r.summary.avgFps > b.summary.avgFps ? r : b), ok[0]);
  return ['Compare settings (each option tried alone, then the cheap ones together). fps = frames per second, higher is better:']
    .concat(ok.map((r, i) => {
      const raw = r.summary.avgFps - base, gain = Math.abs(raw) < 0.05 ? 0 : raw;       // no "-0.0"
      return `${r === best ? '★' : ' '} ${f(r.summary.avgFps).padStart(5)} fps · 95% under ${f(r.summary.p95Ms).padStart(4)} ms · ${i === 0 ? 'baseline   ' : (gain >= 0 ? '+' : '') + f(gain).padStart(5) + '     '}${r.name}`;
    })).join('\n');
}
