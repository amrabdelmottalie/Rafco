/* RAFCO ERP — Phase 1: Sales (clients, RFQ register, estimation, quotations) */
'use strict';

const RFQ_ST = { new: 'جديد', estimating: 'جاري التسعير', quoted: 'تم إرسال العرض', revised: 'عرض معدّل', won: 'تمت الترسية', lost: 'لم نُرسَ', cancelled: 'ملغي', hold: 'معلّق' };
const RFQ_CLS = { new: 'gray', estimating: 'ret', quoted: 'in', revised: 'in', won: 'in', lost: 'out', cancelled: 'out', hold: 'gray' };
const OPEN_ST = ['new', 'estimating', 'quoted', 'revised', 'hold'];
const Q_ST = { draft: 'مسودة', sent: 'مُرسل', accepted: 'مقبول', rejected: 'مرفوض', superseded: 'تم استبداله' };
const SERIES = ['01', '02', '03', '04', '05', '06', '07', '08', '09'];
const SCOPES = ['PEB', 'Steel Structure', 'Misc. Steel', 'Space Frame', 'Cladding / Sandwich Panel', 'Shades', 'Supply Only', 'Fabrication Only'];
const CATS = ['Main Frame', 'Secondary Members', 'Bracing & Misc.', 'Joists', 'Metal Deck', 'Anchor Bolts', 'Roof Sheeting', 'Wall Sheeting', 'Trims & Flashings', 'Accessories', 'Painting / Galvanizing', 'Erection', 'Transportation', 'Design & Drawings', 'Other'];
const UNITS = ['t', 'kg', 'm2', 'lm', 'nos', 'LS'];
const stPill = s => `<span class="pill ${RFQ_CLS[s] || 'gray'}">${esc(RFQ_ST[s] || s)}</span>`;
const money = v => (v === null || v === undefined || v === '') ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clientOptions = (sel) => '<option value=""></option>' + (S.clients || []).map(c => `<option value="${c.id}" ${String(c.id) === String(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const lineAmount = l => nz(l.qty) * nz(l.unit_cost) * (1 + nz(l.markup_pct) / 100);
const lineUnitPrice = l => nz(l.unit_cost) * (1 + nz(l.markup_pct) / 100);
const reloadClients = async () => { S.clients = await fetchAll(() => S.sb.from('clients').select('*').order('name')); };

Object.assign(PAGES, {
  sdash: { t: 'لوحة المبيعات', ico: '◔', r: () => pageSalesDash(), g: 'sales' },
  rfqs: { t: 'الأوردرات', ico: '✎', r: () => pageRfqs(), g: 'sales' },
  clients: { t: 'العملاء', ico: '☺', r: () => pageClients(), g: 'sales' }
});

// ======================================================================
//  Sales dashboard
// ======================================================================
async function pageSalesDash() {
  const rows = await fetchAll(() => S.sb.from('v_rfqs').select('*').order('id'));
  const yr = String(new Date().getFullYear());
  const open = rows.filter(r => OPEN_ST.includes(r.status));
  const quotedVal = open.reduce((a, r) => a + nz(r.last_total), 0);
  const wonYr = rows.filter(r => r.status === 'won' && String(r.received_date || r.created_at).startsWith(yr));
  const lostYr = rows.filter(r => r.status === 'lost' && String(r.received_date || r.created_at).startsWith(yr));
  const rate = wonYr.length + lostYr.length ? Math.round(wonYr.length * 100 / (wonYr.length + lostYr.length)) : 0;
  const due = open.filter(r => r.due_date && r.due_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const byEng = {};
  rows.forEach(r => { const k = r.engineer || '—'; const e = byEng[k] = byEng[k] || { engineer: k, total: 0, open: 0, quoted: 0, won: 0, won_val: 0 };
    e.total++; if (OPEN_ST.includes(r.status)) { e.open++; e.quoted += nz(r.last_total); } if (r.status === 'won') { e.won++; e.won_val += nz(r.last_total); } });
  const bySt = Object.keys(RFQ_ST).map(s => ({ s, n: rows.filter(r => r.status === s).length, v: rows.filter(r => r.status === s).reduce((a, r) => a + nz(r.last_total), 0) }));
  $('#page').innerHTML = `<div class="page-head"><h1>لوحة المبيعات</h1><div class="grow"></div>${can.sales() ? '<button class="btn green" id="d-new">+ New order</button>' : ''}</div>
    <div class="kpis">
      <div class="kpi"><div class="v">${open.length}</div><div class="l">طلبات مفتوحة</div></div>
      <div class="kpi"><div class="v">${fmt(quotedVal, 0)}</div><div class="l">قيمة العروض المفتوحة SAR</div></div>
      <div class="kpi"><div class="v pos">${fmt(wonYr.reduce((a, r) => a + nz(r.last_total), 0), 0)}</div><div class="l">قيمة المُرسى ${yr} SAR (${wonYr.length})</div></div>
      <div class="kpi"><div class="v">${rate}%</div><div class="l">نسبة الترسية ${yr}</div></div>
      <div class="kpi"><div class="v neg">${due.length}</div><div class="l">مطلوب تسليمها خلال 7 أيام</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div><h3 class="sec">حسب الحالة</h3><div id="d-st"></div></div>
      <div><h3 class="sec">حسب المهندس</h3><div id="d-eng"></div></div>
    </div>
    <h3 class="sec">مواعيد التسليم القريبة</h3><div id="d-due"></div>`;
  grid($('#d-st'), { cols: [{ key: 's', label: 'الحالة', f: r => stPill(r.s) }, { key: 'n', label: 'العدد', num: true, sum: true }, { key: 'v', label: 'القيمة SAR', num: true, sum: true }], rows: bySt, footer: true, onRow: r => { S._rfqSt = r.s; go('rfqs'); } });
  grid($('#d-eng'), { cols: [{ key: 'engineer', label: 'المهندس' }, { key: 'total', label: 'الطلبات', num: true, sum: true }, { key: 'open', label: 'مفتوح', num: true, sum: true },
    { key: 'quoted', label: 'قيمة مفتوحة', num: true, sum: true }, { key: 'won', label: 'مُرسى', num: true, sum: true }, { key: 'won_val', label: 'قيمة المُرسى', num: true, sum: true }], rows: Object.values(byEng), sortKey: 'total', sortDesc: true });
  grid($('#d-due'), { cols: rfqCols().slice(0, 9), rows: due, onRow: r => openRfq(r.id), footer: false });
  if (can.sales()) $('#d-new').onclick = () => newRfq();
}

// ======================================================================
//  RFQ register
// ======================================================================
function rfqCols() {
  const td = today();
  return [
    { key: 'pcode', label: 'رقم المشروع', f: r => `<b class="ltr">${esc(r.pcode || '')}</b>` },
    { key: 'created_by_name', label: 'أنشأه (السيلز)', f: r => esc(r.created_by_name || '') },
    { key: 'client_name', label: 'العميل' },
    { key: 'project_name', label: 'المشروع' },
    { key: 'location', label: 'الموقع' },
    { key: 'engineer', label: 'المهندس' },
    { key: 'scope', label: 'النطاق' },
    { key: 'received_date', label: 'تاريخ الاستلام', f: r => `<span class="num">${esc(r.received_date || '')}</span>` },
    { key: 'due_date', label: 'موعد التسليم', f: r => `<span class="num ${r.due_date && r.due_date < td && OPEN_ST.includes(r.status) ? 'neg' : ''}">${esc(r.due_date || '')}</span>` },
    { key: 'status', label: 'الحالة', f: r => stPill(r.status) },
    { key: 'last_rev', label: 'آخر Rev', f: r => r.last_rev == null ? '' : `<span class="ltr">Rev${String(r.last_rev).padStart(2, '0')}</span>` },
    { key: 'last_total', label: 'قيمة آخر عرض SAR', num: true, sum: true },
    { key: 'est_weight_kg', label: 'الوزن t', num: true, sum: true, v: r => nz(r.est_weight_kg) / 1000, f: r => `<span class="num">${fmt(nz(r.est_weight_kg) / 1000, 2)}</span>` }
  ];
}

async function pageRfqs() {
  const all = await fetchAll(() => S.sb.from('v_rfqs').select('*').order('id', { ascending: false }));
  const engs = [...new Set(all.map(r => r.engineer).filter(Boolean))].sort(), by = [...new Set(all.map(r => r.created_by_name).filter(Boolean))].sort();
  $('#page').innerHTML = `<div class="page-head"><h1>الأوردرات</h1><div class="grow"></div>
      ${can.sales() ? '<button class="btn green" id="r-new">+ New order</button>' : ''}<button class="btn ghost" id="r-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>الحالة</label><select id="f-st"><option value="open">المفتوحة</option><option value="">الكل</option>${Object.entries(RFQ_ST).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div><label>المهندس</label><select id="f-eng"><option value="">الكل</option>${engs.map(e => `<option>${esc(e)}</option>`).join('')}</select></div>
      <div><label>أنشأه</label><select id="f-ser"><option value="">الكل</option><option value="__me">أوردراتي أنا</option>${by.map(s => `<option>${esc(s)}</option>`).join('')}</select></div>
      <div><label>بحث (رقم المشروع، عميل، مشروع، موقع)</label><input type="search" id="f-q"></div>
    </div><div id="r-grid"></div>`;
  if (S._rfqSt != null) { $('#f-st').value = S._rfqSt; S._rfqSt = null; }   // round 10: from the dashboard "By status"
  const cols = rfqCols();
  const g = grid($('#r-grid'), { cols, rows: [], onRow: r => openRfq(r.id) });
  let cur = [];
  const filter = () => {
    const st = $('#f-st').value, en = $('#f-eng').value, se = $('#f-ser').value, q = $('#f-q').value.trim().toLowerCase();
    cur = all.filter(r => (!st || (st === 'open' ? OPEN_ST.includes(r.status) : r.status === st)) && (!en || r.engineer === en) && (!se || (se === '__me' ? r.created_by === S.user.id : r.created_by_name === se)) &&
      (!q || [r.pcode, r.created_by_name, r.client_name, r.project_name, r.location, r.notes].some(v => String(v ?? '').toLowerCase().includes(q))));
    g.set(cur);
  };
  ['f-st', 'f-eng', 'f-ser'].forEach(id => $('#' + id).onchange = filter); $('#f-q').oninput = filter;
  $('#r-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.key === 'status' ? r => RFQ_ST[r.status] : c.v })), 'RFQs');
  if (can.sales()) $('#r-new').onclick = () => newRfq();
  filter();
}

function rfqFields(r = {}) {
  const engs = datalist('dl-eng', [...new Set((S._engs || []).concat(r.engineer ? [r.engineer] : []))]);
  return `<div class="form-grid">
    <div class="field span2"><label>العميل *</label><div style="display:flex;gap:6px"><select id="q-client" style="flex:1">${clientOptions(r.client_id)}</select><button class="btn ghost sm" type="button" id="q-newc">+ عميل</button></div></div>
    <div class="field span2"><label>اسم المشروع *</label><input id="q-proj" value="${esc(r.project_name || '')}"></div>
    <div class="field"><label>الموقع *</label><input id="q-loc" value="${esc(r.location || '')}"></div>
    <div class="field"><label>المهندس</label><input id="q-eng" list="dl-eng" value="${esc(r.engineer || '')}"></div>
    <div class="field"><label>النطاق</label><input id="q-scope" list="dl-scope" value="${esc(r.scope || '')}"></div>
    <div class="field"><label>تاريخ الاستلام</label><input type="date" id="q-rec" value="${esc(r.received_date || today())}"></div>
    <div class="field"><label>موعد تسليم العرض</label><input type="date" id="q-due" value="${esc(r.due_date || '')}"></div>
    <div class="field"><label>المصدر (إيميل، واتساب، مناقصة…)</label><input id="q-src" value="${esc(r.source || '')}"></div>
    <div class="field span2"><label>رابط فولدر المشروع (Drive)</label><input id="q-link" class="ltr" value="${esc(r.drive_link || '')}"></div>
    <div class="field span2"><label>ملاحظات</label><input id="q-notes" value="${esc(r.notes || '')}"></div>
  </div>${engs}${datalist('dl-scope', SCOPES)}`;
}
function readRfqFields(el) {
  const v = id => $('#' + id, el).value.trim() || null;
  return { client_id: v('q-client') ? Number(v('q-client')) : null, project_name: v('q-proj'), location: v('q-loc'), engineer: v('q-eng'), scope: v('q-scope'),
    received_date: v('q-rec'), due_date: v('q-due'), source: v('q-src'), drive_link: v('q-link'), notes: v('q-notes') };
}
function wireNewClient(el) {
  $('#q-newc', el).onclick = () => editClient(null, async (c) => { await reloadClients(); $('#q-client', el).innerHTML = clientOptions(c.id); });
}

async function newRfq() { return editCharter(null); }

// ======================================================================
//  RFQ workspace
// ======================================================================
async function openRfq(id, tab = 'info') {
  const fromEng = S.page === 'estim'; S.page = fromEng ? 'estim' : 'rfqs'; buildNav();
  const [{ data: r, error }, blds, lines, quotes] = await Promise.all([
    S.sb.from('v_rfqs').select('*').eq('id', id).single(),
    fetchAll(() => S.sb.from('est_buildings').select('*').eq('rfq_id', id).order('sort').order('id')),
    fetchAll(() => S.sb.from('est_lines').select('*').eq('rfq_id', id).order('sort').order('id')),
    fetchAll(() => S.sb.from('quotations').select('*').eq('rfq_id', id).order('rev', { ascending: false }))
  ]);
  if (error) return fail(error);
  const adm = can.admin(), salesOnly = S.profile.role === 'sales';
  S.curRfq = { id: r.id, pcode: r.pcode, project_name: r.project_name }; if (typeof aiDraw === 'function' && $('#ai-chat') && !$('#ai-chat').classList.contains('hidden')) aiDraw();
  const inSales = !fromEng;   // opened from the Sales module: no estimation, released quotations only (note 5)
  if (inSales && ['est', 'old'].includes(tab)) tab = 'info';
  $('#page').innerHTML = `<div class="page-head">
      <span class="link" id="w-back">→ ${fromEng ? 'الاستيميشن والكوتيشن' : 'الأوردرات'}</span>
      <h1 class="ltr pcode-big">${esc(r.pcode || '')}</h1><h1>— ${esc(r.project_name || '')}</h1>
      <div class="grow"></div>
      <span>${stPill(r.status)}</span>
      ${adm ? `<select id="w-st" class="btn ghost" style="padding:6px" title="تغيير الحالة يدوياً (المدير)">${Object.entries(RFQ_ST).map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v}</option>`).join('')}</select>` : ''}
    </div>
    <div class="muted" style="margin:-8px 0 8px">${L('أنشأه', 'Created by')}: <b>${esc(r.created_by_name || '—')}</b> — ${esc(r.client_name || '')} — ${esc(r.location || '')} ${r.engineer ? '— م. ' + esc(r.engineer) : ''} ${r.due_date ? '— التسليم: <span class="ltr">' + esc(r.due_date) + '</span>' : ''}</div>
    <div class="flowbar">${flowSteps(r.status)}<div class="grow"></div>${flowActions(r)}</div>
    ${inSales && ['new', 'estimating', 'hold'].includes(r.status) ? `<div class="msg wait">⏳ ${r.status === 'new' ? L('الأوردر اتبعت للاستيميشن — في انتظار مهندس التسعير يستلمه', 'Sent to Estimation — waiting for the estimator') : r.status === 'hold' ? L('الأوردر معلّق', 'On hold') : L('جاري التسعير عند الاستيميشن — هيوصلك العرض PDF أول ما يتصدر', 'Being priced by Estimation — you will get the PDF when it is released')}</div>` : ''}
    <div class="tabs"><a data-t="info">Project Charter</a><a data-t="files">Folders</a>${inSales ? '<a data-t="quotes">Quotation</a>' : `<a data-t="est">Estimation</a>${lines.length ? '<a data-t="old">بنود قديمة</a>' : ''}<a data-t="quotes">Quotation</a>`}<a data-t="tl">History</a></div>
    ${fromEng ? '<div id="w-cb"></div>' : ''}
    <div id="w-body"></div>`;
  $('#w-back').onclick = () => go(fromEng ? 'estim' : 'rfqs');
  if (adm) $('#w-st').onchange = async e => { const { error } = await S.sb.from('rfqs').update({ status: e.target.value }).eq('id', id); if (error) return fail(error); toast('تم تغيير الحالة'); openRfq(id, tab); };
  wireFlow(r);
  if (fromEng) clientBanner($('#w-cb'), r).catch(() => {});
  const show = t => {
    tab = t; $$('.tabs a').forEach(a => a.classList.toggle('active', a.dataset.t === t));
    const B = $('#w-body');
    const safe = p => Promise.resolve(p).catch(e => { fail(e); B.innerHTML = `<div class="empty">${esc(e.message || e)}</div>`; });
    if (t === 'info') { if (r.charter?.buildings) { B.innerHTML = `<div class="card">${can.sales() ? '<div style="text-align:end"><button class="btn ghost" id="i-edch">تعديل الـ Charter</button></div>' : ''}${charterView(r)}</div>`;
        const e = $('#i-edch', B); if (e) e.onclick = () => editCharter(r); } else tabInfo(B, r); }
    if (t === 'files') safe(typeof rfqFolders === 'function' ? rfqFolders(B, r, inSales && can.sales()) : filesPanel(B, r.pcode, { canUpload: inSales && can.sales() }));
    if (t === 'est') safe(renderEstimation(B, r, blds));
    if (t === 'old') tabEstimation(B, r, blds, lines);
    if (t === 'quotes') safe(inSales ? tabReleasedQuotes(B, r) : tabWordQuotes(B, r, blds, quotes));
    if (t === 'tl') safe(timeline(B, r.pcode));
  };
  $$('.tabs a').forEach(a => a.onclick = () => show(a.dataset.t));
  show(tab);
}
const FLOW_STEPS = [['new', 'أوردر'], ['estimating', 'تسعير'], ['quote_ready', 'العرض جاهز'], ['quoted', 'اتبعت للعميل'], ['client_approved', 'موافقة العميل'], ['contract_review', 'اعتماد العقد'], ['won', 'مشروع']];
function flowSteps(st) {
  const idx = { revised: 3 }[st] ?? FLOW_STEPS.findIndex(x => x[0] === st);
  return `<div class="steps">${FLOW_STEPS.map(([k, l], i) => `<span class="step ${i < idx ? 'done' : i === idx ? 'cur' : ''}">${l}</span>`).join('<span class="arr">›</span>')}</div>`;
}

function tabInfo(B, r) {
  const ed = can.sales();
  B.innerHTML = `<div class="card">${rfqFields(r)}</div>
    <div style="margin-top:12px;display:flex;gap:8px">${ed ? '<button class="btn green" id="i-save">حفظ</button>' : ''}<div class="grow"></div>
    ${ed ? '<button class="btn red" id="i-del">حذف طلب التسعير</button>' : ''}</div>`;
  if (!ed) { $$('input,select', B).forEach(i => i.disabled = true); $('#q-newc', B).remove(); return; }
  wireNewClient(B);
  $('#i-save', B).onclick = async () => {
    const d = readRfqFields(B);
    if (!d.client_id || !d.project_name || !d.location) return toast('العميل واسم المشروع والموقع مطلوبين', true);
    const { error } = await S.sb.from('rfqs').update(d).eq('id', r.id); if (error) return fail(error);
    toast('تم الحفظ'); openRfq(r.id, 'info');
  };
  $('#i-del', B).onclick = async () => {
    if (!(await confirmBox(`حذف ${(r.pcode || r.job_no)} بكل الاستيميشن وعروض الأسعار؟`))) return;
    const { error } = await S.sb.from('rfqs').delete().eq('id', r.id); if (error) return fail(error.code === '23503' ? 'لا يمكن الحذف: الطلب مرتبط بمشروع' : error);
    // round 10: the order's files go with it (the number is never used again)
    try { const pc = r.pcode || r.job_no; for (const f of ['rfq', 'estimation', 'quotation', 'contract', 'project']) { const { data } = await PF().list(`${pc}/${f}`, { limit: 1000 }); const ps = (data || []).filter(x => x.id).map(x => `${pc}/${f}/${x.name}`); if (ps.length) await PF().remove(ps); }
      await S.sb.from('project_files').delete().eq('pcode', pc); } catch (e) { console.warn(e); }
    toast('تم الحذف'); go('rfqs');
  };
}

// ---------- buildings (RAFCO building description table) ----------
const BLD_FIELDS = [
  ['name', 'اسم المبنى *', 'Building'], ['frame_type', 'نوع الفريم', 'Frame Type'], ['width', 'العرض m', 'Width (m)'], ['length', 'الطول m', 'Length (m)'],
  ['spans', 'البحور (Spans)', 'Spans'], ['bay_spacing', 'تباعد البايات', 'Bay Spacing'], ['eave_height', 'ارتفاع الإيف m', 'Eave Height (m)'],
  ['roof_slope', 'ميل السقف', 'Roof Slope'], ['dead_load', 'الحمل الميت', 'Dead Load'], ['live_load', 'الحمل الحي', 'Live Load'],
  ['collateral', 'الحمل الإضافي', 'Collateral Load'], ['wind_speed', 'سرعة الرياح', 'Wind Speed'], ['crane', 'الأوناش', 'Crane'],
  ['side_walls', 'الحوائط الجانبية', 'Side Walls'], ['end_walls', 'الحوائط الطرفية', 'End Walls'], ['notes', 'ملاحظات', 'Notes']];
const FRAME_TYPES = ['Clear Span', 'Multi Span', 'Single Slope', 'Multi Gable', 'Lean-to', 'Canopy', 'Mezzanine'];

function tabBuildings(B, r, blds) {
  const ed = can.sales();
  B.innerHTML = `${ed ? '<div style="margin-bottom:10px"><button class="btn green" id="b-add">+ مبنى</button></div>' : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr>${BLD_FIELDS.slice(0, 15).map(f => `<th>${f[1].replace(' *', '')}</th>`).join('')}</tr></thead>
    <tbody>${blds.length ? blds.map((b, i) => `<tr data-i="${i}">${BLD_FIELDS.slice(0, 15).map(f => `<td>${esc(b[f[0]] ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="15" class="empty">لا توجد مباني — أضف مبنى لوصف المبنى في عرض السعر</td></tr>`}</tbody></table></div>`;
  $$('tbody tr[data-i]', B).forEach(tr => tr.onclick = () => ed && editBuilding(r, blds[Number(tr.dataset.i)]));
  if (ed) $('#b-add', B).onclick = () => editBuilding(r, { name: 'B0' + (blds.length + 1), frame_type: 'Clear Span', sort: blds.length });
}
function editBuilding(r, b) {
  const m = modal({ title: b.id ? 'تعديل مبنى' : 'مبنى جديد', wide: true,
    body: `<div class="form-grid">${BLD_FIELDS.map(([k, l]) => `<div class="field ${k === 'notes' ? 'span2' : ''}"><label>${l}</label><input data-k="${k}" ${k === 'frame_type' ? 'list="dl-ft"' : ''} value="${esc(b[k] ?? '')}"></div>`).join('')}</div>${datalist('dl-ft', FRAME_TYPES)}`,
    foot: `<button class="btn green" id="b-save">حفظ</button><div class="grow"></div>${b.id ? '<button class="btn red" id="b-del">حذف</button>' : ''}` });
  $('#b-save', m.el).onclick = async () => {
    const d = { rfq_id: r.id, sort: b.sort ?? 0 };
    for (const [k] of BLD_FIELDS) { const v = $(`[data-k="${k}"]`, m.el).value.trim(); d[k] = v === '' ? null : v; }
    for (const k of ['width', 'length', 'eave_height']) if (d[k] != null) { if (isNaN(Number(d[k]))) return toast('العرض والطول والارتفاع أرقام', true); d[k] = Number(d[k]); }
    if (!d.name) return toast('اكتب اسم المبنى', true);
    const { error } = b.id ? await S.sb.from('est_buildings').update(d).eq('id', b.id) : await S.sb.from('est_buildings').insert(d);
    if (error) return fail(error); m.close(); openRfq(r.id, 'bld');
  };
  if (b.id) $('#b-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف المبنى؟ بنود الاستيميشن بتاعته هتفضل بدون مبنى'))) return;
    const { error } = await S.sb.from('est_buildings').delete().eq('id', b.id); if (error) return fail(error); m.close(); openRfq(r.id, 'bld');
  };
}

// ---------- estimation sheet ----------
function stdLines(b) {
  const W = nz(b.width), L = nz(b.length), H = nz(b.eave_height);
  const roof = Math.round(W * L * 1.01), walls = Math.round(2 * (W + L) * H);
  return [
    ['Main Frame', 'Main frames (built-up tapered sections)', 't', 0], ['Secondary Members', 'Purlins & girts (Z/C, galvanized)', 't', 0],
    ['Bracing & Misc.', 'Bracing, flange braces, sag rods & misc.', 't', 0], ['Anchor Bolts', 'Anchor bolts', 'LS', 1],
    ['Roof Sheeting', 'Roof sheeting', 'm2', roof], ['Wall Sheeting', 'Wall sheeting', 'm2', walls], ['Trims & Flashings', 'Trims, flashings, gutters & downspouts', 'LS', 1],
    ['Accessories', 'Doors, skylights & accessories', 'LS', 1], ['Design & Drawings', 'Design, approval & shop drawings', 'LS', 1],
    ['Erection', 'Erection', 't', 0], ['Transportation', 'Transportation to site', 'LS', 1]
  ].map(([category, description, unit, qty]) => ({ building_id: b.id, category, description, unit, qty, weight_kg: null, unit_cost: 0, markup_pct: 15 }));
}

function tabEstimation(B, r, blds, lines) {
  const ed = can.sales();
  let rows = lines.map(l => ({ ...l }));
  let dirty = false;
  const area = blds.reduce((a, b) => a + nz(b.width) * nz(b.length), 0);
  const bOpts = sel => '<option value="">—</option>' + blds.map(b => `<option value="${b.id}" ${String(b.id) === String(sel) ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
  function kpis() {
    const tw = rows.reduce((a, l) => a + nz(l.weight_kg), 0), tc = rows.reduce((a, l) => a + nz(l.qty) * nz(l.unit_cost), 0), tp = rows.reduce((a, l) => a + lineAmount(l), 0);
    $('#e-kpi').innerHTML = `<div class="kpi"><div class="v">${fmt(tw / 1000, 2)} t</div><div class="l">إجمالي الوزن</div></div>
        <div class="kpi"><div class="v">${money(tc)}</div><div class="l">التكلفة SAR</div></div>
        <div class="kpi"><div class="v pos">${money(tp)}</div><div class="l">سعر البيع SAR (بدون ضريبة)</div></div>
        <div class="kpi"><div class="v">${tp ? fmt((tp - tc) * 100 / tp, 1) : 0}%</div><div class="l">هامش الربح</div></div>
        <div class="kpi"><div class="v">${tw ? fmt(tp / (tw / 1000), 0) : '—'}</div><div class="l">سعر الطن SAR</div></div>
        <div class="kpi"><div class="v">${area ? fmt(tp / area, 0) : '—'}</div><div class="l">سعر المتر المربع SAR (${fmt(area, 0)} m²)</div></div>`;
  }
  function draw() {
    B.innerHTML = `<div class="kpis" id="e-kpi"></div>
      ${ed ? `<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap"><button class="btn green" id="e-save">حفظ الاستيميشن</button><button class="btn ghost" id="e-add">+ بند</button>
        <select id="e-stdb" class="btn ghost" style="padding:6px">${blds.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select><button class="btn ghost" id="e-std" ${blds.length ? '' : 'disabled title="أضف مبنى أولاً"'}>+ بنود قياسية للمبنى</button>
        <span class="muted" id="e-dirty"></span>
        <div class="grow"></div><button class="btn ghost" id="e-xl">تصدير Excel</button><button class="btn ghost" id="e-imp">استيراد من Excel</button></div>` : ''}
      <div class="tbl-wrap" style="max-height:calc(100vh - 380px)"><table class="lines est"><thead><tr>
        <th style="width:90px">المبنى</th><th style="width:150px">البند</th><th>الوصف</th><th style="width:66px">الوحدة</th><th style="width:80px">الكمية</th><th style="width:90px">الوزن kg</th>
        <th style="width:100px">تكلفة الوحدة</th><th style="width:70px">ربح %</th><th style="width:100px">سعر الوحدة</th><th style="width:120px">الإجمالي SAR</th><th style="width:24px"></th></tr></thead>
        <tbody>${rows.map((l, i) => `<tr data-i="${i}">
          <td><select data-f="building_id">${bOpts(l.building_id)}</select></td>
          <td><input data-f="category" class="ltr" list="dl-cat" value="${esc(l.category || '')}"></td>
          <td><input data-f="description" class="ltr" value="${esc(l.description || '')}"></td>
          <td><input data-f="unit" class="ltr" list="dl-unit" value="${esc(l.unit || '')}"></td>
          <td><input data-f="qty" class="ltr" value="${esc(l.qty ?? '')}"></td>
          <td><input data-f="weight_kg" class="ltr" value="${esc(l.weight_kg ?? '')}"></td>
          <td><input data-f="unit_cost" class="ltr" value="${esc(l.unit_cost ?? '')}"></td>
          <td><input data-f="markup_pct" class="ltr" value="${esc(l.markup_pct ?? '')}"></td>
          <td class="num" data-o="up">${money(lineUnitPrice(l))}</td>
          <td class="num" data-o="amt"><b>${money(lineAmount(l))}</b></td>
          <td>${ed ? '<span class="del-line">✕</span>' : ''}</td></tr>`).join('') || `<tr><td colspan="11" class="empty">لا توجد بنود — أضف مبنى ثم "بنود قياسية للمبنى"</td></tr>`}
        </tbody></table></div>${datalist('dl-cat', CATS)}${datalist('dl-unit', UNITS)}
      <div class="muted" style="margin-top:6px;font-size:12px">الوزن = وزن البند كله بالكيلو (للطن وسعر الطن). سعر الوحدة = التكلفة × (1 + الربح%). الأسعار بدون ضريبة.</div>`;
    kpis();
    if (!ed) { $$('input,select', B).forEach(i => i.disabled = true); return; }
    $$('tbody tr[data-i]', B).forEach(tr => {
      const l = rows[Number(tr.dataset.i)];
      $$('[data-f]', tr).forEach(inp => inp.addEventListener('input', () => {
        const f = inp.dataset.f, v = inp.value.trim();
        l[f] = ['qty', 'weight_kg', 'unit_cost', 'markup_pct'].includes(f) ? (v === '' ? null : Number(v)) : f === 'building_id' ? (v ? Number(v) : null) : v;
        if (['qty', 'unit_cost', 'markup_pct'].includes(f)) { $('[data-o="up"]', tr).textContent = money(lineUnitPrice(l)); $('[data-o="amt"]', tr).innerHTML = `<b>${money(lineAmount(l))}</b>`; }
        dirty = true; $('#e-dirty').textContent = '● تعديلات غير محفوظة'; kpis();
      }));
      $('.del-line', tr).onclick = () => { rows.splice(Number(tr.dataset.i), 1); dirty = true; draw(); $('#e-dirty').textContent = '● تعديلات غير محفوظة'; };
    });
    $('#e-add').onclick = () => { rows.push({ building_id: blds[0]?.id ?? null, category: '', description: '', unit: 't', qty: 0, unit_cost: 0, markup_pct: 15 }); dirty = true; draw(); };
    $('#e-std').onclick = () => { const b = blds.find(x => String(x.id) === $('#e-stdb').value); if (b) { rows.push(...stdLines(b)); dirty = true; draw(); } };
    $('#e-save').onclick = save;
    const XL = [{ key: 'building', label: 'Building' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' },
      { key: 'qty', label: 'Qty' }, { key: 'weight_kg', label: 'Weight kg' }, { key: 'unit_cost', label: 'Unit Cost' }, { key: 'markup_pct', label: 'Markup %' }];
    $('#e-xl').onclick = () => exportXlsx(rows.map(l => ({ ...l, building: blds.find(b => b.id === l.building_id)?.name || '' })), XL.concat([{ key: 'amt', label: 'Amount', x: lineAmount }]), 'Estimation_' + (r.pcode || r.job_no));
    $('#e-imp').onclick = () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.xls,.csv';
      inp.onchange = async () => {
        const wb = XLSX.read(await inp.files[0].arrayBuffer());
        const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        const add = data.map(x => ({ building_id: blds.find(b => b.name === String(x.Building ?? '').trim())?.id ?? null, category: x.Category || '', description: x.Description || '',
          unit: x.Unit || '', qty: nz(x.Qty), weight_kg: x['Weight kg'] == null ? null : nz(x['Weight kg']), unit_cost: nz(x['Unit Cost']), markup_pct: nz(x['Markup %']) })).filter(x => x.description || x.category);
        if (!add.length) return toast('الملف لازم يكون بنفس أعمدة "تصدير Excel"', true);
        rows.push(...add); dirty = true; draw(); toast(`تم إضافة ${add.length} بند — اضغط حفظ`);
      };
      inp.click();
    };
  }
  async function save() {
    if (rows.some(l => ['qty', 'weight_kg', 'unit_cost', 'markup_pct'].some(k => l[k] != null && isNaN(l[k])))) return toast('يوجد رقم غير صحيح', true);
    $('#e-save').disabled = true;
    try {
      const { error: e1 } = await S.sb.from('est_lines').delete().eq('rfq_id', r.id); if (e1) throw e1;
      const ins = rows.map((l, i) => ({ rfq_id: r.id, building_id: l.building_id ?? null, sort: i, category: l.category || null, description: l.description || null, unit: l.unit || null,
        qty: nz(l.qty), weight_kg: l.weight_kg == null ? null : nz(l.weight_kg), unit_cost: nz(l.unit_cost), markup_pct: nz(l.markup_pct) }));
      if (ins.length) { const { error: e2 } = await S.sb.from('est_lines').insert(ins); if (e2) throw e2; }
      if (r.status === 'new') await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id);
      dirty = false; toast('تم حفظ الاستيميشن'); openRfq(r.id, 'old');
    } catch (e) { fail(e); $('#e-save').disabled = false; }
  }
  draw();
}

// ---------- quotations ----------
const DEF_TERMS = {
  validity_days: 15,
  payment_terms: '',
  supply_duration: '',
  erection_duration: '',
  delivery_terms: 'Delivered to site',
  finishing: '',
  scope_incl: 'Design, supply of materials as per the price schedule above.',
  exclusions: 'Civil and foundation works, anchor bolts setting, electrical and mechanical works, fire protection, permits, and any item not clearly mentioned above.',
  vat_pct: 15, discount: 0
};

function tabQuotes(B, r, blds, lines, quotes) {
  const ed = can.sales();
  B.innerHTML = `${ed ? `<div style="margin-bottom:10px"><button class="btn green" id="qn">+ إصدار عرض سعر ${quotes.length ? 'Rev' + String(quotes[0].rev + 1).padStart(2, '0') : 'Rev00'}</button>
      <span class="muted">العرض بياخد بنود الاستيميشن ووصف المباني الحالية وقت الإصدار.</span></div>` : ''}<div id="q-grid"></div>`;
  grid($('#q-grid', B), { footer: false, rows: quotes, onRow: q => quoteActions(r, q),
    cols: [{ key: 'rev', label: 'Rev', f: q => `<b class="ltr">Rev${String(q.rev).padStart(2, '0')}</b>` }, { key: 'quote_date', label: 'التاريخ', f: q => `<span class="num">${esc(q.quote_date)}</span>` },
      { key: 'attn', label: 'Attn' }, { key: 'subtotal', label: 'قبل الضريبة', num: true }, { key: 'total', label: 'الإجمالي شامل الضريبة', num: true },
      { key: 'status', label: 'الحالة', f: q => `<span class="pill ${q.status === 'accepted' ? 'in' : q.status === 'rejected' ? 'out' : 'gray'}">${Q_ST[q.status]}</span>` },
      { key: 'payment_terms', label: 'الدفع' }] });
  if (ed) $('#qn', B).onclick = () => newQuote(r, blds, lines, quotes[0]);
}

function newQuote(r, blds, lines, prev) {
  if (!lines.length) return toast('الاستيميشن فاضي — أضف البنود واحفظها الأول', true);
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const d = { ...DEF_TERMS, ...(prev ? Object.fromEntries(Object.keys(DEF_TERMS).concat(['attn', 'subject', 'notes']).map(k => [k, prev[k]])) : {}),
    subject: prev?.subject || `Quotation for ${r.project_name || ''}`, attn: prev?.attn ?? client.contact_person ?? '' };
  const rev = prev ? prev.rev + 1 : 0;
  const F = (k, l, opt = {}) => `<div class="field ${opt.span ? 'span2' : ''}"><label>${l}</label>${opt.area ? `<textarea data-k="${k}" rows="3" class="ltr">${esc(d[k] ?? '')}</textarea>` : `<input data-k="${k}" class="ltr" value="${esc(d[k] ?? '')}" ${opt.list ? `list="${opt.list}"` : ''}>`}</div>`;
  const m = modal({ wide: true, title: `عرض سعر ${(r.pcode || r.job_no)} — Rev${String(rev).padStart(2, '0')}`,
    body: `<div class="form-grid">
      ${F('attn', 'Attn')}${F('subject', 'Subject *', { span: true })}${F('validity_days', 'Validity (days) *')}
      ${F('payment_terms', 'Payment terms *', { span: true, list: 'dl-pay' })}${F('supply_duration', 'Supply duration *', { list: 'dl-dur' })}${F('erection_duration', 'Erection duration *', { list: 'dl-dur' })}
      ${F('delivery_terms', 'Delivery *')}${F('finishing', 'Steel finishing *', { span: true, list: 'dl-fin' })}
      ${F('scope_incl', 'Scope of supply', { span: true, area: true })}${F('exclusions', 'Exclusions', { span: true, area: true })}${F('notes', 'Notes', { span: true, area: true })}
      ${F('discount', 'Discount SAR')}${F('vat_pct', 'VAT %')}</div>
      ${datalist('dl-pay', ['30% advance, 60% upon delivery, 10% after erection', '30% advance, 70% before delivery', '50% advance, 50% before delivery', '100% before delivery'])}
      ${datalist('dl-dur', ['4 weeks from approval of drawings and advance payment', '6 weeks from approval of drawings and advance payment', '8 weeks from approval of drawings and advance payment', 'To be agreed'])}
      ${datalist('dl-fin', ['One coat primer (red oxide)', 'Primer + top coat (epoxy system)', 'Hot-dip galvanized', 'Primer + intermediate + top coat'])}
      <div class="muted" style="margin-top:8px">العميل: ${esc(client.name || '—')} — المشروع: ${esc(r.project_name || '')} — الموقع: ${esc(r.location || '')}. اللي مش معروف (زي مدة التوريد) اكتب "To be agreed".</div>`,
    foot: `<button class="btn green" id="qs">إصدار وحفظ PDF</button>` });
  $('#qs', m.el).onclick = async () => {
    const q = { rfq_id: r.id, rev, status: 'draft' };
    $$('[data-k]', m.el).forEach(i => { const v = i.value.trim(); q[i.dataset.k] = v === '' ? null : v; });
    q.validity_days = nz(q.validity_days); q.discount = nz(q.discount); q.vat_pct = q.vat_pct == null ? 15 : nz(q.vat_pct);
    const missing = [['subject', 'Subject'], ['payment_terms', 'Payment terms'], ['supply_duration', 'Supply duration'], ['erection_duration', 'Erection duration'], ['delivery_terms', 'Delivery'], ['finishing', 'Steel finishing']]
      .filter(([k]) => !q[k]).map(([, l]) => l);
    if (!q.validity_days) missing.push('Validity');
    if (!client.name) missing.push('Client'); if (!r.location) missing.push('Location');
    if (missing.length) return toast('مطلوب قبل الإصدار: ' + missing.join('، '), true);
    q.lines = lines.filter(l => Math.abs(lineAmount(l)) > 0.004).map(l => ({ building: blds.find(b => b.id === l.building_id)?.name || '', category: l.category, description: l.description, unit: l.unit, qty: nz(l.qty), weight_kg: l.weight_kg, unit_price: lineUnitPrice(l), amount: lineAmount(l) }));
    q.buildings = blds.map(b => Object.fromEntries(BLD_FIELDS.map(([k]) => [k, b[k]])));
    q.subtotal = q.lines.reduce((a, l) => a + l.amount, 0) - q.discount;
    q.total = q.subtotal * (1 + q.vat_pct / 100);
    const { data, error } = await S.sb.from('quotations').insert(q).select().single();
    if (error) return fail(error);
    if (prev) await S.sb.from('quotations').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', rev).in('status', ['draft', 'sent']);
    await S.sb.from('rfqs').update({ status: rev ? 'revised' : 'quoted' }).eq('id', r.id);
    m.close(); await quotePdf(r, client, data); openRfq(r.id, 'quotes');
  };
}

function quoteActions(r, q) {
  const ed = can.sales();
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const m = modal({ title: `${(r.pcode || r.job_no)} Rev${String(q.rev).padStart(2, '0')} — ${Q_ST[q.status]}`,
    body: `<div>الإجمالي: <b class="num">${money(q.total)} SAR</b> (قبل الضريبة ${money(q.subtotal)})</div>`,
    foot: `<button class="btn" id="qa-pdf">حفظ PDF</button>${ed ? `<button class="btn ghost" data-s="sent">مُرسل</button><button class="btn green" data-s="accepted">مقبول</button><button class="btn red" data-s="rejected">مرفوض</button>` : ''}
      <div class="grow"></div>${ed ? '<button class="btn ghost" id="qa-del">حذف</button>' : ''}` });
  $('#qa-pdf', m.el).onclick = () => quotePdf(r, client, q);
  if (!ed) return;
  $$('[data-s]', m.el).forEach(b => b.onclick = async () => {
    const st = b.dataset.s;
    const { error } = await S.sb.from('quotations').update({ status: st }).eq('id', q.id); if (error) return fail(error);
    if (st === 'rejected') await S.sb.from('rfqs').update({ status: 'lost' }).eq('id', r.id);
    m.close(); toast('تم'); if (st === 'accepted') return winRfq({ ...r }, [{ ...q, status: 'accepted' }]); openRfq(r.id, 'quotes');
  });
  $('#qa-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف هذا العرض؟'))) return;
    const { error } = await S.sb.from('quotations').delete().eq('id', q.id); if (error) return fail(error); m.close(); openRfq(r.id, 'quotes');
  };
}

// won → create the project (same job number) so the store and later modules use it
async function winRfq(r, quotes) {
  const q = quotes.find(x => x.status === 'accepted') || quotes[0];
  const m = modal({ title: `ترسية ${(r.pcode || r.job_no)} وتحويله لمشروع`,
    body: `<div class="form-grid"><div class="field"><label>رقم المشروع</label><input id="w-no" class="ltr" value="${esc((r.pcode || r.job_no))}"></div>
      <div class="field span2"><label>اسم المشروع</label><input id="w-name" value="${esc(r.project_name || '')}"></div>
      <div class="field"><label>قيمة العقد SAR (شامل الضريبة)</label><input id="w-val" class="ltr" value="${esc(q?.total != null ? Math.round(q.total * 100) / 100 : '')}"></div></div>
      <p class="muted">هيتعمل المشروع في قائمة المشاريع (ويظهر في المخزن وطلبات الشراء)، وحالة الطلب تبقى "تمت الترسية".</p>`,
    foot: `<button class="btn green" id="w-ok">تحويل لمشروع</button>` });
  $('#w-ok', m.el).onclick = async () => {
    const no = $('#w-no', m.el).value.trim(), name = $('#w-name', m.el).value.trim(), val = $('#w-val', m.el).value.trim();
    if (!no || !name) return toast('الرقم والاسم مطلوبين', true);
    const row = { project_no: no, name, client_id: r.client_id, rfq_id: r.id, contract_value: val === '' ? null : nz(val) };
    let { error } = await S.sb.from('projects').insert(row);
    if (error && error.code === '23505') ({ error } = await S.sb.from('projects').update(row).eq('project_no', no));
    if (error) return fail(error);
    await S.sb.from('rfqs').update({ status: 'won' }).eq('id', r.id);
    if (q && q.status !== 'accepted') await S.sb.from('quotations').update({ status: 'accepted' }).eq('id', q.id);
    await loadMaster(); m.close(); toast(`تم إنشاء المشروع ${no}`); openRfq(r.id, 'quotes');
  };
}

// ---------- quotation PDF (English, RAFCO letterhead) ----------
async function quotePdf(r, client, q) {
  const revs = 'Rev' + String(q.rev).padStart(2, '0');
  const e = v => esc(v ?? '');
  const blds = q.buildings || [];
  const lines = q.lines || [];
  const bTable = blds.length ? `<h3>1. Building Description</h3><table class="qt"><thead><tr><th>Parameter</th>${blds.map(b => `<th>${e(b.name)}</th>`).join('')}</tr></thead><tbody>
    ${BLD_FIELDS.slice(1).filter(([k]) => blds.some(b => b[k] != null && b[k] !== '')).map(([k, , en]) => `<tr><td class="lbl">${en}</td>${blds.map(b => `<td>${e(b[k])}</td>`).join('')}</tr>`).join('')}
    </tbody></table>` : '';
  const vat = q.subtotal * nz(q.vat_pct) / 100;
  const n = blds.length ? 2 : 1;
  const qhtml = `<div class="pg-flow">
    <div class="qmeta"><div><b>To:</b> ${e(client.name)}${client.address ? '<br>' + e(client.address) : ''}${client.vat_no ? '<br>VAT No.: ' + e(client.vat_no) : ''}${q.attn ? '<br><b>Attn:</b> ' + e(q.attn) : ''}</div>
      <div><b>Quotation No.:</b> RAFCO-Q-${e((r.pcode || r.job_no))}-${revs}<br><b>Date:</b> ${e(q.quote_date)}<br><b>Project:</b> ${e(r.project_name)}<br><b>Location:</b> ${e(r.location)}</div></div>
    <div class="qsub"><b>Subject:</b> ${e(q.subject)}</div>
    <p>Dear Sir,<br>With reference to your inquiry, we are pleased to submit our offer as follows:</p>
    ${bTable}
    <h3>${n}. Price Schedule</h3>
    <table class="qt"><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Price (SAR)</th><th>Amount (SAR)</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${l.building ? '<b>' + e(l.building) + '</b> – ' : ''}${e(l.description || l.category)}</td><td class="r">${fmt(l.qty, 2)}</td><td>${e(l.unit)}</td><td class="r">${money(l.unit_price)}</td><td class="r">${money(l.amount)}</td></tr>`).join('')}
    </tbody><tfoot>
      ${nz(q.discount) ? `<tr><td colspan="5" class="r">Discount</td><td class="r">- ${money(q.discount)}</td></tr>` : ''}
      <tr><td colspan="5" class="r">Total before VAT</td><td class="r">${money(q.subtotal)}</td></tr>
      <tr><td colspan="5" class="r">VAT ${fmt(q.vat_pct)}%</td><td class="r">${money(vat)}</td></tr>
      <tr class="tot"><td colspan="5" class="r">Grand Total (SAR)</td><td class="r">${money(q.total)}</td></tr></tfoot></table>
    <h3>${n + 1}. Commercial Terms</h3>
    <table class="qt terms"><tbody>
      <tr><td class="lbl">Payment Terms</td><td>${e(q.payment_terms)}</td></tr>
      <tr><td class="lbl">Supply Duration</td><td>${e(q.supply_duration)}</td></tr>
      <tr><td class="lbl">Erection Duration</td><td>${e(q.erection_duration)}</td></tr>
      <tr><td class="lbl">Delivery</td><td>${e(q.delivery_terms)}</td></tr>
      <tr><td class="lbl">Steel Finishing</td><td>${e(q.finishing)}</td></tr>
      <tr><td class="lbl">Validity</td><td>${e(q.validity_days)} days from the date of this quotation</td></tr>
      ${q.scope_incl ? `<tr><td class="lbl">Scope of Supply</td><td>${e(q.scope_incl).replace(/\n/g, '<br>')}</td></tr>` : ''}
      ${q.exclusions ? `<tr><td class="lbl">Exclusions</td><td>${e(q.exclusions).replace(/\n/g, '<br>')}</td></tr>` : ''}
      ${q.notes ? `<tr><td class="lbl">Notes</td><td>${e(q.notes).replace(/\n/g, '<br>')}</td></tr>` : ''}
    </tbody></table>
    <p>We hope our offer meets your requirements and look forward to your valued order.</p>
    <div class="qsign">Best Regards,<br><br><b>Eng. Amro Abdelmottalie</b><br>CEO – RAFCO Factory Company For Metal Industries</div>
  </div>`;
  const safe = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60);
  const name = `RAFCO_Quotation_${(r.pcode || r.job_no)}_${safe(r.project_name)}_${revs}.pdf`;
  await printPages(qhtml, name);
}

// ======================================================================
//  Clients
// ======================================================================
const CLIENT_FIELDS = [['name', 'اسم العميل (English) *'], ['name_ar', 'اسم العميل بالعربي'], ['vat_no', 'الرقم الضريبي'], ['cr_no', 'السجل التجاري'], ['city', 'المدينة'],
  ['address', 'العنوان'], ['contact_person', 'الشخص المسؤول (Attn)'], ['phone', 'الجوال'], ['email', 'الإيميل'], ['notes', 'ملاحظات']];
async function pageClients() {
  await reloadClients();
  const rfqs = await fetchAll(() => S.sb.from('v_rfqs').select('client_id,status,last_total'));
  const stats = {}; rfqs.forEach(x => { const s = stats[x.client_id] = stats[x.client_id] || { n: 0, won: 0, won_val: 0 }; s.n++; if (x.status === 'won') { s.won++; s.won_val += nz(x.last_total); } });
  const rows = S.clients.map(c => ({ ...c, ...(stats[c.id] || { n: 0, won: 0, won_val: 0 }) }));
  $('#page').innerHTML = `<div class="page-head"><h1>العملاء</h1><div class="grow"></div>${can.sales() ? '<button class="btn green" id="c-new">+ عميل</button>' : ''}<button class="btn ghost" id="c-xl">تصدير Excel</button></div>
    <div class="filters"><div><label>بحث</label><input type="search" id="c-q"></div></div><div id="c-grid"></div>`;
  const cols = [{ key: 'name', label: 'العميل' }, { key: 'name_ar', label: 'بالعربي' }, { key: 'city', label: 'المدينة' }, { key: 'contact_person', label: 'المسؤول' },
    { key: 'phone', label: 'الجوال', f: c => `<span class="ltr">${esc(c.phone || '')}</span>` }, { key: 'email', label: 'الإيميل', f: c => `<span class="ltr">${esc(c.email || '')}</span>` },
    { key: 'vat_no', label: 'الرقم الضريبي' }, { key: 'n', label: 'طلبات تسعير', num: true, sum: true }, { key: 'won', label: 'مُرسى', num: true, sum: true }, { key: 'won_val', label: 'قيمة المُرسى', num: true, sum: true }];
  const g = grid($('#c-grid'), { cols, rows, onRow: c => can.sales() && editClient(c, () => go('clients')), sortKey: 'name' });
  $('#c-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); g.set(rows.filter(c => [c.name, c.name_ar, c.contact_person, c.city, c.phone].some(v => String(v ?? '').toLowerCase().includes(q)))); };
  $('#c-xl').onclick = () => exportXlsx(rows, cols, 'Clients');
  if (can.sales()) $('#c-new').onclick = () => editClient(null, () => go('clients'));
}
function editClient(c, after) {
  const m = modal({ title: c ? 'تعديل عميل' : 'عميل جديد', wide: true,
    body: `<div class="form-grid">${CLIENT_FIELDS.map(([k, l]) => `<div class="field ${['address', 'notes'].includes(k) ? 'span2' : ''}"><label>${l}</label><input data-k="${k}" value="${esc(c?.[k] ?? '')}"></div>`).join('')}</div>`,
    foot: `<button class="btn green" id="c-save">حفظ</button><div class="grow"></div>${c && can.admin() ? '<button class="btn red" id="c-del">حذف</button>' : ''}` });
  $('#c-save', m.el).onclick = async () => {
    const d = {}; CLIENT_FIELDS.forEach(([k]) => { const v = $(`[data-k="${k}"]`, m.el).value.trim(); d[k] = v || null; });
    if (!d.name) return toast('اكتب اسم العميل', true);
    const res = c ? await S.sb.from('clients').update(d).eq('id', c.id).select().single() : await S.sb.from('clients').insert(d).select().single();
    if (res.error) return fail(res.error);
    m.close(); toast('تم الحفظ'); after && after(res.data);
  };
  if (c && can.admin()) $('#c-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف العميل؟'))) return;
    const { error } = await S.sb.from('clients').delete().eq('id', c.id); if (error) return fail(error.code === '23503' ? 'لا يمكن الحذف: العميل له طلبات تسعير' : error);
    m.close(); go('clients');
  };
}

