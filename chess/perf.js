/* chess/perf.js — a developer readout of how the board performs on THIS device.
   Open chess.html?perf=1 . Nothing is shown or measured otherwise.
     - live frame rate, worst recent frame, and what is being drawn
     - "Run 10 s test": measures 10 seconds and gives a report you can copy and send
     - "Compare settings": tries each performance option in turn (about a minute) and shows which help most
   Combine with ?dev=1 (every spirit unlocked) and ?stress=shadow (statues on the Shadow's side too).
   Manual switches: ?aa=0 (no antialiasing), ?pr=1.5 (pixel ratio), ?statueEnv=0 (no statue reflections). */
import * as THREE from 'three';
import { session } from './session.js';
import { CONFIG } from './config.js';
import { skinTrianglesOnBoard } from './skins.js';
import { summarize, formatReport, formatComparison } from './perf-logic.js';

export function initPerf(){
  let enabled = false;
  try { enabled = new URLSearchParams(location.search).get('perf') === '1'; } catch (e) { /* no page: not enabled */ }
  if (!enabled) return { frame(){} };

  const ring = []; let bench = null, suite = null, last = 0, lastPaint = 0, report = '';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;bottom:52px;z-index:900;max-width:min(94vw,400px);max-height:60vh;overflow:auto;background:rgba(8,8,16,.92);border:1px solid rgba(201,168,76,.4);border-radius:10px;padding:8px 10px;font:11px/1.5 "DM Mono",monospace;color:#f0ecdf;';
  box.innerHTML = '<div id="perf-live"></div><div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button id="perf-run">Run 10 s test</button><button id="perf-cmp">Compare settings</button><button id="perf-copy" hidden>Copy results</button><button id="perf-hide">Hide</button></div><pre id="perf-out" style="white-space:pre-wrap;margin:6px 0 0;font:inherit;color:#e8c96a" hidden></pre>';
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
             geometries: info.memory.geometries, textures: info.memory.textures, dpr: session.renderer.getPixelRatio(), canvas: `${el.width}x${el.height}`, gpu: gpu(),
             device: navigator.userAgent.replace(/\s+/g, ' ').slice(0, 96), stress: !!CONFIG.stressShadowStatues };
  }
  function paint(){
    const recent = ring.slice(-60), mean = recent.reduce((a, b) => a + b, 0) / (recent.length || 1), s = snapshot(), worst = Math.max(0, ...ring.slice(-120));
    $('perf-live').innerHTML = `<b>${(1000 / mean || 0).toFixed(0)} fps</b> · worst recent frame ${worst.toFixed(0)} ms<br>${s.skinCount} statues (${Math.round(s.skinTris / 1000)}k of ${Math.round(s.budget / 1000)}k budget)<br>${s.drawCalls} draw calls · ${Math.round(s.triangles / 1000)}k triangles drawn`
      + (suite ? `<br><b>Comparing: ${suite.i + 1} of ${VARIANTS.length} — ${VARIANTS[suite.i].name}</b>` : '');
  }
  const show = (text) => { $('perf-out').textContent = text; $('perf-out').hidden = false; $('perf-copy').hidden = false; report = text; };
  const setBusy = (busy) => { $('perf-run').disabled = busy; $('perf-cmp').disabled = busy; };

  /* ── the options that "Compare settings" tries; each applies a change and returns how to put it back ── */
  const R = () => session.renderer;
  const statues = () => { const out = []; for (const row of session.pieceMeshes) for (const p of row) if (p && p.userData.skinned) out.push(p); return out; };
  const keyLight = () => { let k = null; session.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) k = o; }); return k; };
  const recompile = () => session.scene.traverse((o) => { if (o.isMesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) m.needsUpdate = true; });
  const setPixelRatio = (r) => { const was = R().getPixelRatio(); R().setPixelRatio(r); R().setSize(window.innerWidth, window.innerHeight); return () => { R().setPixelRatio(was); R().setSize(window.innerWidth, window.innerHeight); }; };
  const statueShadowsOff = () => { const ms = []; for (const p of statues()) p.traverse((o) => { if (o.isMesh && o.castShadow){ o.castShadow = false; ms.push(o); } }); return () => ms.forEach((o) => { o.castShadow = true; }); };
  const shadowsOff = () => { R().shadowMap.enabled = false; recompile(); return () => { R().shadowMap.enabled = true; recompile(); }; };
  const cheaperFilter = () => { const was = R().shadowMap.type; R().shadowMap.type = THREE.PCFShadowMap; recompile(); return () => { R().shadowMap.type = was; recompile(); }; };
  const shadowMapSize = (n) => { const k = keyLight(), was = k.shadow.mapSize.x; const set = (v) => { k.shadow.mapSize.set(v, v); if (k.shadow.map){ k.shadow.map.dispose(); k.shadow.map = null; } }; set(n); return () => set(was); };
  const noReflections = () => { const saved = new Map(); for (const p of statues()) p.traverse((o) => { if (o.isMesh && o.material && o.material.envMap && !saved.has(o.material)){ saved.set(o.material, o.material.envMap); } });
    saved.forEach((_, m) => { m.envMap = null; m.needsUpdate = true; }); return () => saved.forEach((env, m) => { m.envMap = env; m.needsUpdate = true; }); };
  const hideFigures = () => { const hidden = []; for (const p of statues()){ const skin = p.children.find((c) => c.userData && c.userData.isSkin); const inner = skin && skin.children[2]; if (inner){ inner.visible = false; hidden.push(inner); } } return () => hidden.forEach((i) => { i.visible = true; }); };
  const combine = (...fns) => () => { const undo = fns.map((f) => f()); return () => undo.reverse().forEach((u) => u()); };
  const VARIANTS = [
    { name: 'as it is now', apply: () => () => {} },
    { name: 'statues cast no shadows', apply: statueShadowsOff },
    { name: 'no shadows at all', apply: shadowsOff },
    { name: 'cheaper shadow edge filter', apply: cheaperFilter },
    { name: 'smaller shadow map (1024)', apply: () => shadowMapSize(1024) },
    { name: 'pixel ratio 1.5 (a bit softer)', apply: () => setPixelRatio(1.5) },
    { name: 'pixel ratio 1 (clearly softer)', apply: () => setPixelRatio(1) },
    { name: 'statues without reflections', apply: noReflections },
    { name: 'figures hidden (shows what they cost)', apply: hideFigures },
    { name: 'the cheap fixes together: no statue shadows + cheaper filter + 1024 map + no reflections', apply: combine(statueShadowsOff, cheaperFilter, () => shadowMapSize(1024), noReflections) },
  ];

  function finishBench(){
    const sum = summarize(bench.times); bench = null;
    show(formatReport({ summary: sum, snap: snapshot() })); $('perf-run').textContent = 'Run again'; setBusy(false);
  }
  function startVariant(){
    const v = VARIANTS[suite.i];
    suite.undo = v.apply(); suite.phase = 'settle'; suite.skip = 45; suite.times = []; suite.t0 = 0;
  }
  function finishSuite(){
    const text = formatComparison(suite.results) + '\n\n' + formatReport({ summary: suite.results[0] && suite.results[0].summary, snap: snapshot() });
    suite = null; show(text); $('perf-cmp').textContent = 'Compare again'; setBusy(false);
  }
  $('perf-run').onclick = () => { bench = { t0: performance.now(), times: [], skip: 30 }; $('perf-run').textContent = 'Measuring… leave it for 10 s'; setBusy(true); $('perf-out').hidden = true; };
  $('perf-cmp').onclick = () => { suite = { i: 0, results: [], phase: 'settle', skip: 45, times: [], undo: null, t0: 0 }; $('perf-cmp').textContent = 'Comparing… leave the phone alone (about a minute)'; setBusy(true); $('perf-out').hidden = true; startVariant(); };
  $('perf-copy').onclick = async () => { try { await navigator.clipboard.writeText(report); $('perf-copy').textContent = 'Copied ✓'; } catch (e) { $('perf-copy').textContent = 'Select the text and copy it by hand'; } };
  $('perf-hide').onclick = () => { box.style.display = 'none'; };

  return { frame(now){
    const dt = last ? now - last : 0; last = now;
    if (dt > 0 && dt < 1000){
      ring.push(dt); if (ring.length > 240) ring.shift();
      if (bench){ if (bench.skip > 0) bench.skip--; else bench.times.push(dt); }
      if (suite){
        if (suite.phase === 'settle'){ if (--suite.skip <= 0){ suite.phase = 'measure'; suite.t0 = now; } }
        else suite.times.push(dt);
      }
    }
    if (bench && now - bench.t0 >= 10500) finishBench();
    if (suite && suite.phase === 'measure' && now - suite.t0 >= 4000){
      suite.results.push({ name: VARIANTS[suite.i].name, summary: summarize(suite.times) });
      suite.undo();                                                  // put everything back before the next option
      if (++suite.i >= VARIANTS.length) finishSuite(); else startVariant();
    }
    if (now - lastPaint > 500){ lastPaint = now; paint(); }
  } };
}
