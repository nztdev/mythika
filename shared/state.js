/* ════════════════════════════════════════════════════════════════
   MYTHIKA — SHARED STATE
   ════════════════════════════════════════════════════════════════
   Every Mythika game (gacha, battle, chess, memory match, trivia)
   loads this file. It reads and writes the SAME localStorage keys,
   so a gem earned in one game is spent in another, and a character
   unlocked in the gacha app is immediately available as a chess
   skin or memory-match card elsewhere — no sync code needed, this
   works automatically because localStorage is shared by origin
   (domain), not by page.

   DO NOT rename the localStorage keys below ('mk_gems' etc.) —
   doing so orphans every existing player's save data.

   Load order: this file depends on nothing. Load it before any
   game-specific script that reads `State` or `ROSTER`-based
   unlock checks.
   ════════════════════════════════════════════════════════════════ */

function LS(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch{return d;}}
function LSset(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{}}

// DEV MODE (temporary, for viewing): makes the game treat EVERY spirit as owned. It never touches the real
// collection or the save, so switching it off brings back exactly what the player really had.
// Switch it on/off from "Save · Restore · Dev" on the Summon screen, or by opening any page with ?dev=1 / ?dev=0.
const MK_DEV_KEY='mk_dev_unlock_all';
(function(){try{
  const p=new URLSearchParams(location.search).get('dev');
  if(p==='1')localStorage.setItem(MK_DEV_KEY,'1'); else if(p==='0')localStorage.removeItem(MK_DEV_KEY);
}catch{}})();

const State={
  gems:    LS('mk_gems',120),
  _unlocked:LS('mk_unlocked',[]),  // array of ROSTER `id` strings: what the player REALLY owns
  lastFree:LS('mk_lastFree',0),
  wins:    LS('mk_wins',0),

  get dev(){ try{ return localStorage.getItem(MK_DEV_KEY)==='1'; }catch{ return false; } },
  setDev(on){ try{ on?localStorage.setItem(MK_DEV_KEY,'1'):localStorage.removeItem(MK_DEV_KEY); }catch{} },

  // What the game sees as owned. Normally the real collection; in dev mode, everything.
  get unlocked(){ return (this.dev && typeof ROSTER!=='undefined') ? ROSTER.map(c=>c.id) : this._unlocked; },
  set unlocked(v){ this._unlocked=v; },

  save(){
    LSset('mk_gems',this.gems);
    LSset('mk_unlocked',this._unlocked);   // always the real collection, even in dev mode
    LSset('mk_lastFree',this.lastFree);
    LSset('mk_wins',this.wins);
  },

  // Unlocks a character by id. Returns true if this was a NEW unlock
  // (false if the player already owned it) — callers use this to
  // decide whether to show a "New!" badge.
  unlock(id){
    if(!this._unlocked.includes(id)){
      this._unlocked.push(id);
      this.save();
      return true;
    }
    return false;
  },

  freeReady(){ return Date.now()-this.lastFree>23*60*60*1000; }
};
