/* viewer/viewer.js — rotatable 3D view of one character, for the Dex.
   Opened as viewer.html?id=<character id>[&embed=1]. Nothing is downloaded until
   the player taps "View in 3D", and if the full-quality file fails (or the device
   struggles) it falls back to the lighter game model, then to the portrait. */
import * as THREE from 'three';
import { GLTFLoader } from '../lib/loaders/GLTFLoader.js';
import { OrbitControls } from '../lib/OrbitControls.js';
import { RoomEnvironment } from '../lib/environments/RoomEnvironment.js';
import { MeshoptDecoder } from '../lib/libs/meshopt_decoder.module.js';
import { buildSources, formatMB, fitDistance, shouldDowngrade, parseQuery, viewability } from './logic.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { el.hidden = !on; };
const RARITY = { 1: '#9ba8b5', 2: '#4cc9f0', 3: '#c9a84c', 4: '#c77dff', 5: '#ff6b6b' };
const TARGET_H = 1.8;                                   // the figure is scaled to this height

window.__viewerReady = true;                            // tells the page's watchdog the module started
const { id, embed } = parseQuery(location.search);
document.body.classList.toggle('embed', embed);

/* ── leaving ── */
function close(){
  if (embed && window.parent !== window) window.parent.postMessage({ type: 'mythika-viewer-close' }, location.origin);
  else location.href = 'index.html';
}
$('btn-back').onclick = close;

function message(title, text, retry){
  show($('intro'), false); show($('loading'), false); show($('hud'), false);
  $('msg-title').textContent = title; $('msg-text').textContent = text;
  show($('msg-retry'), !!retry); show($('msg'), true);
}
function toast(text){
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 4200);
}

/* ── the scene (built only once the player asks for 3D) ── */
let renderer, scene, camera, controls, holder = null, frames = [], last = 0, rarityColor = RARITY[3];
let sources = [], currentTier = null, downgraded = false, resumeTimer = null;

function makeStage(color){
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), grad = x.createRadialGradient(128, 128, 8, 128, 128, 126);
  grad.addColorStop(0, color + '66'); grad.addColorStop(0.55, color + '1f'); grad.addColorStop(1, color + '00');
  x.fillStyle = grad; x.fillRect(0, 0, 256, 256);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 64), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.003;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.8, 96), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004;
  g.add(disc, ring);
  return g;
}

function ensureScene(){
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  $('stage').appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose();
  const key = new THREE.DirectionalLight(0xfff1d6, 1.5); key.position.set(2.5, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color(rarityColor), 1.4); rim.position.set(-3, 2.2, -3); scene.add(rim);
  scene.add(makeStage(rarityColor));

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.minPolarAngle = 0.25; controls.maxPolarAngle = Math.PI * 0.53;
  controls.autoRotate = true; controls.autoRotateSpeed = 1.3;
  controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(resumeTimer); $('btn-rotate').classList.remove('on'); });
  controls.addEventListener('end', () => { clearTimeout(resumeTimer); resumeTimer = setTimeout(() => { if ($('btn-rotate').dataset.wanted !== '0'){ controls.autoRotate = true; $('btn-rotate').classList.add('on'); } }, 4000); });

  const resize = () => {
    const w = $('stage').clientWidth || window.innerWidth, h = $('stage').clientHeight || window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  resize(); new ResizeObserver(resize).observe($('stage')); window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => renderer.setAnimationLoop(document.hidden ? null : tick));
  window.addEventListener('pagehide', () => { renderer.setAnimationLoop(null); if (holder) disposeTree(holder); renderer.dispose(); });
}

// A statue (a model without textures, e.g. the lighter fallback) has no colour of its own: show it in ivory
function colourIfUntextured(root){
  let textured = false;
  root.traverse((o) => { if (o.isMesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m && (m.map || m.normalMap || m.metalnessMap)) textured = true; });
  if (textured) return;
  const mat = new THREE.MeshStandardMaterial({ color: 0xe4dcc8, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
  root.traverse((o) => { if (o.isMesh){ if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = mat; } });
}

function disposeTree(obj){
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])){
      for (const k of ['map', 'normalMap', 'metalnessMap', 'roughnessMap', 'emissiveMap', 'aoMap']) if (m[k]) m[k].dispose();
      m.dispose();
    }
  });
}

// Fit the loaded model to the stage: feet on the floor, centred, scaled to TARGET_H
function mount(root){
  if (holder){ scene.remove(holder); disposeTree(holder); }
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  holder = new THREE.Group(); holder.add(root);
  root.position.set(-mid.x, -box.min.y, -mid.z);
  holder.scale.setScalar(TARGET_H / size.y);
  scene.add(holder);
  const dist = fitDistance(TARGET_H, camera.fov);
  controls.minDistance = dist * 0.4; controls.maxDistance = dist * 1.7;
  resetView();
  frames = []; last = 0;
}
function resetView(){
  const dist = fitDistance(TARGET_H, camera.fov);
  camera.position.set(dist * 0.35, TARGET_H * 0.62, dist * 0.94);
  controls.target.set(0, TARGET_H * 0.5, 0); controls.update();
}

function tick(t){
  const dt = last ? t - last : 16; last = t;
  if (frames.length < 200) frames.push(dt);
  controls.update(); renderer.render(scene, camera);
  if (currentTier === 'showcase' && !downgraded && sources.some(s => s.tier === 'game') && shouldDowngrade(frames)){
    downgraded = true; switchToLighter();
  }
}

/* ── loading ── */
function loadSource(source, onProgress){
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);               // the full-quality files use compressed geometry
  return loader.loadAsync(source.url, onProgress).then((g) => g.scene);
}
function setProgress(frac, total){
  const bar = $('bar'); bar.parentElement.classList.toggle('indeterminate', frac === null);
  if (frac !== null){ bar.style.width = Math.round(frac * 100) + '%'; $('loading-text').textContent = `${Math.round(frac * 100)}%${total ? ' of ' + formatMB(total) : ''}`; }
  else $('loading-text').textContent = 'Loading…';
}

async function start(source){
  show($('intro'), false); show($('msg'), false); show($('loading'), true); setProgress(0);
  try {
    ensureScene();
    const root = await loadSource(source, (e) => setProgress(e.lengthComputable ? e.loaded / e.total : null, e.total));
    colourIfUntextured(root); mount(root); currentTier = source.tier;
    $('quality').textContent = source.label;
    show($('loading'), false); show($('hud'), true);
    renderer.setAnimationLoop(tick);
  } catch (err) {
    console.warn('3D viewer: could not load', source.url, err);
    const fallback = sources.find((s) => s.tier === 'game');
    if (source.tier === 'showcase' && fallback){ toast('The full-quality file did not load — using the lighter version.'); return start(fallback); }
    message('The model would not load', 'Check your connection and try again.', true);
    $('msg-retry').onclick = () => start(source);
  }
}

async function switchToLighter(){
  const lite = sources.find((s) => s.tier === 'game');
  try {
    const root = await loadSource(lite);
    colourIfUntextured(root); mount(root); currentTier = 'game'; $('quality').textContent = lite.label;
    toast('Switched to the lighter version for smoother viewing.');
  } catch (e) { /* keep what is already showing */ }
}

/* ── the start screen ── */
async function sizeOf(url){
  try { const r = await fetch(url, { method: 'HEAD' }); return +r.headers.get('content-length') || 0; } catch { return 0; }
}
function showIntro(card){
  $('intro-art').innerHTML = Art.html(card, '100%', '100%');
  const box = $('intro-btns'); box.innerHTML = '';
  sources.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = i === 0 ? 'btn-primary' : 'btn-secondary';
    const label = i === 0 ? 'View in 3D' : s.label;
    b.textContent = label;
    b.onclick = () => start(s);
    box.appendChild(b);
    sizeOf(s.url).then((n) => { const mb = formatMB(n); if (mb) b.textContent = `${label} · ${mb}`; });
  });
  show($('intro'), true);
}

/* ── boot ── */
(function boot(){
  const card = ROSTER.find((c) => c.id === id);
  const v = viewability(card, State.unlocked);
  if (!v.ok){
    const text = { unknown: 'That spirit could not be found.', locked: "This spirit hasn't joined your Chronicle yet. Summon them first.", 'no-model': 'No 3D model exists for this spirit yet.' }[v.reason];
    return message(v.reason === 'locked' ? 'Not yet chronicled' : 'Nothing to show', text, false);
  }
  rarityColor = RARITY[card.rarity] || RARITY[3];
  document.documentElement.style.setProperty('--glow', rarityColor);
  $('v-name').textContent = card.name; $('v-title').textContent = card.title || '';
  $('v-stars').innerHTML = starsHTML(card.rarity);
  $('i-name').textContent = card.name; $('i-title').textContent = card.title || '';
  $('credit').textContent = card.modelCredit ? '3D model: ' + card.modelCredit : '';
  sources = buildSources(card);
  $('btn-rotate').onclick = () => {
    const on = !controls.autoRotate; controls.autoRotate = on;
    $('btn-rotate').dataset.wanted = on ? '1' : '0'; $('btn-rotate').classList.toggle('on', on);
  };
  $('btn-reset').onclick = () => resetView();
  showIntro(card);
})();
