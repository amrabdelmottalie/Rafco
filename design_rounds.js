/* RAFCO ERP — STAAD design: round number, and a warning after the second round (TRIAL, not released).
   Loaded after design_note_reader.js and before nav.js. No limit on the rounds, only a warning after two (decided 2026-12-22).
   A round is one STAAD check of a building. The final check belongs to the round it closes, and a request that failed or was cancelled is not a round. */
'use strict';

const ST_ROUND_WARN = 2;
async function stRounds(model) {
  const { data, error } = await S.sb.from('st_jobs').select('id,kind,status').eq('model_id', model).order('id', { ascending: false }); if (error) throw error;
  const rows = data || [];
  return { n: rows.filter(x => x.kind !== 'verify' && ['queued', 'running', 'done'].includes(x.status)).length, last: rows[0] || null };
}
const stRoundText = n => `${L('جولات STAAD اللي اتعملت للمبنى ده', 'STAAD rounds made for this building')}: ${n}. ${L('قبل جولة جديدة راجع الموديل نفسه: الأحمال والتثبيت والأبعاد.', 'Before another one, review the model itself: loads, restraints and dimensions.')}`;
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j);
    const h = $('.panel h4', box); if (!h || $('#st-round', box)) return;
    // open proposals cannot be closed over with a reason, so say what can be done
    if ($('#st-ok', box) && $('[data-stp]', box) && !$('#st-prop', box)) $('#st-err', box).insertAdjacentHTML('beforebegin', `<div class="msg wait" id="st-prop">${L('اعتمد القطاعات المقترحة كلها أو جزء منها، أو رجّع التصميم بالسبب. المبنى ما بيتقفلش وفيه مقترحات من غير قرار.', 'Approve the proposed sections, all or some, or send the design back with the reason. The building cannot be closed while proposals are undecided.')}</div>`);
    let r; try { r = await stRounds(ctx.est().id); } catch (e) { return fail(e); }
    if (!r.n || !h.isConnected || $('#st-round', box)) return;
    h.insertAdjacentHTML('beforeend', ` <span class="pill ${r.n > ST_ROUND_WARN ? 'ret' : 'gray'}" id="st-round">${L('الجولة', 'Round')} ${r.n}</span>`);
    const go = $('#st-go', box), final = r.last?.kind === 'verify' || go?.textContent === L('الفحص النهائي على STAAD', 'Final STAAD check');
    if (r.n < ST_ROUND_WARN || !go || final) return;
    h.insertAdjacentHTML('afterend', `<div class="msg wait" id="st-round-warn">${stRoundText(r.n)}</div>`);
    const send = go.onclick; go.onclick = async () => { if (await confirmBox(`${stRoundText(r.n)} ${L('تبعت جولة جديدة؟', 'Send another round?')}`)) await send.call(go); };
  }; }
