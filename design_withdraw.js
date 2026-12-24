/* RAFCO ERP — withdraw the approval of a STAAD check, with a written reason.
   Only for the approvers (the list in st_approvers; the server checks it again). The drawings and the calculation note of that approval then stop by themselves. */
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected) return;
  try {
    const [row, ap] = await Promise.all([stLast(ctx), stApproval()]), h = $('.panel', box);
    if (!ap.me || !h || !box.isConnected || $('#wd-box', box) || row?.status !== 'done' || row.decision !== 'approved' || (row.accepted || []).length) return;
    const x = document.createElement('div'); x.id = 'wd-box'; x.style.marginTop = '10px'; x.innerHTML = `<button class="btn ghost sm" id="wd-open">↩ ${L('سحب الاعتماد', 'Withdraw the approval')}</button>`; h.append(x);
    $('#wd-open', x).onclick = () => {
      x.innerHTML = `<div class="msg wait">${L('الفحص هيرجع للمهندس، والرسومات والنوتة الحسابية بتوع الاعتماد ده هيقفوا. ولو فيه رسومات معتمدة في ملفات الشغلانة، هيتكتب عليها WITHDRAWN. مفيش ملف بيتمسح.', 'The check goes back to the engineer, and the drawings and calculation note of this approval stop. Approved drawings in the job files are marked WITHDRAWN. No file is deleted.')}</div>
        <div class="ef" style="margin-top:8px"><label for="wd-note">${L('سبب سحب الاعتماد', 'Reason for withdrawing')}</label><input id="wd-note" maxlength="500"></div>
        <div style="display:flex;gap:8px;margin-top:8px"><button class="btn" id="wd-ok">${L('اسحب الاعتماد', 'Withdraw the approval')}</button><button class="btn ghost" id="wd-no">${L('رجوع', 'Back')}</button></div>`;
      $('#wd-note', x).focus(); $('#wd-no', x).onclick = () => stPanel(box, root, ctx, j).catch(fail);
      $('#wd-ok', x).onclick = async e => { const b = e.currentTarget, note = $('#wd-note', x).value.trim(); if (!note) { $('#wd-note', x).focus(); return fail(new Error(L('اكتب السبب الأول', 'Write the reason first'))); }
        b.disabled = true; const { error } = await S.sb.rpc('st_withdraw', { p_job: row.id, p_note: note });
        if (error) { b.disabled = false; return fail(/newer request/.test(error.message) ? new Error(L('فيه طلب أحدث للمبنى ده، فالاعتماد القديم مبقاش شغال أصلاً. افتح المبنى من جديد.', 'There is a newer request for this building, so the old approval no longer counts. Open the building again.')) : error); }
        toast(L('الاعتماد اتسحب', 'The approval was withdrawn')); await stPanel(box, root, ctx, j).catch(fail); };
    };
  } catch (e) { console.warn('withdraw', e); }
}; }
