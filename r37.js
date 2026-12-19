// RAFCO ERP 2.36 — round 37: store receipt waiting for QC (no double receipts), IFC priority picking (N103), cancelled operations confirmed by QC before delivery (N104)

// ======================================================================
//  Store receipt: a receipt waiting for QC counts as received on the PO screen — clear status, no second receipt of the same quantity
// ======================================================================
async function grnPending(poId) {
  const ds = await fetchAll(() => S.sb.from('store_docs').select('id,doc_no,created_at,created_by_name,data').eq('kind', 'grn').eq('status', 'wait_qc').eq('ref_table', 'purchase_orders').eq('ref_id', poId)).catch(() => []);
  const q = {}; ds.forEach(d => (d.data?.lines || []).forEach(l => { q[l.line_id] = (q[l.line_id] || 0) + nz(l.qty); })); return { docs: ds, q };
}
{ const base = receivePo; receivePo = async function (p, lines = [], ...a) {
    if (p?.deliver_to === 'site' || !p?.id || ['apartment', 'vehicle_rent'].includes(p.category)) return base(p, lines, ...a);
    const pend = await grnPending(p.id);
    const adj = lines.map(l => pend.q[l.id] ? { ...l, received: nz(l.received) + pend.q[l.id] } : l);
    if (pend.docs.length && lines.length && !adj.some(l => nz(l.qty) - nz(l.received) > 1e-9)) {
      return modal({ title: `📥 ${p.po_no}`, body: `<div class="msg ok">✔ ${L('الكمية كلها اتستلمت في المخزن ومستنية فحص الـ QC', 'The whole quantity is received in the store and waits for the QC check')}</div>
        <p>${pend.docs.map(d => `<b class="ltr">${esc(d.doc_no)}</b> — ${esc(d.created_by_name || '')} — ${esc(String(d.created_at || '').slice(0, 16).replace('T', ' '))}`).join('<br>')}</p>
        <p class="muted">${L('مفيش حاجة تتستلم تاني. أول ما الـ QC يقبل، الكمية بتدخل الرصيد وأمر الشراء بيتقفل لوحده.', 'Nothing left to receive. Once QC accepts, the quantity enters the stock and the PO closes by itself.')}</p>` }); }
    const before = new Set(pend.docs.map(d => d.id));
    await base(p, adj, ...a);
    const now = await grnPending(p.id), nw = now.docs.filter(d => !before.has(d.id));
    if (nw.length) { $$('.modal-bg').forEach(x => { if (/استلام في المخزن|Receive in store/.test(x.querySelector('h3,.modal-title,header')?.textContent || '')) x.remove(); });
      modal({ title: `✔ ${L('تم الاستلام', 'Received')} — ${p.po_no}`, body: `<div class="msg ok" style="font-size:1.05em">✔ ${L('تم تسجيل الاستلام في المخزن', 'The receipt is recorded in the store')} — <b class="ltr">${esc(nw.map(d => d.doc_no).join(', '))}</b></div>
        <div class="msg wait">⏳ ${L('مستني فحص الـ QC — اتبعتله إشعار. الكمية بتدخل الرصيد بعد ما الـ QC يقبلها.', 'Waiting for the QC check — QC has been notified. The quantity enters the stock once QC accepts it.')}</div>` }); }
  }; }
{ const base = openPo; openPo = async function (id) { await base(id);
    try { const pend = await grnPending(id); if (!pend.docs.length) return; const head = $('#page .page-head'); if (!head || $('#po-qcw')) return;
      const lines = await fetchAll(() => S.sb.from('v_po_lines').select('id,qty,received').eq('po_id', id)).catch(() => []);
      const left = lines.some(l => nz(l.qty) - nz(l.received) - nz(pend.q[l.id]) > 1e-9);
      head.insertAdjacentHTML('afterend', `<div class="msg wait" id="po-qcw">📥 ${L('اتستلم في المخزن ومستني فحص الـ QC', 'Received in the store — waiting for the QC check')}: ${pend.docs.map(d => `<b class="ltr">${esc(d.doc_no)}</b>`).join(', ')}${left ? ' — ' + L('وفاضل كمية لسه ما وصلتش', 'some quantity has not arrived yet') : ''}</div>`);
      if (!left) ['#pw-rec', '#pw-rec3'].forEach(s => $(s)?.remove()); } catch (e) { console.warn(e); } }; }
{ const base = pageStoreIncoming; pageStoreIncoming = async function (...a) { await base(...a);
    try { const ds = await fetchAll(() => S.sb.from('store_docs').select('ref_id,doc_no,data').eq('kind', 'grn').eq('status', 'wait_qc').eq('ref_table', 'purchase_orders')).catch(() => []); if (!ds.length) return;
      const nos = {}; ds.forEach(d => { const po = d.data?.po_no; if (po) (nos[po] = nos[po] || []).push(d.doc_no); });
      $$('#si-g tbody tr').forEach(tr => { const b = tr.querySelector('b.ltr'); const po = b?.textContent.trim(); if (!po || !nos[po]) return; tr.classList.add('row-wait');
        tr.lastElementChild.insertAdjacentHTML('beforeend', ` <span class="pill wait">📥 ${L('اتستلم — مستني QC', 'Received — waiting QC')}</span>`); }); } catch (e) { console.warn(e); } }; }

// ======================================================================
//  N104: cancelled operations are kept on the piece (which stages, after which stage, who, when) — QC confirms them in the before-shipping check
// ======================================================================
const FAB_ORDER = ['st_fab', 'st_weld', 'st_blast', 'st_paint'];
{ const base = setStage; setStage = async function (o) {
    const r = await base(o); if (r === false || !o || o.dept === 'installation' || !FAB_ORDER.includes(o.stage) || !(o.items || []).length) return r;
    try { const ids = o.items.map(i => i.id), { data: cur } = await S.sb.from('fab_items').select('id,ops_cancel,st_fab,st_weld,st_blast,st_paint').in('id', ids);
      for (const i of cur || []) { const oc = i.ops_cancel || {}, st = new Set(oc.stages || []);
        if (o.val === 'na') st.add(o.stage); else if (st.has(o.stage)) st.delete(o.stage); else continue;
        const after = [...FAB_ORDER].reverse().find(k => i[k] === 'yes') || null;
        const next = st.size ? { stages: FAB_ORDER.filter(k => st.has(k)), after, by: myName(), at: new Date().toISOString(), qc_ok: null } : null;
        await S.sb.from('fab_items').update({ ops_cancel: next }).eq('id', i.id); } } catch (e) { console.warn('ops_cancel', e); }
    return r; }; }
// the before-shipping QC check: cancelled operations must be confirmed first
{ const base = qcCheckForm; qcCheckForm = async function (st, sel, k, ...a) {
    if (k !== 'ship' || st !== 'ok') return base(st, sel, k, ...a);
    const ids = sel.map(i => i.id), { data: cur } = await S.sb.from('fab_items').select('id,mark,piece_no,ops_cancel').in('id', ids);
    const can = (cur || []).filter(i => i.ops_cancel?.stages?.length && !i.ops_cancel.qc_ok);
    if (can.length) { const ok = await new Promise(res => { let done = false; const fin = v => { if (!done) { done = true; res(v); } };
        const grp = {}; can.forEach(i => { const key = i.ops_cancel.stages.join('+'); (grp[key] = grp[key] || []).push(i); });
        const m = modal({ wide: true, title: `🚫 ${L('عمليات اتلغت — لازم تتأكد قبل الشحن', 'Cancelled operations — confirm before shipping')} (${can.length})`,
          body: `<p>${L('القطع دي اتلغى عليها عمليات في المصنع. أكّد إن الإلغاء تمام عشان تكمّل فحص ما قبل الشحن.', 'These pieces had operations cancelled in the factory. Confirm the cancellation to continue the before-shipping check.')}</p>
            <table class="grid"><thead><tr><th>${L('العمليات اللي اتلغت', 'Cancelled operations')}</th><th>${L('بعد مرحلة', 'After stage')}</th><th>${L('القطع', 'Pieces')}</th><th>${L('مين / امتى', 'By / when')}</th></tr></thead><tbody>
            ${Object.values(grp).map(xs => { const oc = xs[0].ops_cancel; return `<tr><td><b>${oc.stages.map(STAGE_LBL).join(' + ')}</b></td><td>${oc.after ? STAGE_LBL(oc.after) : '—'}</td><td class="ltr">${esc(xs.map(i => i.mark + '-' + (i.piece_no || 1)).join('، '))}</td><td>${esc(oc.by || '')} <span class="muted">${esc(String(oc.at || '').slice(0, 16).replace('T', ' '))}</span></td></tr>`; }).join('')}</tbody></table>
            <label class="chk" style="margin-top:10px"><input type="checkbox" id="oc-ok"> <b>${L('أأكد إن العمليات دي اتلغت ومفيش مشكلة', 'I confirm these operations were cancelled and it is fine')}</b></label>`,
          foot: `<button class="btn green" id="oc-go">✔ ${L('تأكيد وكمّل الفحص', 'Confirm and continue')}</button>`, onClose: () => fin(false) });
        $('#oc-go', m.el).onclick = () => { if (!$('#oc-ok', m.el).checked) return toast(L('علّم على التأكيد الأول', 'Tick the confirmation first'), true); fin(true); m.close(); }; });
      if (!ok) return null; }
    const form = await base(st, sel, k, ...a); if (!form || !can.length) return form;
    const qc_ok = { by: myName(), at: new Date().toISOString() };
    for (const i of can) await S.sb.from('fab_items').update({ ops_cancel: { ...i.ops_cancel, qc_ok } }).eq('id', i.id);
    await logEvent({ pcode: sel[0]?.project_no || S._qcPick }, 'note', `🚫✔ QC ${L('أكد إلغاء العمليات', 'confirmed the cancelled operations')} — ${can.length} ${L('قطعة', 'pcs')} (${myName()})`);
    return form; }; }
