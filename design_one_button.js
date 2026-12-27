/* RAFCO ERP — one "Design in STAAD" button per building, in the design screen (Amro, 27 Dec 2026).
   There were three. The one in the box above the form stays: it checks the data and the version of RAFCO-Frame, and makes a new model when the present one is old.
   - The copy at the end of the form is gone.
   - The one on the result card sent the present file as it was, also an old one, so it is gone too. "Final STAAD check" is another step and stays.
   - A model whose girts or purlins moved the confirmed outside is refused by the button above. Only then the card keeps its button, under its own name.
   - A model that STAAD could not analyse is not sent again unchanged on one press: the screen says why, and a second press sends it. */
'use strict';
{ const base = rfForm; rfForm = function (box, ctx, R, ro) { base(box, ctx, R, ro); if (ctx.design) $('#so-low', box)?.remove(); }; }
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const go = box.isConnected && ctx.design && root._so?.box.isConnected ? $('#st-go', box) : null; if (!go || go.textContent !== SO_GO) return;
    if (!geNo(root) && geMoved(ctx, j)) { go.textContent = L('ابعت الموديل ده لـ STAAD بالمقاس الجديد', 'Send this model to STAAD with the new size'); go.classList.add('ghost'); go.dataset.moved = '1'; return; }   // the button above refuses it, so the engineer's own way stays
    const row = go.parentElement; go.remove(); $('#st-lim', box)?.remove();
    row.insertAdjacentHTML('beforebegin', `<div class="muted" id="ob-up" style="margin-top:8px">${L('عشان تصمّم تاني، دوس', 'To design again, press')} <a class="link" id="ob-go">"${SO_GO}"</a> ${L('اللي فوق الفورم.', 'above the form.')}</div>`);
    if (!row.children.length) row.remove(); $('#ob-go', box).onclick = () => root._so.box.scrollIntoView({ behavior: 'smooth' });
  }; }
/** the same file, the same station, and STAAD could not analyse it: the answer will not change. Returns what to say, empty when there is a point in sending it */
function obSame(j, row, st) {
  if (row?.status !== 'done' || row.result?.status !== 'unstable' || String(row.rf_job) !== String(j.id) || !st?.version || row.result.station_version !== st.version) return '';
  return `<b>${L('ده نفس الموديل اللي STAAD وقف عليه، فهيقف تاني.', 'This is the same model that STAAD could not analyse, so it will stop again.')}</b><div>${L('بيانات المبنى ونسخة RAFCO-Frame', 'The building data, RAFCO-Frame')} <bdi dir="ltr">${esc(j.result?.version || '')}</bdi> ${L('ومحطة STAAD', 'and the STAAD station')} <bdi dir="ltr">${esc(st.version)}</bdi> ${L('زي ما هم من آخر مرة. غيّر بيانات المبنى، أو استنى تحديث لواحد من البرنامجين. لو عايز تبعته زي ما هو، دوس الزرار تاني.', 'are as they were. Change the building data, or wait for an update of one of the two programs. To send it as it is, press the button once more.')}</div>`;
}
