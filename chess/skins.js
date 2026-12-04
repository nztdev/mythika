/* ════════════════════════════════════════════════════════════════
   chess/skins.js — optional 3D character models for pieces
   ════════════════════════════════════════════════════════════════
   A character whose roster entry has a `model` (a .glb file) gets a 3D
   figure standing on a team-coloured pedestal. Everything else — no model,
   a model that fails to load, 3D switched off — keeps the portrait
   medallion, so a missing or broken model can never break the board.

   Flow: a piece is always built first with its medallion (instantly), then
   upgraded when the model arrives. Models are loaded once and shared.
   ════════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { GLTFLoader } from '../lib/loaders/GLTFLoader.js';
import { RoomEnvironment } from '../lib/environments/RoomEnvironment.js';
import { CONFIG, TEAM_STYLES, SIDE_STYLE, STATUE_STYLES } from './config.js';
import { session } from './session.js';

// Height of the standing figure per role, measured up from the pedestal.
// Taller roles read as more important, like the plain pieces.
export const SKIN_HEIGHT = { pawn: 0.80, rook: 0.95, knight: 1.00, bishop: 1.15, queen: 1.40, king: 1.55 };
export const MAX_WIDTH = 0.86;         // a square is 1.0 wide: keep a gap between neighbours
export const PEDESTAL_HEIGHT = 0.07;  // a figure in its own colours stands on this low pedestal
export const PLINTH_HEIGHT = 0.16;    // a statue stands on a taller plinth, which carries the portrait medallion
const PEDESTAL_RADIUS = 0.36;

/* ── Loading (once per file; failures are remembered and never thrown) ── */
async function defaultLoader(url){
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
}
let loaderImpl = defaultLoader;
const cache = new Map();

// Tests (or a future custom loader) can replace how files are fetched.
export function setSkinLoader(fn){ loaderImpl = fn || defaultLoader; cache.clear(); }

export function loadModel(url){
  if (!cache.has(url)){
    cache.set(url, Promise.resolve().then(() => loaderImpl(url)).then(
      (obj) => obj || null,
      (err) => {
        console.warn(`3D model "${url}" could not be loaded; keeping the portrait medallion.`, err && err.message ? err.message : err);
        return null;
      }
    ));
  }
  return cache.get(url);
}

/* ── Reflections ──
   Models exported with metal maps (like most AI-generated ones) render
   near-black unless there is something to reflect. A small built-in "room"
   provides that. It is applied to the models' materials only, so the plain
   pieces keep exactly the look they already have. */
let envTexture = null, envTried = false;
export function setEnvironment(tex){ envTexture = tex; envTried = true; }
function environment(){
  if (!envTried){
    envTried = true;
    try {
      const pmrem = new THREE.PMREMGenerator(session.renderer);
      envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch (err) {
      console.warn('Could not build the reflection environment:', err);
      envTexture = null;
    }
  }
  return envTexture;
}

/* ── Fitting a model onto the board ── */
// Does the model carry its own painted look (any texture)? A model without one is a statue.
function hasTextures(obj){
  let found = false;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]))
      if (m && (m.map || m.normalMap || m.metalnessMap || m.roughnessMap || m.emissiveMap || m.aoMap)) found = true;
  });
  return found;
}

// One shared material per team: the statue is drawn in the team's colour, like a chess piece.
const statueMats = new Map();
// ?statueEnv=0.1 in the address overrides the reflection strength, so it can be tuned on a real phone
function envOverride(){
  try { const v = new URLSearchParams(location.search).get('statueEnv'); return v === null ? null : Math.max(0, +v); } catch (e) { return null; }
}
function brightOverride(){
  try { const v = new URLSearchParams(location.search).get('statueBright'); return v === null ? 1 : Math.max(0, +v); } catch (e) { return 1; }
}
function statueMaterial(isPlayerSide, env){
  const team = isPlayerSide ? SIDE_STYLE.player : SIDE_STYLE.opponent, override = envOverride(), bright = brightOverride();
  const key = team + (env ? ':env' : ':plain') + ':' + (override === null ? '' : override) + ':' + bright;
  if (!statueMats.has(key)){
    const st = STATUE_STYLES[team];
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(st.color).multiplyScalar(bright), roughness: st.roughness, metalness: env ? st.metalness : Math.min(st.metalness, 0.1), side: THREE.DoubleSide });
    if (env){ m.envMap = env; m.envMapIntensity = override === null ? st.envMapIntensity : override; }
    statueMats.set(key, m);
  }
  return statueMats.get(key);
}

// `style`: 'auto' (a model without textures is a statue), 'team' (force a statue), 'own' (keep the model's own look)
export function prepareSkin(source, role, isPlayerSide, style = 'auto'){
  const model = source.clone(true);                    // shares geometry with the cached original
  const statue = style === 'team' || (style === 'auto' && !hasTextures(model));
  const baseH = statue ? PLINTH_HEIGHT : PEDESTAL_HEIGHT;
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());

  let k = SKIN_HEIGHT[role] / size.y;
  const widest = Math.max(size.x, size.z);
  if (widest * k > MAX_WIDTH) k = MAX_WIDTH / widest;  // wide capes/weapons must not spill into other squares

  // inner: scaled so the feet sit on the base and the figure is centred on the square
  const inner = new THREE.Group();
  inner.add(model);
  inner.scale.setScalar(k);
  inner.position.set(
    -(box.min.x + box.max.x) / 2 * k,
    baseH - box.min.y * k,
    -(box.min.z + box.max.z) / 2 * k
  );

  const env = environment();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (statue){
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();   // a statue file without normals would render black
      o.material = statueMaterial(isPlayerSide, env);
      return;
    }
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])){
      if (!m || !m.isMeshStandardMaterial) continue;
      if (env){ m.envMap = env; m.envMapIntensity = 1.0; }
      else if (m.metalness > 0.3) m.metalness = 0.3;   // nothing to reflect: tone metal down rather than render black
      m.needsUpdate = true;
    }
  });

  // The base carries the team identity (and, for a statue, the portrait medallion)
  const team = TEAM_STYLES[isPlayerSide ? SIDE_STYLE.player : SIDE_STYLE.opponent];
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(PEDESTAL_RADIUS, PEDESTAL_RADIUS + 0.03, baseH, 40),
    new THREE.MeshStandardMaterial({ color: team.body, roughness: team.roughness, metalness: team.metalness })
  );
  base.position.y = baseH / 2;
  base.castShadow = true; base.receiveShadow = true;
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(PEDESTAL_RADIUS + 0.005, 0.014, 8, 40),
    new THREE.MeshStandardMaterial({ color: team.trim, roughness: 0.3, metalness: 0.8 })
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = baseH;

  const skin = new THREE.Group();
  skin.add(base, trim, inner);
  skin.userData.isSkin = true;
  skin.userData.statue = statue;
  skin.userData.baseHeight = baseH;
  skin.userData.scale = k;
  return skin;
}

function disposeTree(obj){
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats){
      if (m.map) m.map.dispose();
      if (m.emissiveMap && m.emissiveMap !== m.map) m.emissiveMap.dispose();
      m.dispose();
    }
  });
}

// Put the piece's portrait medallion on the front of a statue's plinth, so the character stays recognisable
function mountMedallion(medal, skin){
  const box = new THREE.Box3().setFromObject(medal);             // measured detached, so it is in the piece's own space
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const s = Math.min(1, (PLINTH_HEIGHT * 0.78) / size.y);
  medal.scale.setScalar(s);
  medal.position.set(-c.x * s, PLINTH_HEIGHT / 2 - c.y * s, (PEDESTAL_RADIUS + 0.03 + 0.012) - box.max.z * s);
  skin.add(medal);
}

// Replace the plain piece's visuals with the figure. The group itself (and
// its row/col bookkeeping) is untouched, so nothing else in the game notices.
export function swapToSkin(group, skin){
  const keepMedallion = !!skin.userData.statue;
  let medal = null;
  for (const child of [...group.children]){
    group.remove(child);
    if (keepMedallion && child.userData && child.userData.isMedallion){ medal = child; continue; }
    disposeTree(child);
  }
  if (medal) mountMedallion(medal, skin);
  group.add(skin);
  group.userData.skinned = true;
}

export const skinsEnabled = () => CONFIG.skins3d !== false;

// STRESS TEST ONLY (chess.html?stress=shadow): the Shadow's pieces borrow statues of the characters that have
// models, so we can measure how a board full of figures performs. It is not the final look of the Shadow's side.
let stressCounter = 0;
export function stressCard(){
  const pool = ROSTER.filter((c) => c.model);
  return pool.length ? pool[stressCounter++ % pool.length] : null;
}

// A phone can draw a few heavy figures easily but not a board full of them. Rather than
// guess at the device, cap the total: once the budget is used, further figures simply keep
// their portrait medallion. (First come, first served.)
function triangleCount(obj){
  let n = 0;
  obj.traverse((o) => { if (o.isMesh){ const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return n;
}
const triCache = new WeakMap();
const modelTriangles = (source) => { if (!triCache.has(source)) triCache.set(source, triangleCount(source)); return triCache.get(source); };
export function skinTrianglesOnBoard(){
  let n = 0;
  for (const row of session.pieceMeshes) for (const p of row) if (p && p.userData.skinTriangles) n += p.userData.skinTriangles;
  return n;
}

// Called when a player's piece is built. Safe to call for any piece: it does
// nothing unless the character has a model and 3D is on.
export function requestSkin(group, role, card){
  if (!card || !card.model || !skinsEnabled()) return;
  loadModel(card.model).then((source) => {
    if (!source) return;
    // The piece may have been removed (restart, capture) or replaced (promotion) while the file loaded
    if (!group.parent || group.userData.role !== role) return;
    const tris = modelTriangles(source);
    if (skinTrianglesOnBoard() + tris > (CONFIG.skinTriangleBudget ?? Infinity)) return;   // over budget: keep the medallion
    swapToSkin(group, prepareSkin(source, role, group.userData.isPlayerSide, (card && card.skinStyle) || 'auto'));
    group.userData.skinTriangles = tris;
  });
}
