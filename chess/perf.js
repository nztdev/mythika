/* chess/perf.js — a developer readout of how the board performs on THIS device.
   Open chess.html?perf=1 . Nothing is shown or measured otherwise.
     - live frame rate, worst recent frame, and what is being drawn
     - "Run 10 s test": measures 10 seconds and gives a report you can copy and send
   Combine with ?dev=1 (every spirit unlocked) and ?stress=shadow (statues on the Shadow's side too). */
import { session } from './session.js';
import { CONFIG } from './config.js';
import { skinTrianglesOnBoard } from './skins.js';
import { summarize, verdict, formatReport } from './perf-logic.js';

export function initPerf(){
  let enabled = false;
  try { enabled = new URLSearchParams(location.search).get('perf') === '1'; } catch (e) { /* no page: not enabled */ }
  if (!enabled) return { frame(){} };

  const ring = []; let bench = null, last = 0, lastPaint = 0, report = '';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;bottom:52px;z-index:900;max-width:min(94vw,380px);background:rgba(8,8,16,.9);border:1px solid rgba(201,168,76,.4);border-radius:10px;padding:8px 10px;font:11px/1.5 "DM Mono",monospace;color:#f0ecdf;';
  box.innerHTML = '<div id="perf-live"></div><div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button id="perf-run">Run 10 s test</button><button id="perf-copy" hidden>Copy results</button><button id="perf-hide">Hide</button></div><pre id="perf-out" style="white-space:pre-wrap;margin:6px 0 0;font:inherit;color:#e8c96a" hidden></pre>';
  document.body.appendChild(box);
  box.querySelectorAll('button').forEach((b) => { b.style.cssText = 'font:inherit;padding:5px 9px;border-radius:6px;border:1px solid rgba(201,168,76,.45);background:rgba(201,168,76,.14);color:#c9a84c;cursor:pointer;'; });
  const $ = (id) => box.querySelector('#' + id);

  function gpu(){
    try { const gl = session.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'hidden by the browser'; } catch (err) { return 'unknown'; }
  }
  function snapshot(){
    const info = session.renderer.info, el = session.renderer.domElement;
    let skinCount = 0; for (const row of session.pieceMeshes) for (const p of row) if (p && p.userData.skinned) skinCount++;
    return { skinCount, skinTris: skinTrianglesOnBoard(), budget: CONFIG.skinTriangleBudget, drawCalls: info.render.calls, triangles: info.render.triangles,
             geometries: info.memory.geometries, textures: info.memory.textures, dpr: window.devicePixelRatio || 1, canvas: `${el.width}x${el.height}`, gpu: gpu(),
             device: navigator.userAgent.replace(/\s+/g, ' ').slice(0, 96), stress: !!CONFIG.stressShadowStatues };
  }
  function paint(){
    const recent = ring.slice(-60), mean = recent.reduce((a, b) => a + b, 0) / (recent.length || 1), s = snapshot(), worst = Math.max(0, ...ring.slice(-120));
    $('perf-live').innerHTML = `<b>${(1000 / mean || 0).toFixed(0)} fps</b> · worst recent frame ${worst.toFixed(0)} ms<br>${s.skinCount} statues (${Math.round(s.skinTris / 1000)}k of ${Math.round(s.budget / 1000)}k budget)<br>${s.drawCalls} draw calls · ${Math.round(s.triangles / 1000)}k triangles drawn`;
  }
  function finish(){
    const sum = summarize(bench.times); bench = null;
    report = formatReport({ summary: sum, snap: snapshot() });
    $('perf-out').textContent = report; $('perf-out').hidden = false; $('perf-copy').hidden = false;
    $('perf-run').textContent = 'Run again'; $('perf-run').disabled = false;
  }
  $('perf-run').onclick = () => { bench = { t0: performance.now(), times: [], skip: 30 }; $('perf-run').textContent = 'Measuring… leave it for 10 s'; $('perf-run').disabled = true; $('perf-out').hidden = true; };
  $('perf-copy').onclick = async () => { try { await navigator.clipboard.writeText(report); $('perf-copy').textContent = 'Copied ✓'; } catch (e) { $('perf-copy').textContent = 'Select the text and copy it by hand'; } };
  $('perf-hide').onclick = () => { box.style.display = 'none'; };

  return { frame(now){
    const dt = last ? now - last : 0; last = now;
    if (dt > 0 && dt < 1000){ ring.push(dt); if (ring.length > 240) ring.shift(); if (bench){ if (bench.skip > 0) bench.skip--; else bench.times.push(dt); } }
    if (bench && now - bench.t0 >= 10500) finish();
    if (now - lastPaint > 500){ lastPaint = now; paint(); }
  } };
}
