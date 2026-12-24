/* RAFCO ERP — the STAAD card when the connection drops (TRIAL, not released)
   A phone loses the connection for a moment, for example when its screen locks. The card then keeps what it showed last, says so in plain words and reads again by itself.
   The request is in the database and the station works on it without this screen, so nothing is lost and nothing is sent again here.
   Loaded last of the design files: it stands around every other part of the STAAD card. */
'use strict';
const SC_WAIT = 5000;
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    clearTimeout(box._scT); const my = box._scN = (box._scN || 0) + 1;
    try { await base(box, root, ctx, j); if (my === box._scN) $('#sc-lost', box)?.remove(); }
    catch (e) {
      if (!stNet(e)) throw e; if (!box.isConnected || my !== box._scN) return;
      if (!$('.panel', box)) box.innerHTML = `<div class="panel wide"><h4>${L('فحص STAAD', 'STAAD check')}</h4></div>`;
      if (!$('#sc-lost', box)) $('.panel > h4', box).insertAdjacentHTML('afterend', `<div class="msg wait" id="sc-lost" role="status">${L('الاتصال قطع، فالكارت واقف على آخر حالة وصلت. لو STAAD شغال على المبنى ده، هو مكمل لوحده. الشاشة بتحاول تتصل تاني، ومش محتاج تدوس حاجة.', 'The connection dropped, so the card shows the last state that arrived. If STAAD is working on this building, it goes on by itself. The screen is trying to connect again; you do not need to press anything.')}</div>`);
      box._scNow = () => { clearTimeout(box._scT); if (box.isConnected) stPanel(box, root, ctx, j).catch(fail); }; box._scT = setTimeout(box._scNow, SC_WAIT);
    }
  }; }
// the phone is back: read at once instead of after the wait
const scBack = () => { const box = $('#st-box'); if (!document.hidden && box && $('#sc-lost', box)) box._scNow?.(); };
window.addEventListener('online', scBack); document.addEventListener('visibilitychange', scBack);
