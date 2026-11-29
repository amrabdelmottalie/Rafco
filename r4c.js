/* RAFCO ERP 2.0 — round 4, part C: sales miscellaneous works (note 8), contract payment schedule linked to project events (note 10),
   shared AI document reader. */
'use strict';

// ---------- files as blobs / base64 for the AI reader ----------
async function getBlob(path) {
  if (String(path).startsWith('gdrive:')) { const r = await fnFetch('a=download&id=' + encodeURIComponent(path.slice(7))); if (!r.ok) throw new Error('Drive ' + r.status); return { blob: await r.blob(), name: decodeURIComponent(r.headers.get('x-name') || 'file') }; }
  const { data, error } = await PF().download(path); if (error) throw error; return { blob: data, name: path.split('/').pop().replace(/^[a-z0-9]+_/, '') };
}
const toB64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
const mimeOf = (name, t) => t && t !== 'application/octet-stream' ? t : /\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : t || '';
async function aiRead(kind, items, hint) {   // items: [{blob,name}]
  const files = []; for (const x of items) { const type = mimeOf(x.name, x.blob.type); if (!/pdf|image\//.test(type)) continue; files.push({ name: x.name, type, data: await toB64(x.blob) }); }
  if (!files.length) return { found: false, notes: 'unsupported' };
  const { data, error } = await S.sb.functions.invoke('ai-read', { body: { kind, files, hint } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); }
  if (data?.error) throw new Error(data.error); return data?.result || { found: false };
}

// ======================================================================
//  C1. Sales: miscellaneous works next to PEB buildings (an RFQ can have both)
// ======================================================================
const MISC_UNITS = ['m', 'LM', 'pcs', 'set', 'm²', 'kg', 't', 'lot'];
async function miscLookups() { if (!S._mlk) S._mlk = await fetchAll(() => S.sb.from('misc_lookups').select('*').order('name')).catch(() => []); return S._mlk; }
const mlk = kind => (S._mlk || []).filter(x => x.kind === kind).map(x => x.name);
function miscCardHtml(C, ed) {
  const M = C.misc = C.misc || [];
  return `<div class="card" id="misc-card"><h3 class="sec" style="margin-top:0">E- Miscellaneous works <span class="muted" style="font-size:12px">(handrail, ladders, cage ladders …)</span></h3>
    ${M.length ? `<div class="tbl-wrap"><table class="lines"><thead><tr><th>#</th><th>Type</th><th>Material</th><th>Dimensions</th><th>Qty</th><th>Unit</th><th>Drawing</th><th>Notes</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
    ${M.map((x, i) => `<tr><td>${i + 1}</td><td><input data-mi="${i}.type" list="dl-mt" value="${esc(x.type || '')}" style="width:130px"></td><td><input data-mi="${i}.material" list="dl-mm" value="${esc(x.material || '')}" style="width:160px"></td>
      <td><input data-mi="${i}.dims" value="${esc(x.dims || '')}" placeholder="H 1100 × L …"></td><td><input type="number" data-mi="${i}.qty" value="${esc(x.qty ?? '')}" style="width:70px"></td>
      <td><select data-mi="${i}.unit">${MISC_UNITS.map(u => `<option ${u === x.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
      <td><label class="chk"><input type="checkbox" data-mi="${i}.as_drawing" ${x.as_drawing ? 'checked' : ''}> As per drawing</label>${ed ? `<input type="file" data-mf="${i}" accept=".pdf,image/*" style="width:150px">` : ''}${(x.files || []).map(f => ` <span class="link" data-mdl="${esc(f.path)}">📎 ${esc(f.name)}</span>`).join('')}</td>
      <td><input data-mi="${i}.notes" value="${esc(x.notes || '')}"></td>${ed ? `<td><span class="del-line" data-mdel="${i}">✕</span></td>` : ''}</tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('مفيش أعمال متنوعة — دوس + لو الطلب فيه هاندريل أو سلالم…', 'No miscellaneous works — press + if the order has handrails, ladders…')}</div>`}
    ${ed ? `<button class="btn ghost sm" id="misc-add" style="margin-top:6px">+ Item</button>` : ''}
    <datalist id="dl-mt">${mlk('misc_type').map(v => `<option value="${esc(v)}">`).join('')}</datalist><datalist id="dl-mm">${mlk('misc_material').map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>`;
}
function miscCollect(C) {
  const M = C.misc = C.misc || [];
  $$('[data-mi]').forEach(el => { const [i, k] = el.dataset.mi.split('.'); const x = M[Number(i)]; if (!x) return; x[k] = el.type === 'checkbox' ? el.checked : k === 'qty' ? (Number(el.value) || null) : el.value.trim(); });
  $$('[data-mf]').forEach(el => { const x = M[Number(el.dataset.mf)]; if (x && el.files.length) x._file = el.files[0]; });
}
function miscWire(C, redraw, collect) {
  $$('[data-mdl]').forEach(a => a.onclick = () => downloadPath(a.dataset.mdl));
  const add = $('#misc-add'); if (add) add.onclick = () => { collect(); C.misc.push({ type: '', material: '', dims: '', qty: 1, unit: 'm', as_drawing: false, notes: '' }); redraw(); };
  $$('[data-mdel]').forEach(x => x.onclick = () => { collect(); C.misc.splice(Number(x.dataset.mdel), 1); redraw(); });
}
async function miscAfterSave(row, C) {   // uploads the item drawings and saves new custom types / materials
  let changed = false;
  for (const x of C.misc || []) { if (x._file) { const p = (await uploadFiles(row.pcode, 'rfq', [x._file]))[0]; x.files = (x.files || []).concat([{ name: x._file.name, path: p }]); delete x._file; changed = true; } }
  const lk = await miscLookups(), news = [];
  for (const x of C.misc || []) { if (x.type && !lk.some(l => l.kind === 'misc_type' && l.name === x.type)) news.push({ kind: 'misc_type', name: x.type }); if (x.material && !lk.some(l => l.kind === 'misc_material' && l.name === x.material)) news.push({ kind: 'misc_material', name: x.material }); }
  const uniq = [...new Map(news.map(n => [n.kind + n.name, n])).values()]; if (uniq.length) { await S.sb.from('misc_lookups').insert(uniq).then(() => {}, () => {}); S._mlk = null; }
  if (changed) await S.sb.from('rfqs').update({ charter: C, misc_items: C.misc }).eq('id', row.id); else await S.sb.from('rfqs').update({ misc_items: C.misc || [] }).eq('id', row.id).then(() => {}, () => {});
}
function miscView(C) {
  if (!(C.misc || []).length) return '';
  return `<h3 class="sec">E- Miscellaneous works</h3><table class="grid"><thead><tr><th>#</th><th>Type</th><th>Material</th><th>Dimensions</th><th>Qty</th><th>Drawing</th><th>Notes</th></tr></thead><tbody>
    ${C.misc.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.type)}</td><td>${esc(x.material)}</td><td>${esc(x.dims)}</td><td class="num">${fmt(x.qty)} ${esc(x.unit || '')}</td><td>${x.as_drawing ? 'As per drawing' : ''}${(x.files || []).map(f => ` <span class="link" data-mdl="${esc(f.path)}">📎 ${esc(f.name)}</span>`).join('')}</td><td>${esc(x.notes || '')}</td></tr>`).join('')}</tbody></table>`;
}
document.addEventListener('click', e => { const a = e.target.closest('[data-mdl]'); if (a && !a.closest('#misc-card')) downloadPath(a.dataset.mdl); });
{ const base = charterView; charterView = function (r) { const h = base(r); const C = r.charter || {}; if (!(C.misc || []).length) return h; return h.replace(/<\/div>$/, miscView(C) + '</div>'); }; }
{ const base = editCharter; editCharter = async function (r) { await miscLookups(); return base(r); }; }
if (typeof CH_WP !== 'undefined' && !CH_WP.some(x => x[0] === 'misc')) CH_WP.push(['misc', 'Miscellaneous works (handrail, ladders …)']);

// ======================================================================
//  C2. contract payment schedule: AI reads it, sales confirms, each payment waits for a project event
// ======================================================================
const PAY_EV = { contract: L('اعتماد العقد / دفعة مقدمة', 'Contract approval / advance'), design_ab: L('اعتماد التصميم Code A/B', 'Design approval Code A/B'), shop_ab: L('اعتماد الشوب دروينج', 'Shop drawings approval'),
  supply: L('التوريد / إشعار التسليم', 'Supply / delivery note'), erection: L('التركيب', 'Erection'), handover: L('التسليم النهائي', 'Handover'), other: L('أخرى', 'Other') };
const PAY_MS = { contract: 'advance', design_ab: 'design', shop_ab: 'design', supply: 'supply', erection: 'erection', handover: 'handover', other: 'other' };
const PS_ST2 = { waiting: [L('مستني الحدث', 'Waiting for the event'), 'gray'], due: [L('مستحقة — اطلب الفاتورة', 'Due — request the invoice'), 'ret'], requested: [L('اتطلبت فاتورة', 'Invoice requested'), 'ret'], invoiced: [L('اتعملت فاتورة', 'Invoiced'), 'in'], collected: [L('اتحصّلت', 'Collected'), 'in'] };
async function payEvents(pno) {   // which project events already happened
  const [jobs, dns, prog, ords, cons] = await Promise.all([fetchAll(() => S.sb.from('eng_jobs').select('stage,status,client_code').eq('project_no', pno)).catch(() => []),
    fetchAll(() => S.sb.from('delivery_notes').select('id').eq('project_no', pno)).catch(() => []), stageProgress(pno).catch(() => ({})),
    fetchAll(() => S.sb.from('project_orders').select('stage,status').eq('project_no', pno)).catch(() => []), fetchAll(() => S.sb.from('contracts').select('status').eq('pcode', pno)).catch(() => [])]);
  const ab = st => jobs.some(j => j.stage === st && (['approved'].includes(j.status) || ['A', 'B'].includes(j.client_code)));
  return { contract: cons.some(c => c.status === 'approved') || S.projects.some(p => p.project_no === pno), design_ab: ab('design'), shop_ab: ab('detailing'), supply: dns.length > 0,
    erection: nz(prog.installation) > 0, handover: nz(prog.installation) >= 99.9 || ords.some(o => o.stage === 'installation' && o.status === 'done'), other: false };
}
async function paySchedCheck(pno, rows) {
  rows = rows || await fetchAll(() => S.sb.from('pay_schedule').select('*').eq('project_no', pno).order('seq')).catch(() => []);
  const w = rows.filter(r => r.status === 'waiting' && r.confirmed_by_name); if (!w.length) return rows;
  const ev = await payEvents(pno);
  for (const r of w) if (ev[r.event]) { await S.sb.from('pay_schedule').update({ status: 'due', due_at: new Date().toISOString() }).eq('id', r.id); r.status = 'due';
    await notify('pm', `💰 ${pno}: ${L('الدفعة', 'Payment')} ${r.seq} (${PAY_EV[r.event]}) ${L('بقت مستحقة — اطلب الفاتورة', 'is now due — request the invoice')} ${r.pct ? r.pct + '% — ' : ''}${money(r.amount)}`, { project_no: pno, kind: 'pm' }); }
  // invoice requests / collections move the status forward
  const irs = await fetchAll(() => S.sb.from('invoice_requests').select('id,status,move_id').eq('project_no', pno)).catch(() => []), cols = await fetchAll(() => S.sb.from('collections').select('move_id,status').eq('project_no', pno)).catch(() => []);
  for (const r of rows.filter(x => x.ir_id)) { const ir = irs.find(i => i.id === r.ir_id); if (!ir) continue; const c = cols.find(x => x.move_id === ir.move_id);
    const st = c?.status === 'collected' ? 'collected' : ir.status === 'issued' ? 'invoiced' : ir.status === 'rejected' ? 'due' : 'requested';
    if (st !== r.status) { await S.sb.from('pay_schedule').update({ status: st }).eq('id', r.id); r.status = st; } }
  return rows;
}
async function readSchedule(pno, contract) {
  try { const f = await getBlob(contract.file_path); const x = await aiRead('payment_schedule', [f], `Project ${pno}, contract value ${contract.value || ''}`);
    if (!x.found || !(x.payments || []).length) throw new Error(x.notes || 'not found');
    const cv = nz(contract.value) || nz(x.contract_value);
    await S.sb.from('pay_schedule').insert(x.payments.map((p, i) => ({ project_no: pno, seq: p.seq || i + 1, description: p.description || null, pct: p.pct ?? (cv && p.amount ? Math.round(p.amount / cv * 10000) / 100 : null),
      amount: p.amount ?? (cv && p.pct ? Math.round(cv * p.pct) / 100 : null), event: PAY_EV[p.event] ? p.event : 'other', status: 'waiting', source: 'ai' })));
    await S.sb.from('contracts').update({ schedule_status: 'read' }).eq('id', contract.id);
    await notify('sales', `💰 ${pno}: ${L('RAFCO AI قرأ جدول الدفعات من العقد — راجعه وأكده', 'RAFCO AI read the payment schedule from the contract — review and confirm')}`, { project_no: pno, kind: 'pm' });
    return true;
  } catch (e) { await S.sb.from('contracts').update({ schedule_status: 'manual_needed' }).eq('id', contract.id);
    await notify('sales', `💰 ${pno}: ${L('مقدرتش أقرا جدول الدفعات من العقد — ادخله يدوي', 'could not read the payment schedule from the contract — enter it manually')} (${String(e.message || e).slice(0, 80)})`, { project_no: pno, kind: 'pm' }); return false; }
}
async function paySchedTab(el, pno) {
  const [{ data: p }, { data: con }] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', pno).maybeSingle(), S.sb.from('contracts').select('*').eq('pcode', pno).eq('status', 'approved').order('id', { ascending: false }).limit(1).maybeSingle()]);
  let rows = await paySchedCheck(pno);
  const sales = can.sales() || isCEO(), pm = can.pm(), cv = nz(p?.contract_value || con?.value), redraw = () => paySchedTab(el, pno);
  const confirmed = rows.length && rows.every(r => r.confirmed_by_name);
  el.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>💰 ${L('جدول الدفعات', 'Payment schedule')}</b><span class="muted">${L('قيمة العقد', 'Contract value')}: <b class="num">${money(cv)}</b></span>
      ${confirmed ? `<span class="pill in">✔ ${L('متأكد', 'Confirmed')}</span>` : rows.length ? `<span class="pill ret">${L('محتاج تأكيد السيلز', 'Needs sales confirmation')}</span>` : ''}<div class="grow"></div>
      ${sales && con?.file_path && !rows.length ? `<button class="btn ghost sm" id="ps-ai">✨ ${L('اقرأ من العقد', 'Read from the contract')}</button>` : ''}${sales ? `<button class="btn ghost sm" id="ps-add">+ ${L('دفعة', 'Payment')}</button>` : ''}
      ${sales && rows.length && !confirmed ? `<button class="btn green sm" id="ps-cf">✔ ${L('تأكيد الجدول', 'Confirm the schedule')}</button>` : ''}</div>
    ${con?.schedule_status === 'manual_needed' && !rows.length ? `<div class="msg wait">${L('مقدرناش نقرا جدول الدفعات من العقد — السيلز يدخله يدوي.', 'The schedule could not be read from the contract — sales enters it manually.')}</div>` : ''}
    <table class="grid"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>%</th><th>${L('القيمة', 'Amount')}</th><th>${L('مربوطة بـ', 'Linked to')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="num">${r.seq}</td><td>${esc(r.description || '')}${r.source === 'ai' ? ' <span class="muted">✨</span>' : ''}</td><td class="num">${r.pct ?? ''}</td><td class="num">${money(r.amount)}</td><td>${esc(PAY_EV[r.event] || r.event)}</td>
      <td><span class="pill ${PS_ST2[r.status][1]}">${esc(PS_ST2[r.status][0])}</span></td>
      <td>${pm && r.status === 'due' ? `<button class="btn green sm" data-irq="${r.id}">🧾 ${L('اطلب الفاتورة', 'Request invoice')}</button>` : ''}${sales && ['waiting', 'due'].includes(r.status) ? ` <span class="link" data-pse="${r.id}">✎</span> <span class="del-line" data-psd="${r.id}">✕</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${L('مفيش جدول دفعات لسه', 'No payment schedule yet')}</td></tr>`}</tbody>
    ${rows.length ? `<tfoot><tr class="tot"><td colspan="2"></td><td class="num">${fmt(rows.reduce((a, r) => a + nz(r.pct), 0), 1)}%</td><td class="num">${money(rows.reduce((a, r) => a + nz(r.amount), 0))}</td><td colspan="3"></td></tr></tfoot>` : ''}</table></div>`;
  const ai = $('#ps-ai', el); if (ai) ai.onclick = async () => { ai.disabled = true; ai.textContent = L('RAFCO AI بيقرا العقد…', 'RAFCO AI is reading…'); await readSchedule(pno, con); refreshInbox(); redraw(); };
  const edit = r => { const m = modal({ title: r ? `${L('دفعة', 'Payment')} ${r.seq}` : L('دفعة جديدة', 'New payment'), body: `<div class="form-grid"><div class="field"><label>#</label><input type="number" id="pe-s" value="${esc(r?.seq ?? rows.length + 1)}"></div>
      <div class="field span2"><label>${L('الوصف', 'Description')}</label><input id="pe-d" value="${esc(r?.description || '')}"></div><div class="field"><label>%</label><input type="number" step="0.01" id="pe-p" value="${esc(r?.pct ?? '')}"></div>
      <div class="field"><label>${L('القيمة', 'Amount')}</label><input type="number" step="0.01" id="pe-a" value="${esc(r?.amount ?? '')}"></div>
      <div class="field span2"><label>${L('مربوطة بحدث', 'Linked to event')}</label><select id="pe-e">${Object.entries(PAY_EV).map(([k, v]) => `<option value="${k}" ${k === r?.event ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>`, foot: `<button class="btn green" id="pe-ok">${L('حفظ', 'Save')}</button>` });
    $('#pe-p', m.el).oninput = () => { if (cv) $('#pe-a', m.el).value = Math.round(cv * nz($('#pe-p', m.el).value)) / 100; };
    $('#pe-a', m.el).oninput = () => { if (cv) $('#pe-p', m.el).value = Math.round(nz($('#pe-a', m.el).value) / cv * 10000) / 100; };
    $('#pe-ok', m.el).onclick = async () => { const row = { project_no: pno, seq: Number($('#pe-s', m.el).value) || 1, description: $('#pe-d', m.el).value.trim() || null, pct: Number($('#pe-p', m.el).value) || null, amount: Number($('#pe-a', m.el).value) || null, event: $('#pe-e', m.el).value, confirmed_by_name: null };
      if (!row.amount && !row.pct) return toast(L('اكتب النسبة أو القيمة', 'Enter % or amount'), true);
      const { error } = r ? await S.sb.from('pay_schedule').update(row).eq('id', r.id) : await S.sb.from('pay_schedule').insert({ ...row, status: 'waiting', source: 'manual' }); if (error) return fail(error); m.close(); redraw(); }; };
  if ($('#ps-add', el)) $('#ps-add', el).onclick = () => edit(null);
  $$('[data-pse]', el).forEach(a => a.onclick = () => edit(rows.find(r => r.id === Number(a.dataset.pse))));
  $$('[data-psd]', el).forEach(a => a.onclick = async () => { if (!(await confirmBox(L('حذف الدفعة؟', 'Delete the payment?')))) return; await S.sb.from('pay_schedule').delete().eq('id', Number(a.dataset.psd)); redraw(); });
  const cf = $('#ps-cf', el); if (cf) cf.onclick = async () => { const tp = rows.reduce((a, r) => a + nz(r.pct), 0);
    if (Math.abs(tp - 100) > 0.5 && !(await confirmBox(`${L('مجموع النسب', 'Total %')} = ${fmt(tp, 1)}% — ${L('تأكد برضه؟', 'confirm anyway?')}`))) return;
    for (const r of rows) await S.sb.from('pay_schedule').update({ confirmed_by_name: myName() }).eq('id', r.id);
    if (con) await S.sb.from('contracts').update({ schedule_status: 'confirmed' }).eq('id', con.id);
    await logEvent({ pcode: pno }, 'note', L('جدول الدفعات اتأكد من السيلز', 'payment schedule confirmed by sales')); await paySchedCheck(pno); refreshInbox(); redraw(); };
  $$('[data-irq]', el).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === Number(b.dataset.irq));
    const m = modal({ title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${pno} — ${L('دفعة', 'payment')} ${r.seq}`, body: `<div class="form-grid"><div class="field"><label>${L('المرحلة', 'Milestone')}</label><input value="${esc(PAY_EV[r.event])}" disabled></div>
        <div class="field"><label>%</label><input type="number" step="0.01" id="ir-p" value="${esc(r.pct ?? '')}"></div><div class="field"><label>${L('القيمة قبل الضريبة', 'Amount before VAT')}</label><input type="number" step="0.01" id="ir-a" value="${esc(r.amount ?? '')}"></div>
        <div class="field span2"><label>${L('الأعمال اللي اتعملت', 'Work completed')}</label><textarea id="ir-d" rows="3">${esc(r.description || '')}</textarea></div>
        <div class="field span2"><label>${L('المرفقات', 'Attachments')}</label><input type="file" id="ir-f" multiple></div></div>`, foot: `<button class="btn green" id="ir-ok">📤 ${L('إرسال للحسابات', 'Send to accounts')}</button>` });
    $('#ir-ok', m.el).onclick = async () => { const amt = Number($('#ir-a', m.el).value); if (!(amt > 0)) return toast(L('اكتب القيمة', 'Enter the amount'), true);
      try { const { data: ir, error } = await S.sb.from('invoice_requests').insert({ status: 'requested', project_no: pno, milestone: PAY_MS[r.event] || 'other', pct: Number($('#ir-p', m.el).value) || null, amount: amt, description: $('#ir-d', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
        const fs = [...$('#ir-f', m.el).files]; if (fs.length) await attachFiles(pno, 'accounts', fs, { job_id: ir.id, kind: 'inv_request' });
        await S.sb.from('pay_schedule').update({ status: 'requested', ir_id: ir.id }).eq('id', r.id);
        await logEvent({ pcode: pno }, 'note', `${L('طلب فاتورة', 'Invoice request')} — ${L('دفعة', 'payment')} ${r.seq}: ${money(amt)}`); m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); redraw(); } catch (e) { fail(e); } }; });
  // first time sales opens a project with a contract file and no schedule → read it automatically
  if (sales && con?.file_path && !rows.length && !con.schedule_status) { con.schedule_status = 'reading'; readSchedule(pno, con).then(() => { refreshInbox(); redraw(); }); }
}
addProjTab('pay', () => '💰 ' + L('جدول الدفعات', 'Payment schedule'), (el, code) => paySchedTab(el, code));
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    if (adm || role === 'pm') (await q(() => fetchAll(() => S.sb.from('pay_schedule').select('id,project_no,seq,event,amount').eq('status', 'due')))).forEach(r => out.items.push(['pm', r.project_no, `💰 ${L('دفعة', 'Payment')} ${r.seq} (${PAY_EV[r.event]}) ${L('مستحقة — اطلب الفاتورة', 'due — request the invoice')}: ${money(r.amount)}`, 'paysched', r.project_no]));
    if (adm || role === 'sales') { const cs = await q(() => fetchAll(() => S.sb.from('contracts').select('id,pcode,schedule_status,status').eq('status', 'approved')));
      const ps = await q(() => fetchAll(() => S.sb.from('pay_schedule').select('project_no,confirmed_by_name')));
      cs.filter(c => c.pcode && (!ps.some(p => p.project_no === c.pcode) || ps.some(p => p.project_no === c.pcode && !p.confirmed_by_name))).forEach(c => out.items.push(['sales', c.pcode, `💰 ${c.schedule_status === 'manual_needed' ? L('ادخل جدول الدفعات يدوي', 'enter the payment schedule manually') : L('راجع وأكد جدول الدفعات', 'review and confirm the payment schedule')}`, 'paysched', c.pcode])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'paysched') return openProject(it[4], 'pay'); return ob(it); };
}
// event checks run when the PM opens a project
{ const base = openProject; openProject = async function (code, tab) { await base(code, tab); paySchedCheck(code).catch(() => {}); }; }
