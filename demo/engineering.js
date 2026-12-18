/* RAFCO ERP — Engineering: design log & detailing log (same columns as the Excel logs) */
'use strict';

const ST_GREEN = ['DONE', 'ORDERED', 'SUBMITTED (APPROVED)', 'FINISHED', 'APPROVED'];
const ST_AMBER = ['IN PROGRESS', 'INPROGRESS', 'SUBMITTED (WAIT APPROVAL)', 'SUBMITTED'];
const ST_RED = ['HOLD', 'NOT YET', 'REJECTED'];
const stCls = v => { const s = String(v || '').toUpperCase().trim(); return ST_GREEN.includes(s) ? 'in' : ST_AMBER.includes(s) ? 'ret' : ST_RED.includes(s) ? 'out' : 'gray'; };
const stCell = v => v ? `<span class="pill ${stCls(v)}">${esc(v)}</span>` : '';
const dCell = v => `<span class="num">${esc(v || '')}</span>`;
can.eng = () => ['engineering', 'admin'].includes(S.profile?.role);

const DESIGN_ST = ['INPROGRESS', 'SUBMITTED (WAIT APPROVAL)', 'SUBMITTED (APPROVED)', 'HOLD', 'CANCELLED'];
const ORDER_ST = ['ORDERED', 'NOT YET', 'NO NEED'];
const SHOP_ST = ['NO NEED', 'SUBMITTED (WAIT APPROVAL)', 'SUBMITTED (APPROVED)'];
const DET_ST = ['DONE', 'IN PROGRESS', 'ORDERED', 'NOT YET', 'HOLD', 'NOT REQ.'];

const LOGS = {
  design: {
    table: 'design_log', title: 'سجل التصميم', file: 'Design_Log',
    fields: [
      ['project_no', 'رقم المشروع', 'proj'], ['project_name', 'اسم المشروع', 'text'], ['awarded_date', 'تاريخ الترسية', 'date'], ['item', 'البند', 'text'],
      ['designer', 'المصمم', 'person'], ['status', 'حالة التصميم', DESIGN_ST], ['start_date', 'تاريخ البدء', 'date'], ['end_date', 'تاريخ الانتهاء المخطط', 'date'],
      ['approval_date', 'تاريخ الاعتماد', 'date'], ['anchors_order', 'طلب الأنكور', ORDER_ST], ['material_order', 'طلب المواد', ORDER_ST],
      ['shop_dwg', 'شوب دروينج للاعتماد', SHOP_ST], ['shop_dwg_date', 'تاريخ الشوب دروينج', 'date'], ['expected_hours', 'الساعات المتوقعة', 'num'],
      ['actual_hours', 'الساعات الفعلية', 'num'], ['est_weight', 'الوزن التقديري t', 'num'], ['actual_weight', 'الوزن الفعلي t', 'num'], ['notes', 'ملاحظات', 'text']],
    person: 'designer', done: r => ['SUBMITTED (APPROVED)', 'CANCELLED'].includes(r.status), due: 'end_date', statusKey: 'status'
  },
  detailing: {
    table: 'detailing_log', title: 'سجل الديتيلنج', file: 'Detailing_Log',
    fields: [
      ['project_no', 'رقم المشروع', 'proj'], ['project_name', 'اسم المشروع', 'text'], ['item', 'البند', 'text'], ['tekla_model', 'موديل تكلا', DET_ST],
      ['ga_pkg', 'باكدج GA', DET_ST], ['anchor_pkg', 'باكدج الأنكور', DET_ST], ['fab_pkg', 'باكدج التصنيع', DET_ST], ['erection_pkg', 'باكدج التركيب', DET_ST],
      ['mat_order', 'طلب المواد', DET_ST], ['bolt_order', 'طلب المسامير', DET_ST], ['painting_order', 'طلب الدهان', DET_ST], ['sheeting_order', 'طلب الصاج والإكسسوارات', DET_ST],
      ['deck_order', 'طلب الميتال ديك', DET_ST], ['detailer', 'الديتيلر', 'person'], ['checker', 'المراجع', 'person2'], ['design_approval_date', 'تاريخ اعتماد التصميم', 'date'],
      ['start_date', 'تاريخ البدء', 'date'], ['expected_end', 'الانتهاء المتوقع', 'date'], ['end_date', 'تاريخ الانتهاء', 'date'], ['notes', 'ملاحظات', 'text']],
    person: 'detailer', done: r => !!r.end_date, due: 'expected_end', statusKey: 'fab_pkg'
  }
};

Object.assign(PAGES, {
  design: { t: 'التصميم', ico: '✎', r: () => pageLog('design'), g: 'eng' },
  detailing: { t: 'الديتيلنج', ico: '▤', r: () => pageLog('detailing'), g: 'eng' }
});
MODULES.eng.roles = ['engineering', 'sales'];
delete PAGES.m_eng;

async function pageLog(kind) {
  const L0 = LOGS[kind];
  const all = await fetchAll(() => S.sb.from(L0.table).select('*').order('id'));
  const people = [...new Set(all.map(r => r[L0.person]).filter(Boolean))].sort();
  const td = today();
  const overdue = r => !L0.done(r) && r[L0.due] && r[L0.due] < td;
  $('#page').innerHTML = `<div class="page-head"><h1>${L0.title}</h1><div class="grow"></div>${can.eng() ? '<button class="btn green" id="lg-new">+ بند جديد</button>' : ''}<button class="btn ghost" id="lg-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>المشروع</label><select id="lg-proj"><option value="">كل المشاريع</option>${[...new Map(all.map(r => [r.project_no, r.project_name])).entries()].filter(([k]) => k).map(([k, v]) => `<option value="${esc(k)}">${esc(k)} — ${esc(v || '')}</option>`).join('')}</select></div>
      <div><label>${kind === 'design' ? 'المصمم' : 'الديتيلر'}</label><select id="lg-per"><option value="">الكل</option>${people.map(p => `<option>${esc(p)}</option>`).join('')}</select></div>
      <div><label>الحالة</label><select id="lg-st"><option value="open">الجاري (غير منتهي)</option><option value="late">متأخر</option><option value="">الكل</option></select></div>
      <div><label>بحث</label><input type="search" id="lg-q"></div>
    </div><div class="kpis" id="lg-kpi"></div><div id="lg-grid"></div>`;
  const cols = [{ key: 'id', label: '#', num: true }].concat(L0.fields.map(([k, l, t]) => ({
    key: k, label: l, num: t === 'num',
    f: Array.isArray(t) ? r => stCell(r[k]) : t === 'date' ? r => `<span class="num ${k === L0.due && overdue(r) ? 'neg' : ''}">${esc(r[k] || '')}</span>` : t === 'num' ? null : k === 'notes' ? r => `<span style="white-space:normal">${esc(r[k] || '')}</span>` : k === 'project_no' ? r => `<span class="ltr">${esc(r[k] || '')}</span>` : null
  })));
  cols.forEach(c => { if (!c.f) delete c.f; });
  const g = grid($('#lg-grid'), { cols, rows: [], onRow: r => can.eng() ? editLog(kind, r, people) : null, footer: false, pageSize: 500 });
  let cur = [];
  const filter = () => {
    const pj = $('#lg-proj').value, pe = $('#lg-per').value, st = $('#lg-st').value, q = $('#lg-q').value.trim().toLowerCase();
    cur = all.filter(r => (!pj || r.project_no === pj) && (!pe || r[L0.person] === pe) && (!st || (st === 'open' ? !L0.done(r) : overdue(r))) &&
      (!q || Object.values(r).some(v => String(v ?? '').toLowerCase().includes(q))));
    g.set(cur);
    const load = {}; all.filter(r => !L0.done(r)).forEach(r => { const k = r[L0.person] || '—'; load[k] = (load[k] || 0) + 1; });
    $('#lg-kpi').innerHTML = `<div class="kpi"><div class="v">${all.filter(r => !L0.done(r)).length}</div><div class="l">بنود جارية</div></div>
      <div class="kpi"><div class="v neg">${all.filter(overdue).length}</div><div class="l">متأخرة عن الموعد</div></div>
      ${kind === 'design' ? `<div class="kpi"><div class="v">${all.filter(r => r.status === 'SUBMITTED (WAIT APPROVAL)').length}</div><div class="l">في انتظار اعتماد الاستشاري</div></div>
        <div class="kpi"><div class="v">${all.filter(r => r.material_order === 'NOT YET' && r.status === 'SUBMITTED (APPROVED)').length}</div><div class="l">معتمد ولم يُطلب الحديد</div></div>`
      : `<div class="kpi"><div class="v">${all.filter(r => r.mat_order === 'NOT YET').length}</div><div class="l">لم يُطلب الحديد</div></div>
        <div class="kpi"><div class="v">${all.filter(r => r.fab_pkg && r.fab_pkg !== 'DONE' && r.fab_pkg !== 'NOT REQ.').length}</div><div class="l">باكدج التصنيع لم ينتهي</div></div>`}
      <div class="kpi"><div class="v" style="font-size:13px">${Object.entries(load).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)}: ${v}`).join(' — ') || '—'}</div><div class="l">الشغل الجاري لكل مهندس</div></div>`;
  };
  ['lg-proj', 'lg-per', 'lg-st'].forEach(id => $('#' + id).onchange = filter); $('#lg-q').oninput = filter;
  $('#lg-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ key: c.key, label: c.label })), L0.file);
  if (can.eng()) $('#lg-new').onclick = () => editLog(kind, null, people);
  filter();
}

function editLog(kind, r, people) {
  const L0 = LOGS[kind];
  const v = r || {};
  const input = ([k, l, t]) => {
    const val = v[k] ?? '';
    if (Array.isArray(t)) return `<select data-k="${k}"><option value=""></option>${t.concat(val && !t.includes(val) ? [val] : []).map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (t === 'date') return `<input type="date" data-k="${k}" value="${esc(val)}">`;
    if (t === 'num') return `<input data-k="${k}" class="ltr" value="${esc(val)}">`;
    if (t === 'proj') return `<input data-k="${k}" class="ltr" list="dl-lgp" value="${esc(val)}">`;
    if (t === 'person' || t === 'person2') return `<input data-k="${k}" list="dl-lgpe" value="${esc(val)}">`;
    return `<input data-k="${k}" value="${esc(val)}">`;
  };
  const m = modal({ wide: true, title: r ? `${L0.title} — ${r.project_no || ''} ${r.item || ''}` : `${L0.title} — بند جديد`,
    body: `<div class="form-grid">${L0.fields.map(f => `<div class="field ${['notes', 'project_name', 'item'].includes(f[0]) ? 'span2' : ''}"><label>${f[1]}</label>${input(f)}</div>`).join('')}</div>
      ${datalist('dl-lgp', S.projects.map(p => p.project_no))}${datalist('dl-lgpe', people)}`,
    foot: `<button class="btn green" id="lg-save">حفظ</button><div class="grow"></div>${r && can.admin() ? '<button class="btn red" id="lg-del">حذف</button>' : ''}` });
  const pn = $('[data-k="project_no"]', m.el);
  pn.addEventListener('change', () => { const p = S.projects.find(x => x.project_no === pn.value.trim()); const nm = $('[data-k="project_name"]', m.el); if (p && !nm.value) nm.value = p.name; });
  $('#lg-save', m.el).onclick = async () => {
    const d = {};
    for (const [k, , t] of L0.fields) { const x = $(`[data-k="${k}"]`, m.el).value.trim(); d[k] = x === '' ? null : t === 'num' ? Number(x) : x; if (t === 'num' && x !== '' && isNaN(Number(x))) return toast('رقم غير صحيح', true); }
    if (!d.project_no || !d.item) return toast('رقم المشروع والبند مطلوبين', true);
    const { error } = r ? await S.sb.from(L0.table).update(d).eq('id', r.id) : await S.sb.from(L0.table).insert(d);
    if (error) return fail(error); m.close(); toast('تم الحفظ'); go(kind);
  };
  if (r && can.admin()) $('#lg-del', m.el).onclick = async () => { if (!(await confirmBox('حذف البند؟'))) return; const { error } = await S.sb.from(L0.table).delete().eq('id', r.id); if (error) return fail(error); m.close(); go(kind); };
}
