/* RAFCO ERP — "Start the connections design", always in one place at the top of the STAAD card (Amro, 28 Dec 2026).
   The button was at the end of a long result, under another name, and where it could not be pressed it was simply not there.
   - design_by_staad.js still makes the button, its message and what it does. This file only moves them up, so there is one button, not two.
   - Where there is no button the reason is written in the same place; where the connections are there already, their highest ratio.
   Only for a design by STAAD: elsewhere RAFCO-Frame calculates the connections in its own run. No SQL. Loaded after design_note_buttons.js. */
'use strict';
/** why the connections cannot start now, in words. row = the last STAAD request */
function cxWhy(root, ctx, j, row, box) {
  const id = String(j.id), mine = !!row && [row.rf_job, row.rf_applied_job].some(x => x && String(x) === id);
  if (row && ['queued', 'running'].includes(row.status)) return L('STAAD لسه شغال. بييجي دورها بعد ما يخلص.', 'STAAD is still running. They come after it has finished.');
  if (!mine) return L('بييجي دورها بعد ما STAAD يصمّم المبنى ده.', 'They come after STAAD has designed this building.');
  if (row.status !== 'done') return L('طلب STAAD ما كملش، فلازم يخلص الأول.', 'The STAAD request did not finish; it must finish first.');
  if (ddChanged(root, ctx, j)) return L('بيانات المبنى اتغيرت بعد التصميم. رجّع البيانات أو صمّم تاني على STAAD الأول.', 'The building data changed after the design. Put the data back, or design in STAAD again first.');
  if (!stClean(row.result)) return L('نتيجة STAAD مش ناجحة. لازم الأعضاء والحدود تنجح الأول.', 'The STAAD result does not pass. The members and the limits must pass first.');
  if (row.decision === 'rejected') return L('التصميم رجع للمهندس، فلازم تصميم جديد على STAAD.', 'The design was sent back, so STAAD must design it again.');
  if (!row.files?.['final.std']) return L('المحطة ما بعتتش الموديل النهائي final.std.', 'The station did not send the final model, final.std.');
  if (row.decision === 'pending' && !stAgain(row)) return L('اعتمد نتيجة STAAD الأول، وهتبدأ بعدها.', 'Approve the STAAD result first; they start after that.');
  if ($('#sy-ederr', box)) return L('قطاعات STAAD مش هينفع تتبعت لـ RAFCO-Frame، والسبب مكتوب تحت.', 'STAAD’s sections cannot be sent to RAFCO-Frame; the reason is written below.');
  if (!ctx.ed) return L('المهندس بتاع التصميم هو اللي يبدأها.', 'The engineer of this design starts them.');
  return L('مش متاحة دلوقتي، والسبب مكتوب تحت.', 'Not available now; the reason is written below.');
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const h = box.isConnected && ctx.design && j?.status !== 'error' ? $('.panel', box) : null, title = h && $('h4', h); if (!title || $('#cx-box', box)) return;
    let row, st; try { [row, st] = await Promise.all([stLast(ctx), stStation()]); } catch (e) { return; } if (!box.isConnected || !h.isConnected || $('#cx-box', box)) return;
    const from = row?.kind === 'check' ? await sfDesign(ctx, row).catch(() => null) : null; if (!h.isConnected || $('#cx-box', box)) return;
    if (!(row?.kind === 'design' || from || (stDesigns(st) && (!row || String(row.rf_job) !== String(j.id))))) return;
    const el = document.createElement('div'), old = $('#sy-parts', h), act = old && $('#sy-go, #sy-re, #sy-open', old), name = `<b>🔩 ${L('تصميم الكونكشنات والقواعد', 'Design of connections and bases')}</b>`; el.id = 'cx-box'; el.style.margin = '8px 0';
    if (act) { old.insertAdjacentHTML('afterbegin', name + '<br>'); el.append(old); title.after(el); return; }
    const p = row && !ddChanged(root, ctx, j) ? nbParts(row, j) : { ok: false, why: '' };
    el.className = `msg ${p.ok ? 'ok' : p.why ? 'err' : 'wait'}`;
    el.innerHTML = `${name}<br>${p.ok ? `✔ ${L('اتحسبت على القطاعات دي. أعلى نسبة للوصلات', 'Calculated on these sections. The highest connection ratio is')} <b class="ltr">${esc(p.top.toFixed(2))}</b>` : p.why ? esc(p.why) : `<button class="btn sm" id="cx-off" disabled>${L('ابدأ تصميم الكونكشنات والقواعد', 'Start the connections and bases')}</button> <span id="cx-why">${cxWhy(root, ctx, j, row, box)}</span>`}`;
    title.after(el);
  }; }
