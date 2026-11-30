/* shared/viewer-overlay.js — adds "View in 3D" to the Dex's detail sheet.
   Self-contained on purpose: index.html only needs ONE line,
       <script src="shared/viewer-overlay.js"></script>
   placed after the other shared scripts. This file injects its own styles, the full-screen
   overlay, and the button; the viewer itself (viewer.html) loads in a frame only when
   opened, and is discarded on close, so the main app never loads any 3D code. */
(function(){
  'use strict';

  const CSS = `
  .viewer-overlay{display:none;position:fixed;inset:0;z-index:700;background:#05050c;}
  .viewer-overlay.show{display:block;}
  .viewer-overlay iframe{width:100%;height:100%;border:0;display:block;background:#05050c;}
  .viewer-x{position:absolute;top:max(12px,env(safe-area-inset-top));right:12px;z-index:701;width:38px;height:38px;border-radius:50%;
    background:rgba(8,8,16,.72);border:1px solid rgba(201,168,76,.45);color:#c9a84c;font-size:1rem;line-height:1;
    display:flex;align-items:center;justify-content:center;backdrop-filter:blur(8px);}
  .viewer-x:hover{background:rgba(201,168,76,.18);}
  .det-view3d-btn{width:100%;padding:11px;background:rgba(201,168,76,.12);border:1px solid rgba(201,168,76,.38);border-radius:10px;
    color:#c9a84c;font-family:'Cinzel',serif;font-size:.78rem;letter-spacing:.1em;text-transform:uppercase;margin-top:1rem;transition:all .2s;}
  .det-view3d-btn:hover{background:rgba(201,168,76,.22);}
  `;

  const owned = (c) => { try { return State.unlocked.includes(c.id); } catch (e) { return false; } };
  const current = () => { try { return Detail.current; } catch (e) { return null; } };   // set by the Dex before the sheet opens
  const viewable = (c) => !!(c && (c.showcase || c.model) && owned(c));

  function open(card){
    const frame = document.getElementById('viewer-frame');
    frame.src = 'viewer.html?embed=1&id=' + encodeURIComponent(card.id);
    document.getElementById('viewer-overlay').classList.add('show');
  }
  function close(){
    const overlay = document.getElementById('viewer-overlay');
    if (!overlay) return;
    overlay.classList.remove('show');
    // Unload the frame so the 3D scene and its textures are released from memory
    setTimeout(function(){ const f = document.getElementById('viewer-frame'); if (f && !overlay.classList.contains('show')) f.src = 'about:blank'; }, 150);
  }

  function init(){
    try {
      const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);

      const overlay = document.createElement('div');
      overlay.id = 'viewer-overlay'; overlay.className = 'viewer-overlay';
      overlay.innerHTML = '<iframe id="viewer-frame" title="3D viewer" allow="fullscreen"></iframe>' +
                          '<button class="viewer-x" id="viewer-x" aria-label="Close 3D viewer">✕</button>';
      document.body.appendChild(overlay);
      document.getElementById('viewer-x').onclick = close;
      document.addEventListener('keydown', function(e){ if (e.key === 'Escape') close(); });
      window.addEventListener('message', function(e){
        if (e.origin === location.origin && e.data && e.data.type === 'mythika-viewer-close') close();
      });

      const sheet = document.getElementById('det-overlay'), anchor = document.getElementById('det-battle-btn');
      if (!sheet || !anchor) return;                              // the Dex markup changed: add nothing rather than break it
      const btn = document.createElement('button');
      btn.id = 'det-view3d-btn'; btn.className = 'det-view3d-btn'; btn.textContent = '🌀 View in 3D'; btn.style.display = 'none';
      anchor.parentNode.insertBefore(btn, anchor);
      btn.onclick = function(){ const c = current(); if (viewable(c)) open(c); };
      const sync = function(){ btn.style.display = sheet.classList.contains('show') && viewable(current()) ? 'block' : 'none'; };
      new MutationObserver(sync).observe(sheet, { attributes: true, attributeFilter: ['class'] });
    } catch (err) {
      console.warn('3D viewer button could not be set up:', err);   // never let this break the rest of the app
    }
  }

  window.Viewer3D = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
