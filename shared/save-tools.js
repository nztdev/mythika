/* ════════════════════════════════════════════════════════════════
   shared/save-tools.js — "Save · Restore · Dev" for the main app
   ════════════════════════════════════════════════════════════════
   WHY: progress lives in the browser's own storage on the phone. Deleting the home-screen app
   deletes it, and nothing can bring it back. A BACKUP is the only protection, so this adds:
     • Export  — a "backup code" (text you can paste into Notes or a message to yourself) or a file
     • Import  — paste a code or choose a file; it is CHECKED first, shown to you, and the previous
                 progress is kept so the last import can be undone
     • Dev mode — temporarily treat every spirit as owned (for viewing); the real collection is never touched

   index.html needs ONE line, after the other shared scripts:
       <script src="shared/save-tools.js"></script>
   Everything (styles, the button, the sheet) is added by this file.
   ════════════════════════════════════════════════════════════════ */

// ── The logic: plain functions with no page code, so they can be tested ──
const SaveLogic = (function(){
  const PREFIX = 'mk_', CODE_TAG = 'MYTHIKA1:', MAX_VALUE = 200000;
  // Never exported: the dev switch, the undo copy, and the "last backed up" stamp
  const EXCLUDE = new Set(['mk_dev_unlock_all', 'mk__undo', 'mk_lastExport']);

  // Every mk_ key in storage, as { key: text }. New games' keys are included automatically.
  function collect(storage){
    const data = {};
    for (let i = 0; i < storage.length; i++){
      const k = storage.key(i);
      if (k && k.startsWith(PREFIX) && !EXCLUDE.has(k)) data[k] = storage.getItem(k);
    }
    return data;
  }
  const build = (storage, now = Date.now()) => ({ app: 'mythika', format: 1, exportedAt: new Date(now).toISOString(), data: collect(storage) });
  const toJSON = (backup) => JSON.stringify(backup, null, 1);

  // A "code" is the backup as plain letters and digits, so it survives being pasted into Notes or a chat,
  // which would otherwise turn the quotes in JSON into curly quotes and break it.
  function toCode(backup){
    const bytes = new TextEncoder().encode(JSON.stringify(backup));
    let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return CODE_TAG + btoa(bin);
  }
  function fromCode(text){
    const body = text.replace(/\s+/g, '').slice(CODE_TAG.length).replace(/-/g, '+').replace(/_/g, '/');
    return new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)));
  }

  // Turns pasted text (a code or JSON) into a checked backup, or explains what is wrong.
  // knownIds: the spirits that exist, so a backup cannot add something unknown.
  function parse(text, knownIds){
    if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'Nothing to restore yet. Paste a backup code, or choose a backup file.' };
    let obj;
    try {
      let raw = text.trim();
      if (raw.replace(/\s+/g, '').startsWith(CODE_TAG)) raw = fromCode(raw);
      else raw = raw.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");      // curly quotes from a notes app
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: "That doesn't look like a Mythika backup. Paste the whole code, starting with MYTHIKA1:" };
    }
    if (!obj || obj.app !== 'mythika' || typeof obj.data !== 'object' || obj.data === null) return { ok: false, error: 'This is not a Mythika backup.' };

    const data = {}, dropped = [];
    for (const [k, v] of Object.entries(obj.data)){
      if (/^mk_[A-Za-z0-9_]+$/.test(k) && !EXCLUDE.has(k) && typeof v === 'string' && v.length <= MAX_VALUE) data[k] = v; else dropped.push(k);
    }
    // The fields the game relies on are checked, so a damaged backup cannot corrupt a save
    const number = (k) => {
      if (!(k in data)) return null;
      let n; try { n = JSON.parse(data[k]); } catch (e) { n = NaN; }
      if (Number.isFinite(n) && n >= 0) return Math.floor(n);
      delete data[k]; dropped.push(k); return null;
    };
    const gems = number('mk_gems'), wins = number('mk_wins'); number('mk_lastFree');
    let spirits = 0;
    if ('mk_unlocked' in data){
      try {
        const arr = JSON.parse(data.mk_unlocked);
        if (!Array.isArray(arr)) throw new Error('not a list');
        const clean = [...new Set(arr.filter((x) => typeof x === 'string' && (!knownIds || knownIds.includes(x))))];
        data.mk_unlocked = JSON.stringify(clean); spirits = clean.length;
        if (clean.length !== arr.length) dropped.push('mk_unlocked (some unknown spirits ignored)');
      } catch (e) { delete data.mk_unlocked; dropped.push('mk_unlocked'); }
    }
    if (!Object.keys(data).length) return { ok: false, error: 'This backup is empty.' };
    return { ok: true, backup: { app: 'mythika', format: 1, exportedAt: obj.exportedAt || null, data },
             summary: { spirits, gems, wins, exportedAt: obj.exportedAt || null, keys: Object.keys(data).length, dropped } };
  }

  // Replace current progress with a backup. The old progress is kept so the import can be undone.
  function apply(storage, backup){
    const before = collect(storage);
    storage.setItem('mk__undo', JSON.stringify({ savedAt: Date.now(), data: before }));
    for (const k of Object.keys(before)) storage.removeItem(k);
    for (const [k, v] of Object.entries(backup.data)) storage.setItem(k, v);
    return Object.keys(backup.data).length;
  }
  const hasUndo = (storage) => !!storage.getItem('mk__undo');
  function undo(storage){
    const raw = storage.getItem('mk__undo'); if (!raw) return false;
    let saved; try { saved = JSON.parse(raw); } catch (e) { return false; }
    for (const k of Object.keys(collect(storage))) storage.removeItem(k);
    for (const [k, v] of Object.entries(saved.data || {})) storage.setItem(k, v);
    storage.removeItem('mk__undo');
    return true;
  }
  return { collect, build, toJSON, toCode, parse, apply, undo, hasUndo, CODE_TAG };
})();

// ── The screen ──
(function(){
  'use strict';
  if (typeof document === 'undefined') return;                      // loaded by the tests without a page

  const $ = (id) => document.getElementById(id);
  const CSS = `
  .mk-tools-link{margin-top:.35rem;position:relative;}
  .mk-tools-link.alert::after{content:'';position:absolute;top:4px;right:calc(50% - 74px);width:7px;height:7px;border-radius:50%;background:#ef4444;}
  .mk-dev-pill{position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:160;background:rgba(239,68,68,.92);color:#fff;font:700 .56rem 'DM Mono',monospace;letter-spacing:.08em;text-transform:uppercase;padding:3px 11px;border-radius:20px;cursor:pointer;}
  .mk-overlay{display:none;position:fixed;inset:0;z-index:650;background:rgba(0,0,0,.88);backdrop-filter:blur(10px);align-items:flex-end;justify-content:center;}
  .mk-overlay.show{display:flex;}
  .mk-sheet{background:linear-gradient(to bottom,rgba(18,14,32,.99),rgba(8,8,16,.99));border:1px solid rgba(201,168,76,.22);border-radius:20px 20px 0 0;width:100%;max-width:460px;max-height:92vh;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:1.1rem 1.2rem 1.6rem;color:#f0ecdf;font-family:'Cinzel',serif;}
  .mk-sheet h3{font-family:'Cinzel Decorative',serif;font-size:1rem;letter-spacing:.09em;color:#c9a84c;text-align:center;margin-bottom:.8rem;}
  .mk-sheet h4{font-size:.58rem;letter-spacing:.14em;text-transform:uppercase;color:rgba(240,236,223,.35);margin:1rem 0 .4rem;}
  .mk-stat{font:.68rem 'DM Mono',monospace;color:rgba(240,236,223,.6);line-height:1.7;}
  .mk-row{display:flex;gap:.5rem;flex-wrap:wrap;}
  .mk-btn{flex:1;min-width:120px;padding:10px 12px;border-radius:8px;border:1px solid rgba(201,168,76,.35);background:rgba(201,168,76,.1);color:#c9a84c;font:600 .72rem 'Cinzel',serif;letter-spacing:.06em;cursor:pointer;}
  .mk-btn.primary{background:linear-gradient(135deg,#b8932e,#e8c96a);color:#080810;border:none;}
  .mk-btn.danger{border-color:rgba(239,68,68,.45);background:rgba(239,68,68,.12);color:#fca5a5;}
  .mk-sheet textarea{width:100%;min-height:74px;margin-top:.5rem;background:#06060f;border:1px solid rgba(255,255,255,.14);border-radius:8px;color:#f0ecdf;font:.62rem 'DM Mono',monospace;padding:8px;resize:vertical;}
  .mk-msg{margin-top:.7rem;font-size:.7rem;line-height:1.6;color:rgba(240,236,223,.7);min-height:1em;}
  .mk-msg.ok{color:#86efac;} .mk-msg.err{color:#fca5a5;}
  .mk-note{font-size:.62rem;line-height:1.6;color:rgba(240,236,223,.4);margin-top:.4rem;}
  `;
  const when = (ms) => (ms ? new Date(ms).toLocaleString() : 'never');
  const lastExport = () => { try { return +localStorage.getItem('mk_lastExport') || 0; } catch (e) { return 0; } };
  const realOwned = () => (State._unlocked || []).length;
  const known = () => ROSTER.map((c) => c.id);
  let pending = null;                                                // a checked backup awaiting the player's confirmation

  function say(text, kind){ const m = $('mk-msg'); m.textContent = text; m.className = 'mk-msg ' + (kind || ''); }
  function refresh(){
    $('mk-stats').innerHTML = `Spirits you really own: <b>${realOwned()}</b> of ${ROSTER.length}<br>Gems: <b>${State.gems}</b> · Wins: <b>${State.wins}</b><br>Last backup: <b>${when(lastExport())}</b>`;
    $('mk-dev').textContent = State.dev ? 'Dev mode is ON — turn off' : 'Turn dev mode ON';
    $('mk-dev').className = 'mk-btn' + (State.dev ? ' danger' : '');
    $('mk-undo').hidden = !SaveLogic.hasUndo(localStorage);
    $('mk-restore').textContent = pending ? 'Tap again to REPLACE my progress' : 'Check this backup';
    $('mk-restore').className = 'mk-btn' + (pending ? ' danger' : ' primary');
    const link = document.querySelector('.mk-tools-link');
    if (link) link.classList.toggle('alert', realOwned() > 0 && !lastExport());
  }
  const stamp = () => { try { localStorage.setItem('mk_lastExport', String(Date.now())); } catch (e) {} refresh(); };
  const code = () => SaveLogic.toCode(SaveLogic.build(localStorage));

  async function copyText(text){
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try { const t = $('mk-code'); t.hidden = false; t.value = text; t.select(); return !!document.execCommand('copy'); } catch (e) { return false; }
  }
  async function exportFile(){
    const json = SaveLogic.toJSON(SaveLogic.build(localStorage));
    try {
      const file = new File([json], 'mythika-backup.json', { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })){ await navigator.share({ files: [file], title: 'Mythika backup' }); stamp(); say('Backup shared. Keep that file somewhere safe.', 'ok'); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = 'mythika-backup.json';
      document.body.appendChild(a); a.click(); a.remove(); stamp();
      say('If nothing was saved, use "Copy backup code" instead: it works everywhere.', '');
    } catch (e) { say('This browser cannot save files. Use "Copy backup code" instead.', 'err'); }
  }

  function open(){ pending = null; $('mk-code').hidden = true; say('', ''); refresh(); $('mk-overlay').classList.add('show'); }
  function close(){ $('mk-overlay').classList.remove('show'); }

  function restore(){
    if (!pending){
      const r = SaveLogic.parse($('mk-input').value, known());
      if (!r.ok){ say(r.error, 'err'); return; }
      pending = r.backup;
      const s = r.summary;
      say(`Backup found${s.exportedAt ? ' from ' + when(Date.parse(s.exportedAt)) : ''}: ${s.spirits} spirits, ${s.gems ?? '?'} gems, ${s.wins ?? '?'} wins.` +
          (s.dropped.length ? ` (Ignored: ${s.dropped.join(', ')}.)` : '') + ' Tap the red button to replace your current progress. You can undo it afterwards.', 'ok');
      refresh(); return;
    }
    SaveLogic.apply(localStorage, pending); pending = null;
    say('Restored! Reloading…', 'ok'); setTimeout(() => location.reload(), 500);
  }

  function build(){
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const overlay = document.createElement('div'); overlay.id = 'mk-overlay'; overlay.className = 'mk-overlay';
    overlay.innerHTML = `
      <div class="mk-sheet">
        <h3>Save · Restore · Dev</h3>
        <div class="mk-stat" id="mk-stats"></div>
        <div class="mk-note">Your progress lives only on this device. Deleting the app, or clearing browser data, erases it for good. Back it up now and then.</div>

        <h4>Back up</h4>
        <div class="mk-row"><button class="mk-btn primary" id="mk-copy">Copy backup code</button><button class="mk-btn" id="mk-save">Save file</button></div>
        <button class="mk-btn" id="mk-show" style="margin-top:.5rem;width:100%">Show the code</button>
        <textarea id="mk-code" readonly hidden></textarea>

        <h4>Restore</h4>
        <textarea id="mk-input" placeholder="Paste your backup code here (it starts with MYTHIKA1:), or choose a file below"></textarea>
        <div class="mk-row" style="margin-top:.5rem"><input type="file" id="mk-file" accept=".json,.txt,application/json,text/plain" style="flex:1;min-width:140px;font-size:.62rem;color:rgba(240,236,223,.6)"><button class="mk-btn primary" id="mk-restore">Check this backup</button></div>
        <button class="mk-btn" id="mk-undo" style="margin-top:.5rem;width:100%" hidden>Undo the last restore</button>

        <h4>Developer</h4>
        <button class="mk-btn" id="mk-dev" style="width:100%"></button>
        <div class="mk-note">Dev mode makes every spirit count as owned, so you can see them all on the chessboard. It never changes your real collection: turn it off and you are back to exactly what you really own. Also: open any page with ?dev=1 or ?dev=0.</div>

        <div class="mk-msg" id="mk-msg"></div>
        <button class="mk-btn" id="mk-close" style="margin-top:.9rem;width:100%">Close</button>
      </div>`;
    document.body.appendChild(overlay);

    $('mk-copy').onclick = async () => { const ok = await copyText(code()); if (ok){ stamp(); say('Backup code copied. Paste it into Notes or a message to yourself.', 'ok'); } else say('Could not copy automatically. Tap "Show the code" and copy it by hand.', 'err'); };
    $('mk-save').onclick = exportFile;
    $('mk-show').onclick = () => { const t = $('mk-code'); t.hidden = false; t.value = code(); try { t.focus(); t.select(); } catch (e) {} stamp(); };
    $('mk-file').onchange = () => { const f = $('mk-file').files && $('mk-file').files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { $('mk-input').value = String(r.result); pending = null; refresh(); say('File loaded. Tap "Check this backup".', ''); }; r.readAsText(f); };
    $('mk-input').oninput = () => { if (pending){ pending = null; refresh(); } };
    $('mk-restore').onclick = restore;
    $('mk-undo').onclick = () => { if (SaveLogic.undo(localStorage)){ say('Undone. Reloading…', 'ok'); setTimeout(() => location.reload(), 500); } };
    $('mk-dev').onclick = () => { State.setDev(!State.dev); location.reload(); };
    $('mk-close').onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay) close(); };

    const home = document.querySelector('.home-actions');
    const link = document.createElement('button'); link.className = 'btn-free mk-tools-link'; link.textContent = '⚙ Save · Restore · Dev'; link.onclick = open;
    if (home) home.appendChild(link);
    else { link.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:140;'; document.body.appendChild(link); }
    if (State.dev){
      const pill = document.createElement('div'); pill.className = 'mk-dev-pill'; pill.textContent = 'dev · all spirits unlocked'; pill.onclick = open; document.body.appendChild(pill);
    }
    refresh();
    try { if (new URLSearchParams(location.search).get('tools') === '1') open(); } catch (e) {}
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}   // asks the browser not to discard this data
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
