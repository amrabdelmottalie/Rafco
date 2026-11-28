/* RAFCO ERP — Back button (note 19): every screen you open is remembered; ← رجوع goes back one step (also the phone's back gesture). */
'use strict';
const NAV = { stack: [], busy: false };
function navPush(key, fn) {
  if (NAV.busy) return;
  const top = NAV.stack[NAV.stack.length - 1];
  if (top && top.key === key) { top.fn = fn; return; }
  NAV.stack.push({ key, fn }); if (NAV.stack.length > 60) NAV.stack.shift();
  try { history.pushState({ n: NAV.stack.length }, ''); } catch (e) {}
  navPaint();
}
async function navBack() {
  if (NAV.stack.length < 2) return;
  NAV.stack.pop(); const prev = NAV.stack[NAV.stack.length - 1];
  NAV.busy = true; try { await prev.fn(); } catch (e) { fail(e); } finally { NAV.busy = false; navPaint(); }
}
function navPaint() { const b = $('#nav-back'); if (b) b.disabled = NAV.stack.length < 2; }
window.addEventListener('popstate', () => navBack());
{ // wrap the screen-opening functions
  const wrap = (name, keyOf) => { const f = window[name]; if (typeof f !== 'function') return;
    window[name] = function (...a) { const pg = S.page; navPush(keyOf(...a), () => { S.page = pg; return f.apply(this, a); }); return f.apply(this, a); }; };
  wrap('go', p => 'go:' + p);
  wrap('openRfq', (id, tab) => 'rfq:' + id + ':' + (tab || 'info'));
  wrap('openProject', c => 'proj:' + c);
  wrap('editCharter', r => 'charter:' + (r ? r.id : 'new'));
}
(function addBackButton() {
  const main = $('#main'); if (!main || $('#nav-back')) return;
  const b = document.createElement('button'); b.id = 'nav-back'; b.type = 'button'; b.className = 'btn ghost sm';
  b.innerHTML = '→ ' + L('رجوع', 'Back'); b.disabled = true; b.onclick = () => navBack();
  main.insertBefore(b, main.firstChild);
})();
