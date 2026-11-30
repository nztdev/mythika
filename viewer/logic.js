/* viewer/logic.js — the viewer's decisions, kept free of 3D and DOM code so they can be tested. */

// The files a character can be viewed from, best first. Missing ones are left out.
export function buildSources(card){
  const out = [];
  if (card && card.showcase) out.push({ tier: 'showcase', url: card.showcase, label: 'Full quality' });
  if (card && card.model)    out.push({ tier: 'game',     url: card.model,    label: 'Lighter version' });
  return out;
}

export function formatMB(bytes){
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / 1048576;
  return (mb < 10 ? mb.toFixed(1) : String(Math.round(mb))) + ' MB';
}

// How far back the camera must be for a figure of this height to fill `fill` of the view
export function fitDistance(height, fovDeg, fill = 0.78){
  return (height / 2) / (Math.tan(fovDeg * Math.PI / 360) * fill);
}

// After a warm-up, is the device struggling? (median frame slower than ~22 fps)
export function shouldDowngrade(frameMs, { warmup = 45, sample = 90, limitMs = 45 } = {}){
  if (frameMs.length < warmup + sample) return false;
  const s = frameMs.slice(warmup, warmup + sample).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] > limitMs;
}

export function parseQuery(search){
  const p = new URLSearchParams(search);
  return { id: p.get('id'), embed: p.get('embed') === '1' };
}

// May this player view this character in 3D?
export function viewability(card, unlockedIds){
  if (!card) return { ok: false, reason: 'unknown' };
  if (!unlockedIds.includes(card.id)) return { ok: false, reason: 'locked' };
  if (!buildSources(card).length) return { ok: false, reason: 'no-model' };
  return { ok: true };
}
