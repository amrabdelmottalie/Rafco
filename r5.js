/* RAFCO ERP 2.1 — round 5: project cards (note 1), PM sees every piece (2), shipping approvals each in its own module with
   alerts (3, 5), stage cancel / N/A (4), store vehicle proposal with a length summary (6, 7), fleet vehicles + drivers with their
   papers → delivery notes per vehicle → installation (8, 11), drivers registry (9), expiry alerts + company documents (10). */
'use strict';

// ======================================================================
//  shared helpers
// ======================================================================
const fabDone = i => FAB_ST.every(([k]) => i[k] === 'yes' || i[k] === 'na');
const fabLeft = i => FAB_ST.filter(([k]) => !(i[k] === 'yes' || i[k] === 'na')).map(([, en, ar]) => L(ar, en));
YNH.na = ['gray', '🚫 N/A'];
VTYPES.truck = L('نقل (لوري)', 'Truck (lorry)'); VTYPES.half = L('نص نقل', 'Half truck'); VTYPES.pickup = L('ربع نقل (بيك أب)', 'Pickup (quarter)'); VTYPES.car = L('عربية خاصة', 'Private car');
const SHIP_VT = ['trailer', 'truck', 'half', 'pickup', 'car'];
const LEN_BANDS = [[12000, 1e9, L('أكتر من 12 م', 'over 12 m')], [10000, 12000, L('من 10 لـ 12 م', '10 – 12 m')], [6000, 10000, L('من 6 لـ 10 م', '6 – 10 m')], [3000, 6000, L('من 3 لـ 6 م', '3 – 6 m')], [0, 3000, L('أقل من 3 م', 'under 3 m')]];
const nowIso = () => new Date().toISOString();
const localIso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const dtL = v => v ? localIso(new Date(v)).replace('T', ' ') : '';
async function refFiles(table, id) {
  const rows = await fetchAll(() => S.sb.from('project_files').select('*').eq('ref_table', table).eq('ref_id', id).order('id')).catch(() => []);
  if (table === 'vehicles') rows.push(...(await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', -id).in('kind', ['registration', 'insurance'])).catch(() => [])));
  return rows;
}
async function putRefFiles(table, id, kind, files, area = 'FLEET', folder = 'fleet') {
  if (!files || !files.length) return 0;
  await attachFiles(area, folder, [...files], { ref_table: table, ref_id: id, kind }); return files.length;
}
Object.assign(KIND_AR, { registration: L('الاستمارة', 'Registration'), insurance: L('التأمين', 'Insurance'), vehicle_photo: L('صورة العربية', 'Vehicle photo'), iqama: L('الإقامة', 'Iqama'),
  licence: L('الرخصة', 'Licence'), company_doc: L('المستند', 'Document') });
const hasKind = (rows, k) => rows.some(r => r.kind === k);

// ======================================================================
//  Note 1 — projects as cards everywhere you pick a project
// ======================================================================
// note 14: progress on every card — fabrication in Fabrication, erection in Installation, both elsewhere
function cardPct(p) {
  const g = PAGES[S.page]?.g, f = p.fabPct, i = p.instPct; if (f == null && i == null) return '';
  const row = (lbl, v) => `<div class="pc-pr"><span>${lbl}</span><div class="pc-bar"><i style="width:${Math.min(100, Math.max(0, v || 0))}%"></i></div><b class="num">${fmt(v || 0, 0)}%</b></div>`;
  if (g === 'fab') return row(L('التصنيع', 'Fabrication'), f);
  if (g === 'inst') return row(L('التركيب', 'Erection'), i);
  return row(L('تصنيع', 'Fab.'), f) + row(L('تركيب', 'Erect.'), i);
}
function projCardHtml(p, active) {
  return `<div class="pcard ${active ? 'active' : ''}" data-pc="${esc(p.code)}"><div class="pc-no ltr">${esc(p.code)}</div><div class="pc-nm">${esc(p.name || pname(p.code) || '')}</div>
    ${p.extra ? `<div class="pc-x">${p.extra}</div>` : ''}${p.pct != null ? `<div class="pc-x">${pbar(p.pct, 120)}</div>` : ''}${cardPct(p)}</div>`;
}
pickProject = async function (el, rowsFn, onPick, sel) {
  const list = await rowsFn(); if (!el || !el.isConnected) return;
  if (typeof projPctMap === 'function' && list.length) { try { const pm = await projPctMap(list.map(p => p.code)); list.forEach(p => { const x = pm[p.code]; if (x) { p.fabPct = x.fab; p.instPct = x.inst; } }); } catch (e) { console.warn(e); } }
  el.innerHTML = `${list.length > 8 ? `<div class="filters"><div><input type="search" id="pk-q" placeholder="${L('بحث برقم أو اسم المشروع', 'Search project no. or name')}"></div></div>` : ''}<div class="pcards" id="pk-c"></div><div id="pk-body"></div>`;
  const box = $('#pk-c', el), body = $('#pk-body', el);
  const draw = (q = '') => { q = q.trim().toLowerCase();
    const rows = list.filter(p => !q || String(p.code).toLowerCase().includes(q) || String(p.name || pname(p.code) || '').toLowerCase().includes(q));
    box.innerHTML = rows.map(p => projCardHtml(p, p.code === S._pick)).join('') || `<div class="empty">${L('لا يوجد مشاريع', 'No projects')}</div>`;
    $$('[data-pc]', box).forEach(c => c.onclick = () => { S._pick = c.dataset.pc; $$('[data-pc]', box).forEach(x => x.classList.toggle('active', x === c)); onPick(c.dataset.pc, body);
      if (window.innerWidth < 800) setTimeout(() => body.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300); }); };
  draw(); if ($('#pk-q', el)) $('#pk-q', el).oninput = e => draw(e.target.value);
  if (sel && list.some(p => p.code === sel)) onPick(sel, body);
};
// PM projects: cards with every stage's progress (table still one click away)
{ const tablePm = pagePmProjects;
  pagePmProjects = async function () {
    if (S._pmView === 'table') { await tablePm(); const h = $('#page .page-head'); if (h) { h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pm-v">▦ ${L('مربعات', 'Cards')}</button>`); $('#pm-v').onclick = () => { S._pmView = 'cards'; go(S.page); }; } return; }
    const [ps, os] = await Promise.all([fetchAll(() => S.sb.from('v_projects').select('*').order('created_at', { ascending: false })), fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status,progress').neq('status', 'cancelled'))]);
    const rows = ps.filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
    $('#page').innerHTML = `<div class="page-head"><h1>${L('المشاريع', 'Projects')}</h1><div class="grow"></div><button class="btn ghost" id="pm-v">📋 ${L('جدول', 'Table')}</button></div>
      ${rows.length > 8 ? `<div class="filters"><div><input type="search" id="pm-q" placeholder="${L('بحث برقم أو اسم المشروع أو العميل', 'Search project, name or client')}"></div></div>` : ''}<div class="pcards big" id="pm-c"></div>`;
    $('#pm-v').onclick = () => { S._pmView = 'table'; go(S.page); };
    const draw = (q = '') => { q = q.trim().toLowerCase();
      $('#pm-c').innerHTML = rows.filter(p => !q || [p.project_no, p.name, p.client_name].some(x => String(x || '').toLowerCase().includes(q))).map(p => {
        const ch = Object.keys(STAGES).map(s => { const o = os.filter(x => x.project_no === p.project_no && x.stage === s).pop();
          return o ? `<span class="pill ${OCLS[o.status]}" title="${esc(OST[o.status])}">${esc(L(STAGES[s].ar, STAGES[s].en))} ${fmt(o.progress || 0, 0)}%</span>` : ''; }).join(' ');
        return `<div class="pcard" data-pc="${esc(p.project_no)}"><div class="pc-no ltr">${esc(p.project_no)}</div><div class="pc-nm">${esc(p.name || '')}</div>
          <div class="pc-x">${esc(p.client_name || '')}${p.pm_name ? ' — ' + esc(p.pm_name) : ''}</div><div class="pc-st">${ch || `<span class="pill ret">${L('بانتظار أوامر', 'Awaiting orders')}</span>`}</div></div>`; }).join('') || `<div class="empty">${L('لا يوجد مشاريع', 'No projects')}</div>`;
      $$('[data-pc]', $('#pm-c')).forEach(c => c.onclick = () => openProject(c.dataset.pc)); };
    draw(); if ($('#pm-q')) $('#pm-q').oninput = e => draw(e.target.value);
  };
  PAGES.pmprojects.r = () => pagePmProjects(); }
// QA projects as cards
pageQaProjects = async function () {
  const [ps, docs] = await Promise.all([fetchAll(() => S.sb.from('projects').select('project_no,name,qa_started_at,status').not('qa_started_at', 'is', null).order('project_no')).catch(() => []), fetchAll(() => S.sb.from('qa_docs').select('*')).catch(() => [])]);
  $('#page').innerHTML = `<div class="page-head"><h1>🧪 ${L('مشاريع الجودة QA/QC', 'QA / QC projects')}</h1></div><div id="qp-g"></div>`;
  await pickProject($('#qp-g'), async () => ps.map(p => { const l = Object.values(qaLast(docs.filter(d => d.project_no === p.project_no))).filter(d => d.status !== 'not_needed');
    return { code: p.project_no, name: p.name, extra: `${l.filter(d => ['A', 'B'].includes(d.status)).length}/${l.length} ${L('معتمد', 'approved')}` }; }), (code, el) => qaPanel(el, code), S._pick);
};

// ======================================================================
//  Note 4 — N/A stages; progress counts only the stages that apply
// ======================================================================
fabProgress = function (items) {
  const parts = items.filter(i => i.kind === 'part'), asm = items.filter(i => i.kind === 'assembly');
  const wp = parts.reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0), wc = parts.filter(i => i.cut).reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0);
  const wa = asm.reduce((a, i) => a + nz(i.weight_kg), 0);
  const st = {}; FAB_ST.forEach(([k]) => { const ap = asm.filter(i => i[k] !== 'na'), w = ap.reduce((a, i) => a + nz(i.weight_kg), 0);
    st[k] = w ? ap.filter(i => i[k] === 'yes').reduce((a, i) => a + nz(i.weight_kg), 0) / w * 100 : (asm.length ? 100 : 0); });
  const asmDone = wa ? asm.reduce((a, i) => { const ap = FAB_ST.filter(([k]) => i[k] !== 'na'); return a + nz(i.weight_kg) * (ap.length ? ap.filter(([k]) => i[k] === 'yes').length / ap.length : 1); }, 0) / wa : 0;
  const cutPct = wp ? wc / wp * 100 : 0, total = (wp ? cutPct * 0.10 : 0) + asmDone * (wp ? 90 : 100);
  return { total, cutPct, st, wp, wa, ready: asm.filter(i => i.ready_ship).length, asm: asm.length, parts: parts.length, hold: asm.filter(i => FAB_ST.some(([k]) => i[k] === 'hold')).length,
    readyPct: wa ? asm.filter(i => i.ready_ship).reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0 };
};

// ======================================================================
//  Note 2 — the PM sees every piece: fabrication and installation, as recorded by those departments
// ======================================================================
const LOC_LBL = { factory: [L('في المصنع', 'In the factory'), 'gray'], store: [L('في المخزن — جاهز للشحن', 'In store — ready'), 'ret'], transit: [L('في الطريق', 'In transit'), 'ret'], site: [L('في الموقع', 'On site'), 'in'] };
async function pmInstItems(el, pno, f = 'all') {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).in('kind', ['assembly', 'sheet']).order('mark').order('piece_no')).catch(() => []);
  const loc = i => i.location || (i.ready_ship ? 'store' : 'factory');
  const F = { all: [L('الكل', 'All'), () => true], site: [L('في الموقع', 'On site'), i => loc(i) === 'site'], transit: [L('في الطريق', 'In transit'), i => loc(i) === 'transit'], store: [L('في المخزن', 'In store'), i => loc(i) === 'store'],
    factory: [L('لسه في المصنع', 'Still in the factory'), i => loc(i) === 'factory'], missing: [L('ناقصة', 'Missing'), i => i.received === 'missing'], done: [L('اتسلمت للعميل', 'Handed over'), i => i.st_handover === 'yes'] };
  const list = items.filter(F[f][1]);
  el.innerHTML = `<div class="tabs">${Object.entries(F).map(([k, [n, fn]]) => `<a data-pf="${k}" class="${k === f ? 'active' : ''}">${n} (${items.filter(fn).length})</a>`).join('')}</div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>${L('المكان', 'Where')}</th><th>${L('الاستلام', 'Received')}</th>
      ${INST_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${list.slice(0, 1500).map(i => { const l = LOC_LBL[loc(i)] || LOC_LBL.factory; return `<tr><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'assembly' ? '-' + (i.piece_no || 1) : ''}</td><td class="ltr">${esc(i.profile || i.description || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) || 1 : 1), 1)}</td>
      <td><span class="pill ${l[1]}">${l[0]}</span></td><td>${i.received === 'yes' ? ynh('yes') : i.received === 'missing' ? `<span class="pill out">✖ ${L('ناقصة', 'missing')}</span>` : ''}</td>${INST_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    ${list.length > 1500 ? `<p class="muted">${L('بيظهر أول 1500 — استخدم الفلاتر', 'First 1500 shown — use the filters')}</p>` : ''}${!list.length ? `<div class="empty">—</div>` : ''}`;
  $$('[data-pf]', el).forEach(a => a.onclick = () => pmInstItems(el, pno, a.dataset.pf));
}
{ const base = stageTab; stageTab = async function (B, p, t, o, prog, after) { await base(B, p, t, o, prog, after);
    if (t !== 'fabrication' && t !== 'installation') return;
    B.insertAdjacentHTML('beforeend', `<h3 class="sec">${t === 'fabrication' ? '🏭 ' + L('حالة كل قطعة في التصنيع — زي ما الإنتاج بيسجلها', 'Every piece in fabrication — as production records it') : '🏗 ' + L('حالة كل قطعة في الشحن والتركيب — زي ما التركيبات بتسجلها', 'Every piece in shipping and erection — as installation records it')}</h3><div id="pm-items" class="ro-view"></div>`);
    const el = $('#pm-items', B);
    try { if (t === 'fabrication') await fabProject(p.project_no, el); else await pmInstItems(el, p.project_no); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message || e)}</div>`; } }; }

// ======================================================================
//  Notes 3, 5–8, 11 — shipping: PM → production (fab module) → store (vehicle types, length summary) → fleet (vehicles + drivers + papers)
//  → delivery note per vehicle → installation receives
// ======================================================================
Object.assign(TR_ST, { requested: [L('مستني موافقة الإنتاج', 'Waiting for production'), 'gray'], prod_ok: [L('عند المخازن — مراجعة التحميلة والعربيات', 'With the store — load & vehicles'), 'ret'],
  store_ok: [L('عند الحركة — العربيات والسواقين', 'With fleet — vehicles & drivers'), 'ret'], fleet: [L('عند الحركة — العربية الإيجار وصلت', 'With fleet — rented vehicle arrived'), 'ret'],
  departed: [L('الدليفري نوت طلع — في الطريق للموقع', 'Delivery notes issued — on the way'), 'in'], delivered: [L('اتسلمت في الموقع', 'Received at site'), 'in'] });
Object.assign(NOTICE_GO, { fab_ship: 'fab_ship', store_ship: 'store_ship', fleet: 'fleet_trips', inst_ship: 'inst_work' });
Object.assign(NOTICE_MOD, { fab_ship: 'fab', store_ship: 'store', inst_ship: 'inst' });
const isProd = () => isCEO() || ME().role === 'fabrication' || isHead('fabrication'), isStore = () => isCEO() || ME().role === 'storekeeper', isFleet = () => isCEO() || ME().role === 'fleet', isInst = () => isCEO() || ME().role === 'installation';
const vplanTxt = t => (t.vehicle_plan || []).filter(x => x.n > 0).map(x => `${x.n} × ${VTYPES[x.vtype] || x.vtype}`).join(' + ') || (t.vtype ? VTYPES[t.vtype] : '');
function lenSummary(items) {
  const rows = LEN_BANDS.map(([a, b, n]) => { const its = items.filter(i => nz(i.length_mm) >= a && nz(i.length_mm) < b); return { n, c: its.length, w: its.reduce((s, i) => s + nz(i.weight_kg), 0), its }; }).filter(r => r.c);
  const longest = items.reduce((m, i) => nz(i.length_mm) > nz(m?.length_mm) ? i : m, null), heaviest = items.reduce((m, i) => nz(i.weight_kg) > nz(m?.weight_kg) ? i : m, null);
  return { rows, longest, heaviest, c: items.length, w: items.reduce((s, i) => s + nz(i.weight_kg), 0) };
}
function lenSummaryHtml(s, key = 'ls') {
  return `<div class="ls-top">${s.longest ? `<span>📏 ${L('أطول قطعة', 'Longest')}: <b class="ltr">${esc(s.longest.mark)}</b> <b class="num">${fmt(nz(s.longest.length_mm) / 1000, 2)} m</b></span>` : ''}
      ${s.heaviest ? `<span>⚖️ ${L('أتقل قطعة', 'Heaviest')}: <b class="ltr">${esc(s.heaviest.mark)}</b> <b class="num">${fmt(nz(s.heaviest.weight_kg), 0)} kg</b></span>` : ''}</div>
    <table class="grid ls"><thead><tr><th>${L('الطول', 'Length')}</th><th>${L('عدد القطع', 'Pieces')}</th><th>${L('الوزن', 'Weight')}</th><th></th></tr></thead><tbody>
    ${s.rows.map((r, i) => `<tr><td>${r.n}</td><td class="num">${fmt(r.c)}</td><td class="num">${fmt(r.w / 1000, 2)} t</td><td><span class="link" data-${key}="${i}">${L('القطع', 'pieces')}</span></td></tr>
      <tr class="ls-d hidden" id="${key}-d${i}"><td colspan="4"><div class="ltr muted">${[...new Map(r.its.map(x => [x.mark, x])).values()].map(x => `${esc(x.mark)} (${esc(x.profile || '')}, ${fmt(nz(x.length_mm) / 1000, 2)} m) ×${r.its.filter(y => y.mark === x.mark).length}`).join(' · ')}</div></td></tr>`).join('')}
    </tbody><tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(s.c)}</td><td class="num">${fmt(s.w / 1000, 2)} t</td><td></td></tr></tfoot></table>`;
}
const wireLen = (el, key = 'ls') => $$(`[data-${key}]`, el).forEach(a => a.onclick = () => $(`#${key}-d${a.dataset[key]}`, el).classList.toggle('hidden'));

openTrip = async function (id, after) {
  const [{ data: t }, tvs] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('trip_vehicles').select('*').eq('tr_id', id).order('seq')).catch(() => [])]);
  if (!t) return toast(L('الطلب مش موجود', 'Request not found'), true);
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', (t.item_ids || []).length ? t.item_ids : [0]).order('mark').order('piece_no')).catch(() => []);
  const s = lenSummary(items), st = TR_ST[t.status] || [t.status, 'gray'];
  const step = (ok, lbl, who, at) => `<div class="tl-s ${ok ? 'ok' : ''}"><b>${ok ? '✔' : '○'} ${lbl}</b>${who ? `<span>${esc(who)}</span>` : ''}${at ? `<span class="num muted">${esc(dtL(at))}</span>` : ''}</div>`;
  const m = modal({ wide: true, title: `🚚 ${t.tr_no || ''} — ${t.project_no} — ${st[0]}`, body: `
      <div class="tl-steps">${step(true, L('طلب مدير المشروع', 'PM request'), t.requested_by_name, t.created_at)}${step(!!t.prod_by_name, L('موافقة الإنتاج', 'Production OK'), t.prod_by_name, t.prod_at)}
        ${step(!!t.store_by_name, L('المخازن — التحميلة والعربيات', 'Store — load & vehicles'), t.store_by_name, t.store_at)}${step(!!t.issued_at, L('الحركة — العربيات والسواقين والدليفري نوت', 'Fleet — vehicles, drivers, DNs'), t.fleet_by_name, t.issued_at)}
        ${step(t.status === 'delivered', L('الاستلام في الموقع', 'Received at site'), '', t.delivered_at)}</div>
      <div class="form-grid ro"><div><label>${L('الوجهة', 'Destination')}</label>${esc(t.destination || '')}</div><div><label>${L('مطلوب يوصل', 'Needed on')}</label>${esc(t.needed_date || '')}</div>
        <div><label>${L('الكمية', 'Quantity')}</label>${fmt(items.length)} ${L('قطعة', 'pcs')} — <b class="num">${fmt(s.w / 1000, 3)} t</b></div><div><label>${L('العربيات المقترحة', 'Proposed vehicles')}</label>${esc(vplanTxt(t) || '—')}</div></div>
      ${t.notes ? `<p>📝 ${esc(t.notes)}</p>` : ''}${t.store_note ? `<p>📦 ${L('ملاحظة المخازن', 'Store note')}: ${esc(t.store_note)}</p>` : ''}
      <details ${t.status === 'prod_ok' ? 'open' : ''}><summary><b>📏 ${L('التحميلة حسب الطول', 'Load by length')}</b></summary>${lenSummaryHtml(s, 'tl')}</details>
      ${tvs.length ? `<h3 class="sec">🚛 ${L('العربيات', 'Vehicles')}</h3>${tvs.map(v => `<div class="veh-ro"><b>${v.seq}. ${esc(VTYPES[v.vtype] || v.vtype || '')} — ${esc(v.plate || '')}</b> ${v.rented ? `<span class="pill gray">${L('من برا', 'external')}</span>` : ''}
          <span>${esc(v.driver_name || '')} — ${L('إقامة', 'Iqama')} ${esc(v.iqama_no || '')} — ${L('رخصة', 'Licence')} ${esc(v.licence_no || '')}</span> <span class="muted">${fmt((v.item_ids || []).length)} ${L('قطعة', 'pcs')}</span>
          ${v.dn_id ? `<button class="btn ghost sm" data-dn="${v.dn_id}">🖨 ${L('الدليفري نوت', 'Delivery note')}</button>` : ''}</div>`).join('')}` : ''}
      <div id="tp-act"></div>`, foot: `${isCEO() ? ceoBtn('transport_requests', id) : ''}` });
  wireLen(m.el, 'tl');
  $$('[data-dn]', m.el).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.dn)).single(); if (dn) printDN(dn); });
  const A = $('#tp-act', m.el);
  const done = async (patch, ev, msg, who, kind) => { const { error } = await S.sb.from('transport_requests').update(patch).eq('id', id); if (error) return fail(error);
    if (ev) await logEvent({ pcode: t.project_no }, 'trip:' + ev, `${t.tr_no} ${msg || ''}`); if (who) await notify(who, `🚚 ${t.tr_no} ${t.project_no}: ${msg}`, { project_no: t.project_no, kind: kind || 'fleet', ref: id });
    m.close(); refreshInbox(); after ? after() : go(S.page); };
  // 1. production (in the fabrication module)
  if (t.status === 'requested' && isProd()) { A.innerHTML = `<div class="act-box"><b>${L('مطلوب موافقتك على شحن الكمية دي', 'Your approval is needed to ship this load')}</b><div><button class="btn green" id="tp-p">✔ ${L('موافقة الإنتاج', 'Production OK')}</button> <button class="btn red" id="tp-px">✖ ${L('رفض', 'Reject')}</button></div></div>`;
    $('#tp-p', A).onclick = () => done({ status: 'prod_ok', prod_by_name: myName(), prod_at: nowIso() }, 'prod_ok', L('الإنتاج وافق — مطلوب مراجعة التحميلة وتحديد العربيات', 'production OK — review the load and choose the vehicles'), 'storekeeper', 'store_ship');
    $('#tp-px', A).onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (n) done({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + n }, 'cancelled', L('الإنتاج رفض', 'production rejected') + ': ' + n, 'pm', 'pm'); }; }
  // 2. store (in the store module): length summary above, vehicle types + counts here
  if (t.status === 'prod_ok' && isStore()) {
    const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: nz(s.longest?.length_mm) > 9000 ? 'trailer' : 'truck', n: Math.max(1, Math.ceil(s.w / 25000)) }]).map(x => ({ ...x }));
    const draw = () => { $('#vp-rows', A).innerHTML = plan.map((x, i) => `<div class="vp-row"><select data-vp="${i}" data-k="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === x.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select>
        <input type="number" min="1" step="1" data-vp="${i}" data-k="n" value="${x.n}" style="width:80px"> <span class="del-line" data-vpx="${i}">✕</span></div>`).join('');
      $$('[data-vp]', A).forEach(e => e.onchange = e.oninput = () => { const x = plan[Number(e.dataset.vp)]; x[e.dataset.k] = e.dataset.k === 'n' ? Math.max(0, Math.round(nz(e.value))) : e.value; });
      $$('[data-vpx]', A).forEach(e => e.onclick = () => { plan.splice(Number(e.dataset.vpx), 1); draw(); }); };
    A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات اللي محتاجها من الحركة — النوع والعدد', 'Vehicles you need from fleet — type and number')}</b><div id="vp-rows"></div>
      <button class="btn ghost sm" id="vp-add">+ ${L('نوع تاني', 'Another type')}</button><div class="field"><label>${L('ملاحظة للحركة (اختياري)', 'Note for fleet (optional)')}</label><input id="vp-n" value="${esc(t.store_note || '')}"></div>
      <div><button class="btn green" id="vp-ok">✔ ${L('موافقة نهائية — ابعت لمدير الحركة', 'Final OK — send to fleet')}</button> <button class="btn red" id="vp-x">✖ ${L('رجّع للإنتاج', 'Return to production')}</button></div></div>`;
    draw(); $('#vp-add', A).onclick = () => { plan.push({ vtype: 'truck', n: 1 }); draw(); };
    $('#vp-ok', A).onclick = () => { const p = plan.filter(x => x.n > 0); if (!p.length) return toast(L('حدد نوع وعدد العربيات', 'Choose the vehicle types and numbers'), true);
      done({ status: 'store_ok', vehicle_plan: p, vtype: p[0].vtype, store_note: $('#vp-n', A).value.trim() || null, store_by_name: myName(), store_at: nowIso() }, 'store', `${L('مطلوب', 'needed')}: ${p.map(x => `${x.n} × ${VTYPES[x.vtype]}`).join(' + ')}`, 'fleet', 'fleet'); };
    $('#vp-x', A).onclick = async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (n) done({ status: 'requested', prod_by_name: null, prod_at: null, notes: (t.notes ? t.notes + ' — ' : '') + L('المخازن', 'Store') + ': ' + n }, 'store_back', n, ['fabrication', 'dept:fabrication'], 'fab_ship'); }; }
  // 3. fleet (in the fleet module): vehicles, drivers and their papers → delivery notes
  if (['store_ok', 'fleet'].includes(t.status) && isFleet()) await fleetForm(A, t, items, done, m);
  // 4. on the way: installation receives each delivery note
  if (t.status === 'departed' && isInst()) A.innerHTML = `<div class="act-box"><b>📥 ${L('الاستلام بيتسجل من الدليفري نوت — كل عربية لوحدها', 'Receive each vehicle from its delivery note')}</b>
      <div>${tvs.filter(v => v.dn_id).map(v => `<button class="btn green sm" data-rcv="${v.dn_id}">📥 ${esc(v.plate || '')}</button>`).join(' ')}</div></div>`;
  $$('[data-rcv]', A).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.rcv)).single(); if (dn?.status === 'received') return toast(L('اتستلم قبل كده', 'Already received')); m.close(); receiveDN(dn); });
};

async function fleetForm(A, t, items, done, m) {
  const [vs, drs] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').eq('active', true).order('code')).catch(() => []), fetchAll(() => S.sb.from('drivers').select('*').eq('active', true).order('name')).catch(() => [])]);
  const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: t.vtype || 'truck', n: 1 }]).flatMap(x => Array.from({ length: Math.max(1, x.n) }, () => x.vtype));
  const V = plan.map((vt, i) => ({ seq: i + 1, vtype: vt, src: 'own', vehicle_id: '', plate: t.rent && i === 0 ? (t.rent_vehicle || '') : '', make_model: '', reg_no: '', reg_expiry: '', driver: '', driver_name: t.rent && i === 0 ? (t.rent_driver || '') : '', phone: '', iqama_no: '', licence_no: '', licence_expiry: '', files: {} }));
  if (t.rent) V.forEach(v => { v.src = 'ext'; });
  // pieces grouped (same mark + length) → a vehicle each; largest first to the lightest vehicle
  const G = [...items.reduce((mp, i) => { const k = i.mark + '|' + Math.round(nz(i.length_mm)); const g = mp.get(k) || { mark: i.mark, profile: i.profile, len: nz(i.length_mm), ids: [], w: 0 }; g.ids.push(i.id); g.w += nz(i.weight_kg); return mp.set(k, g); }, new Map()).values()].sort((a, b) => b.len - a.len || b.w - a.w);
  const autoSplit = () => { const load = V.map(() => 0); G.forEach(g => { const j = load.indexOf(Math.min(...load)); g.v = j; load[j] += g.w; }); };
  autoSplit();
  const vfiles = {}; for (const v of vs) vfiles[v.id] = null;
  const dOk = d => !d.licence_expiry || d.licence_expiry >= today();
  const draw = () => {
    A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات والسواقين — البيانات دي بتنزل على الدليفري نوت', 'Vehicles and drivers — this goes on the delivery note')}</b>
      ${V.map((v, i) => `<div class="veh" data-vi="${i}"><div class="veh-h"><b>${L('عربية', 'Vehicle')} ${i + 1}</b> — ${VTYPES[v.vtype] || ''} <select data-f="src"><option value="own" ${v.src === 'own' ? 'selected' : ''}>${L('عربية الشركة', 'Company vehicle')}</option><option value="ext" ${v.src === 'ext' ? 'selected' : ''}>${L('عربية من برا (إيجار / مقاول)', 'External (rented / contractor)')}</option></select>
          ${V.length > 1 ? `<span class="del-line" data-vx="${i}">✕</span>` : ''}</div>
        <div class="form-grid">${v.src === 'own' ? `<div class="field span2"><label>${L('العربية', 'Vehicle')} *</label><select data-f="vehicle_id"><option value=""></option>${vs.map(x => `<option value="${x.id}" ${String(x.id) === String(v.vehicle_id) ? 'selected' : ''} ${x.status === 'repair' || x.status === 'stopped' ? 'disabled' : ''}>${esc(`${x.code || ''} ${x.plate} — ${VTYPES[x.vtype] || ''} — ${VST[x.status || 'available']?.[0] || ''}`)}${x.reg_expiry && x.reg_expiry < today() ? ' ⚠ ' + L('استمارة منتهية', 'registration expired') : ''}</option>`).join('')}</select></div>` : `
          <div class="field"><label>${L('النوع', 'Type')}</label><select data-f="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === v.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select></div><div class="field"><label>${L('رقم اللوحة', 'Plate')} *</label><input data-f="plate" value="${esc(v.plate)}"></div>
          <div class="field"><label>${L('الموديل', 'Make / model')}</label><input data-f="make_model" value="${esc(v.make_model)}"></div><div class="field"><label>${L('رقم الاستمارة', 'Registration no.')} *</label><input data-f="reg_no" value="${esc(v.reg_no)}"></div>
          <div class="field"><label>${L('انتهاء الاستمارة', 'Registration expiry')}</label><input type="date" data-f="reg_expiry" value="${esc(v.reg_expiry)}"></div>`}
          <div class="field"><label>${L('صورة الاستمارة', 'Registration copy')}${v.src === 'own' ? ` <span class="muted" data-hint="reg"></span>` : ' *'}</label><input type="file" accept="image/*,application/pdf" data-file="registration"></div>
          <div class="field"><label>${L('صورة العربية', 'Vehicle photo')}${v.src === 'own' ? ` <span class="muted" data-hint="photo"></span>` : ' *'}</label><input type="file" accept="image/*" data-file="vehicle_photo"></div>
          <div class="field span2"><label>${L('السواق', 'Driver')} *</label><select data-f="driver"><option value=""></option>${drs.map(d => `<option value="${d.id}" ${String(d.id) === String(v.driver) ? 'selected' : ''} ${dOk(d) ? '' : 'disabled'}>${esc(d.name)}${d.external ? ' — ' + L('من برا', 'external') : ''}${dOk(d) ? '' : ' — ⛔ ' + L('رخصة منتهية', 'licence expired')}</option>`).join('')}
            <option value="new" ${v.driver === 'new' ? 'selected' : ''}>+ ${L('سواق جديد (بيتسجل في سجل السواقين)', 'New driver (added to the drivers list)')}</option></select></div>
          ${v.driver === 'new' ? `<div class="field"><label>${L('اسم السواق', 'Driver name')} *</label><input data-f="driver_name" value="${esc(v.driver_name)}"></div><div class="field"><label>${L('الجوال', 'Mobile')}</label><input data-f="phone" value="${esc(v.phone)}"></div>
            <div class="field"><label>${L('رقم الإقامة / الهوية', 'Iqama / ID no.')} *</label><input data-f="iqama_no" value="${esc(v.iqama_no)}"></div><div class="field"><label>${L('رقم الرخصة', 'Licence no.')} *</label><input data-f="licence_no" value="${esc(v.licence_no)}"></div>
            <div class="field"><label>${L('انتهاء الرخصة', 'Licence expiry')} *</label><input type="date" data-f="licence_expiry" value="${esc(v.licence_expiry)}"></div>` : ''}
          <div class="field"><label>${L('صورة الإقامة', 'Iqama copy')}${v.driver === 'new' ? ' *' : ` <span class="muted" data-hint="iqama"></span>`}</label><input type="file" accept="image/*,application/pdf" data-file="iqama"></div>
          <div class="field"><label>${L('صورة الرخصة', 'Licence copy')}${v.driver === 'new' ? ' *' : ` <span class="muted" data-hint="licence"></span>`}</label><input type="file" accept="image/*,application/pdf" data-file="licence"></div></div>
        <div class="muted">${fmt(G.filter(g => g.v === i).reduce((a, g) => a + g.ids.length, 0))} ${L('قطعة', 'pcs')} — <b class="num">${fmt(G.filter(g => g.v === i).reduce((a, g) => a + g.w, 0) / 1000, 2)} t</b></div></div>`).join('')}
      <button class="btn ghost sm" id="fl-add">+ ${L('عربية كمان', 'Another vehicle')}</button>
      ${V.length > 1 ? `<details><summary><b>📦 ${L('توزيع القطع على العربيات', 'Pieces per vehicle')}</b> <span class="link" id="fl-auto">${L('توزيع أوتوماتيك بالوزن', 'auto by weight')}</span></summary>
        <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول m', 'Length m')}</th><th>${L('العدد', 'Pcs')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>${L('العربية', 'Vehicle')}</th></tr></thead><tbody>
        ${G.map((g, gi) => `<tr><td class="ltr"><b>${esc(g.mark)}</b></td><td class="ltr">${esc(g.profile || '')}</td><td class="num">${fmt(g.len / 1000, 2)}</td><td class="num">${g.ids.length}</td><td class="num">${fmt(g.w, 0)}</td>
          <td><select data-g="${gi}">${V.map((x, j) => `<option value="${j}" ${g.v === j ? 'selected' : ''}>${j + 1} — ${esc(VTYPES[x.vtype] || '')}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <div class="form-grid"><div class="field"><label>${L('ميعاد الحركة', 'Departure')}</label><input type="datetime-local" id="fl-dt" value="${esc(S._flDt || localIso(new Date(Date.now() + 36e5)))}"></div>
        <div class="field"><label>${L('الوصول المتوقع', 'ETA')}</label><input type="datetime-local" id="fl-eta" value="${esc(S._flEta || '')}"></div></div>
      <div><button class="btn green" id="fl-ok">✔ ${L('تأكيد — اطلع الدليفري نوت للتركيبات', 'Confirm — issue the delivery notes to installation')}</button> ${t.status === 'store_ok' && !t.rent ? `<button class="btn ghost" id="fl-rent">🚛 ${L('مفيش عربية — اطلب إيجار من المشتريات', 'No vehicle — request a rental')}</button>` : ''}</div></div>`;
    $$('.veh', A).forEach(box => { const v = V[Number(box.dataset.vi)];
      $$('[data-f]', box).forEach(e => e.onchange = async () => { v[e.dataset.f] = e.value; if (['src', 'driver', 'vehicle_id', 'vtype'].includes(e.dataset.f)) { keep(); draw(); } });
      $$('input[data-f]', box).forEach(e => e.oninput = () => { v[e.dataset.f] = e.value; });
      $$('[data-file]', box).forEach(e => { if (v.files[e.dataset.file]) { try { const dt = new DataTransfer(); [...v.files[e.dataset.file]].forEach(f => dt.items.add(f)); e.files = dt.files; } catch (x) {} } e.onchange = () => { v.files[e.dataset.file] = e.files; }; });
      hints(box, v); });
    $$('[data-vx]', A).forEach(e => e.onclick = () => { keep(); const j = Number(e.dataset.vx); V.splice(j, 1); G.forEach(g => { if (g.v === j) g.v = 0; else if (g.v > j) g.v--; }); draw(); });
    $$('[data-g]', A).forEach(e => e.onchange = () => { G[Number(e.dataset.g)].v = Number(e.value); keep(); draw(); });
    $('#fl-add', A).onclick = () => { keep(); V.push({ seq: V.length + 1, vtype: V[V.length - 1]?.vtype || 'truck', src: 'own', vehicle_id: '', plate: '', make_model: '', reg_no: '', reg_expiry: '', driver: '', driver_name: '', phone: '', iqama_no: '', licence_no: '', licence_expiry: '', files: {} }); draw(); };
    if ($('#fl-auto', A)) $('#fl-auto', A).onclick = e => { e.preventDefault(); keep(); autoSplit(); draw(); };
    $('#fl-ok', A).onclick = () => { keep(); issue(); };
    const rb = $('#fl-rent', A); if (rb) rb.onclick = async () => { try { const pr = await savePR({ project_no: t.project_no, category: 'vehicle_rent', dept: 'fleet', deliver_to: 'factory', required_date: t.needed_date, note: `${t.tr_no} — ${vplanTxt(t)} → ${t.destination || ''}`, spec: { vtype: t.vtype, destination: t.destination, tr_id: t.id }, status: 'submitted' },
        [{ l: { item: VTYPES[t.vtype] || 'Vehicle', spec: `${t.destination || ''} — ${fmt(items.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 2)} t — ${t.needed_date || ''}`, unit: 'trip', qty: String(plan.length) }, c: { descr: `${vplanTxt(t)} rental` } }]);
      done({ status: 'rent_requested', rent: true, rent_pr_id: pr.id }, 'rent', `${L('طلب إيجار عربية', 'vehicle rental requested')} ${pr.pr_no}`, 'procurement', 'proc'); } catch (e) { fail(e); } };
  };
  const keep = () => { S._flDt = $('#fl-dt', A)?.value || S._flDt; S._flEta = $('#fl-eta', A)?.value || S._flEta; };
  const fcache = {};
  const hints = async (box, v) => {
    if (v.src === 'own' && v.vehicle_id) { const f = fcache['v' + v.vehicle_id] = fcache['v' + v.vehicle_id] || await refFiles('vehicles', Number(v.vehicle_id)); v._vf = f;
      const h = $('[data-hint="reg"]', box); if (h) h.textContent = hasKind(f, 'registration') ? '✔ ' + L('موجودة في ملف العربية', 'on file') : '— ' + L('مش موجودة: ارفعها', 'missing: upload it');
      const p = $('[data-hint="photo"]', box); if (p) p.textContent = hasKind(f, 'vehicle_photo') ? '✔ ' + L('موجودة في ملف العربية', 'on file') : '— ' + L('مش موجودة: ارفعها', 'missing: upload it'); }
    if (v.driver && v.driver !== 'new') { const f = fcache['d' + v.driver] = fcache['d' + v.driver] || await refFiles('drivers', Number(v.driver)); v._df = f;
      const i = $('[data-hint="iqama"]', box); if (i) i.textContent = hasKind(f, 'iqama') ? '✔ ' + L('موجودة في ملف السواق', 'on file') : '— ' + L('مش موجودة: ارفعها', 'missing: upload it');
      const l = $('[data-hint="licence"]', box); if (l) l.textContent = hasKind(f, 'licence') ? '✔ ' + L('موجودة في ملف السواق', 'on file') : '— ' + L('مش موجودة: ارفعها', 'missing: upload it'); }
  };
  const issue = async () => {
    const dt = $('#fl-dt', A).value, eta = $('#fl-eta', A).value; if (!dt || !eta) return toast(L('اكتب ميعاد الحركة والوصول المتوقع', 'Enter departure and ETA'), true);
    // check everything first — the delivery note waits until the fleet data is complete
    for (const [i, v] of V.entries()) { const n = `${L('عربية', 'Vehicle')} ${i + 1}: `, up = k => v.files[k] && v.files[k].length;
      if (!G.some(g => g.v === i)) return toast(n + L('مفيش قطع عليها — شيلها أو وزّع القطع', 'no pieces on it — remove it or split the pieces'), true);
      if (v.src === 'own') { const x = vs.find(y => String(y.id) === String(v.vehicle_id)); if (!x) return toast(n + L('اختار العربية', 'choose the vehicle'), true);
        if (!hasKind(v._vf || [], 'registration') && !up('registration')) return toast(n + L('ارفع صورة الاستمارة', 'upload the registration copy'), true);
        if (!hasKind(v._vf || [], 'vehicle_photo') && !up('vehicle_photo')) return toast(n + L('ارفع صورة العربية', 'upload the vehicle photo'), true); }
      else { if (!v.plate || !v.reg_no) return toast(n + L('رقم اللوحة ورقم الاستمارة مطلوبين', 'plate and registration no. are required'), true); if (!up('registration') || !up('vehicle_photo')) return toast(n + L('ارفع صورة الاستمارة وصورة العربية', 'upload the registration copy and the vehicle photo'), true); }
      if (!v.driver) return toast(n + L('اختار السواق', 'choose the driver'), true);
      if (v.driver === 'new') { if (!v.driver_name || !v.iqama_no || !v.licence_no || !v.licence_expiry) return toast(n + L('اكتب اسم السواق ورقم الإقامة ورقم الرخصة وانتهاءها', 'enter the driver name, iqama, licence no. and expiry'), true);
        if (v.licence_expiry < today()) return toast(n + L('رخصة السواق منتهية', 'the licence has expired'), true); if (!up('iqama') || !up('licence')) return toast(n + L('ارفع صورة الإقامة وصورة الرخصة', 'upload the iqama and licence copies'), true); }
      else { if (!hasKind(v._df || [], 'iqama') && !up('iqama')) return toast(n + L('ارفع صورة إقامة السواق', 'upload the driver iqama copy'), true); if (!hasKind(v._df || [], 'licence') && !up('licence')) return toast(n + L('ارفع صورة رخصة السواق', 'upload the driver licence copy'), true); } }
    const btn = $('#fl-ok', A); btn.disabled = true; btn.textContent = L('جاري الإصدار…', 'Issuing…');
    try {
      const dns = [];
      for (const [i, v] of V.entries()) {
        let veh = v.src === 'own' ? vs.find(y => String(y.id) === String(v.vehicle_id)) : null, drv;
        if (v.driver === 'new') { const { data, error } = await S.sb.from('drivers').insert({ name: v.driver_name, phone: v.phone || null, iqama_no: v.iqama_no, licence_no: v.licence_no, licence_expiry: v.licence_expiry, external: v.src === 'ext', active: true, updated_by_name: myName() }).select().single(); if (error) throw error; drv = data; }
        else drv = drs.find(d => String(d.id) === String(v.driver));
        if (veh) { await putRefFiles('vehicles', veh.id, 'registration', v.files.registration); await putRefFiles('vehicles', veh.id, 'vehicle_photo', v.files.vehicle_photo); }
        await putRefFiles('drivers', drv.id, 'iqama', v.files.iqama); await putRefFiles('drivers', drv.id, 'licence', v.files.licence);
        const ids = G.filter(g => g.v === i).flatMap(g => g.ids);
        const row = { tr_id: t.id, seq: i + 1, vehicle_id: veh?.id || null, rented: !veh, vtype: veh?.vtype || v.vtype, plate: veh?.plate || v.plate, make_model: veh?.make_model || v.make_model || null, reg_no: veh?.reg_no || v.reg_no || null, reg_expiry: veh?.reg_expiry || v.reg_expiry || null,
          driver_id: drv.id, driver_name: drv.name, iqama_no: drv.iqama_no || null, licence_no: drv.licence_no || null, licence_expiry: drv.licence_expiry || null, phone: drv.phone || null, item_ids: ids };
        const { data: tv, error: e1 } = await S.sb.from('trip_vehicles').insert(row).select().single(); if (e1) throw e1;
        if (!veh) await putRefFiles('trip_vehicles', tv.id, 'registration', v.files.registration).then(() => putRefFiles('trip_vehicles', tv.id, 'vehicle_photo', v.files.vehicle_photo));
        const { data: no } = await S.sb.rpc('next_dn_no');
        const { data: dn, error: e2 } = await S.sb.from('delivery_notes').insert({ dn_no: no || ('DN-' + Date.now()), project_no: t.project_no, to_place: t.destination, driver_name: drv.name, driver_iqama: drv.iqama_no || null, truck_no: row.plate, driver_phone: drv.phone || null,
          vehicle_desc: [VTYPES[row.vtype], row.make_model].filter(Boolean).join(' — '), reg_no: row.reg_no, licence_no: drv.licence_no || null, eta: new Date(eta).toISOString(), tr_id: t.id, trip_vehicle_id: tv.id, notes: t.tr_no, status: 'issued' }).select().single(); if (e2) throw e2;
        await S.sb.from('trip_vehicles').update({ dn_id: dn.id }).eq('id', tv.id);
        for (let k = 0; k < ids.length; k += 300) { const { error } = await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: nowIso() }).in('id', ids.slice(k, k + 300)); if (error) throw error; }
        if (veh) await S.sb.from('vehicles').update({ status: 'on_trip' }).eq('id', veh.id);
        dns.push(dn);
      }
      await S.sb.from('transport_requests').update({ status: 'departed', issued_at: nowIso(), depart_at: new Date(dt).toISOString(), eta: new Date(eta).toISOString(), fleet_by_name: myName(), vehicle_id: V[0].src === 'own' ? Number(V[0].vehicle_id) || null : null }).eq('id', t.id);
      await logEvent({ pcode: t.project_no }, 'trip:departed', `${t.tr_no} — ${dns.map(d => 'DN ' + d.dn_no).join(', ')}`);
      await notify(['installation', 'pm', 'storekeeper'], `🚚 ${t.tr_no} ${t.project_no}: ${dns.length} ${L('دليفري نوت طلع — الوصول المتوقع', 'delivery notes issued — ETA')} ${eta.replace('T', ' ')} — ${dns.map(d => d.dn_no).join(', ')}`, { project_no: t.project_no, kind: 'inst_ship', ref: t.id });
      S._flDt = S._flEta = null; m.close(); toast(`✔ ${dns.length} ${L('دليفري نوت اتصدر واتبعت للتركيبات', 'delivery notes issued to installation')}`); refreshInbox(); go(S.page);
    } catch (e) { btn.disabled = false; btn.textContent = L('تأكيد — اطلع الدليفري نوت للتركيبات', 'Confirm — issue the delivery notes'); fail(e); }
  };
  draw();
}

// delivery note: + vehicle, registration, licence, ETA
printDN = async function (dn, items) {
  if (!items) items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', dn.id).order('mark').order('piece_no'));
  const g = {}; items.forEach(i => { const k = i.mark + '|' + (i.unit || ''); const x = g[k] = g[k] || { mark: i.mark, profile: i.profile, name: i.description, len: i.length_mm, unit: i.kind === 'sheet' ? (i.unit || 'PCS') : 'PCS', qty: 0, w: 0 };
    x.qty += i.kind === 'sheet' ? nz(i.qty) : 1; x.w += nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) : 1); });
  const rows = Object.values(g), e = v => esc(v ?? ''), d = new Date(dn.dn_date || Date.now());
  await printPages(`<h2 class="doc-t">DELIVERY NOTE — إشعار تسليم</h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">DATE التاريخ</td><td>${e(d.toDateString())}</td><td class="lbl">SERIAL No. الرقم</td><td><b>${e(dn.dn_no)}</b></td></tr>
      <tr><td class="lbl">PROJECT المشروع</td><td>${e(dn.project_no)} — ${e(pname(dn.project_no))}</td><td class="lbl">Project P.O</td><td>${e(dn.po_ref)}</td></tr>
      <tr><td class="lbl">TO إلى</td><td>${e(dn.to_place)}</td><td class="lbl">Transport req.</td><td>${e(dn.notes)}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>Part Mark</th><th>Profile</th><th>Length (mm)</th><th>UNIT</th><th>QTY</th><th>Weight (kg)</th><th>NOTES</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.mark)}</td><td>${e(r.profile || r.name)}</td><td class="r">${fmt(r.len)}</td><td>${e(r.unit)}</td><td class="r">${fmt(r.qty)}</td><td class="r">${fmt(r.w, 1)}</td><td></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="5" class="r">TOTAL</td><td class="r">${fmt(rows.reduce((a, r) => a + r.qty, 0))}</td><td class="r">${fmt(rows.reduce((a, r) => a + r.w, 0), 1)}</td><td></td></tr></tfoot></table>
    <table class="qt terms pg-keep" style="margin-top:10px"><tbody><tr><td class="lbl">DRIVER NAME اسم السائق</td><td>${e(dn.driver_name)}</td><td class="lbl">IQAMA NO رقم الإقامة</td><td>${e(dn.driver_iqama)}</td></tr>
      <tr><td class="lbl">LICENCE NO رقم الرخصة</td><td>${e(dn.licence_no)}</td><td class="lbl">CONTACT NO الجوال</td><td>${e(dn.driver_phone)}</td></tr>
      <tr><td class="lbl">TRUCK NO رقم اللوحة</td><td>${e(dn.truck_no)}</td><td class="lbl">VEHICLE المركبة</td><td>${e(dn.vehicle_desc)}</td></tr>
      <tr><td class="lbl">REGISTRATION الاستمارة</td><td>${e(dn.reg_no)}</td><td class="lbl">ETA الوصول المتوقع</td><td>${e(dtL(dn.eta))}</td></tr></tbody></table>
    <div class="dn-sign"><div>Inventory Management</div><div>Production Management</div><div>QC Department</div><div>Received by</div><div>Received at site</div></div>`,
    `${dn.project_no} DELIVERY NOTE ${dn.dn_no}.pdf`);
};

// installation receives a delivery note; when every vehicle of the shipment is received the request is closed
receiveDN = async function (d) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', d.id).order('mark').order('piece_no'));
  const m = modal({ wide: true, title: `📥 ${L('استلام', 'Receive')} ${d.dn_no} — ${d.project_no}`, body: `<div class="form-grid ro"><div><label>${L('العربية', 'Vehicle')}</label>${esc(d.truck_no || '')} ${esc(d.vehicle_desc || '')}</div><div><label>${L('السواق', 'Driver')}</label>${esc(d.driver_name || '')} ${esc(d.driver_phone || '')}</div>
      <div><label>${L('الوصول المتوقع', 'ETA')}</label>${esc(dtL(d.eta))}</div><div><label>${L('الكمية', 'Quantity')}</label>${items.length} ${L('قطعة', 'pcs')} — ${fmt(items.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 3)} t</div></div>
    <p class="muted">${L('علّم على كل قطعة: وصلت ✔ أو ناقصة (شيل العلامة)', 'Tick each piece that arrived; untick the missing ones')}</p><label class="chk"><input type="checkbox" id="rv-all" checked> ${L('الكل', 'All')}</label>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('وصل', 'Received')}</th></tr></thead><tbody>
    ${items.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td><td><label class="chk"><input type="checkbox" data-rv="${i.id}" checked> ✔</label></td></tr>`).join('')}</tbody></table></div>
    <div class="field"><label>${L('ملاحظات الاستلام (نواقص / تلفيات)', 'Receipt notes (missing / damaged)')}</label><input id="rv-n"></div>`,
    foot: `<button class="btn ghost" id="rv-p">🖨 ${L('الدليفري نوت', 'Delivery note')}</button><button class="btn green" id="rv-ok">✔ ${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#rv-all', m.el).onchange = e => $$('[data-rv]', m.el).forEach(c => c.checked = e.target.checked);
  $('#rv-p', m.el).onclick = () => printDN(d, items);
  $('#rv-ok', m.el).onclick = async () => {
    const ok = $$('[data-rv]', m.el).filter(c => c.checked).map(c => Number(c.dataset.rv)), miss = $$('[data-rv]', m.el).filter(c => !c.checked).map(c => Number(c.dataset.rv)), note = $('#rv-n', m.el).value.trim();
    try {
      for (let k = 0; k < ok.length; k += 300) { const { error } = await S.sb.from('fab_items').update({ location: 'site', received: 'yes', updated_at: nowIso() }).in('id', ok.slice(k, k + 300)); if (error) throw error; }
      for (let k = 0; k < miss.length; k += 300) { const { error } = await S.sb.from('fab_items').update({ received: 'missing', updated_at: nowIso() }).in('id', miss.slice(k, k + 300)); if (error) throw error; }
      await S.sb.from('delivery_notes').update({ status: 'received', notes: [d.notes, note].filter(Boolean).join(' — ') || null }).eq('id', d.id);
      const { data: o } = await S.sb.from('project_orders').select('*').eq('project_no', d.project_no).eq('stage', 'installation').eq('status', 'issued').limit(1).maybeSingle();
      if (o) await S.sb.from('project_orders').update({ status: 'started', started_at: nowIso() }).eq('id', o.id);
      if (d.trip_vehicle_id) { const { data: tv } = await S.sb.from('trip_vehicles').select('vehicle_id').eq('id', d.trip_vehicle_id).maybeSingle(); if (tv?.vehicle_id) await S.sb.from('vehicles').update({ status: 'available' }).eq('id', tv.vehicle_id); }
      if (d.tr_id) { const { data: rest } = await S.sb.from('delivery_notes').select('id').eq('tr_id', d.tr_id).eq('status', 'issued');
        if (!(rest || []).length) await S.sb.from('transport_requests').update({ status: 'delivered', delivered_at: nowIso() }).eq('id', d.tr_id); }
      await logEvent({ pcode: d.project_no }, 'order:installation:received', `${d.dn_no}: ${ok.length} ✔${miss.length ? ' / ' + miss.length + ' missing' : ''}${note ? ' — ' + note : ''}`);
      if (miss.length) await notify(['pm', 'storekeeper'], `⚠ ${d.dn_no} ${d.project_no}: ${miss.length} ${L('قطعة ناقصة في الاستلام', 'pieces missing at receipt')}${note ? ' — ' + note : ''}`, { project_no: d.project_no, kind: 'pm' });
      m.close(); toast(L('تم الاستلام ✔', 'Received ✔')); refreshInbox(); go(S.page);
    } catch (e) { fail(e); } };
};

// one shipping page per module — each department works from its own module
async function pageShip(scope) {
  const trs = await fetchAll(() => S.sb.from('transport_requests').select('*').order('id', { ascending: false })).catch(() => []);
  const mine = { fab: ['requested'], store: ['prod_ok', 'loading'], fleet: ['store_ok', 'fleet'], inst: ['departed'] }[scope] || [];
  const show = { fab: () => true, store: t => t.status !== 'requested', fleet: t => !['requested', 'prod_ok'].includes(t.status), inst: t => ['departed', 'delivered', 'scheduled'].includes(t.status) }[scope] || (() => true);
  const rows = trs.filter(show).sort((a, b) => (mine.includes(b.status) - mine.includes(a.status)) || b.id - a.id);
  const ttl = { fab: L('طلبات الشحن — موافقة الإنتاج', 'Shipping requests — production approval'), store: L('أوامر الشحن — المخازن', 'Shipping orders — store'), fleet: L('طلبات النقل — الحركة', 'Transport requests — fleet'), inst: L('الشحنات للمواقع', 'Shipments to site') }[scope];
  $('#page').innerHTML = `<div class="page-head"><h1>🚚 ${ttl}</h1></div><div class="kpis">${['requested', 'prod_ok', 'store_ok', 'rent_requested', 'departed', 'delivered'].map(k => `<div class="kpi ${mine.includes(k) ? 'hot' : ''}"><div class="v num">${trs.filter(t => t.status === k).length}</div><div class="l">${TR_ST[k][0]}</div></div>`).join('')}</div><div id="tr-g"></div>`;
  grid($('#tr-g'), { rows, footer: true, onRow: t => openTrip(t.id), cols: [{ key: 'tr_no', label: L('الرقم', 'No.'), f: t => `<b class="ltr">${esc(t.tr_no || '#' + t.id)}</b>${mine.includes(t.status) ? ' <span class="pill out">' + L('مطلوب منك', 'your action') + '</span>' : ''}` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: t => `<span class="ltr">${esc(t.project_no)}</span> ${esc(pname(t.project_no))}` }, { key: 'destination', label: L('الوجهة', 'Destination') },
    { key: 'weight_kg', label: L('الوزن t', 'Weight t'), num: true, v: t => nz(t.weight_kg) / 1000 }, { key: 'n', label: L('قطع', 'Pcs'), num: true, v: t => (t.item_ids || []).length }, { key: 'vp', label: L('العربيات', 'Vehicles'), f: t => esc(vplanTxt(t)) },
    { key: 'eta', label: L('الوصول المتوقع', 'ETA'), f: t => `<span class="num">${esc(dtL(t.eta))}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: t => `<span class="pill ${TR_ST[t.status]?.[1]}">${esc(TR_ST[t.status]?.[0] || t.status)}</span>` }] });
}
Object.assign(PAGES, { fab_ship: { t: 'طلبات الشحن', ico: '🚚', r: () => pageShip('fab'), g: 'fab' }, store_ship: { t: 'أوامر الشحن', ico: '🚚', r: () => pageShip('store'), g: 'store' } });
PAGES.fleet_trips.r = () => pageShip('fleet'); PAGES.inst_trips.r = () => pageShip('inst');
{ const ob = openByCode; openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'trip') { const { data: t } = await S.sb.from('transport_requests').select('status').eq('id', x).maybeSingle();
      await go({ requested: 'fab_ship', prod_ok: 'store_ship', store_ok: 'fleet_trips', fleet: 'fleet_trips', rent_requested: 'fleet_trips', departed: 'inst_trips' }[t?.status] || (ME().role === 'installation' ? 'inst_trips' : 'fleet_trips')); return openTrip(x); }
    if (kind === 'expiry') return go(x);
    return ob(it); }; }

// ======================================================================
//  Module alerts (note 5): what each department has to do shows on top of its module — no hunting in tabs
// ======================================================================
const MOD_ALERT_HOOKS = [];
async function modAlerts() {
  const g = PAGES[S.page]?.g, page = $('#page'); if (!g || !page) return; $$('.malerts', page).forEach(x => x.remove());
  const q = async fn => { try { return await fn(); } catch (e) { return []; } }, out = [];
  const st = { fab: isProd() ? ['requested'] : [], store: isStore() ? ['prod_ok'] : [], fleet: isFleet() ? ['store_ok', 'fleet'] : [] }[g] || [];
  if (st.length) { const trs = await q(() => fetchAll(() => S.sb.from('transport_requests').select('id,tr_no,project_no,status,item_ids,weight_kg,destination,needed_date,vehicle_plan,vtype').in('status', st).order('id')));
    const verb = { fab: L('مدير المشروع عايز يشحن — مطلوب موافقتك', 'the PM wants to ship — your approval is needed'), store: L('الإنتاج وافق — راجع التحميلة وحدد العربيات', 'production approved — review the load and choose the vehicles'), fleet: L('مطلوب عربيات وسواقين', 'vehicles and drivers needed') }[g];
    trs.forEach(t => out.push({ txt: `🚚 <b class="ltr">${esc(t.tr_no || '')}</b> — ${esc(t.project_no)} ${esc(pname(t.project_no))} — ${fmt((t.item_ids || []).length)} ${L('قطعة', 'pcs')} / ${fmt(nz(t.weight_kg) / 1000, 2)} t → ${esc(t.destination || '')}${g === 'fleet' && vplanTxt(t) ? ' — ' + esc(vplanTxt(t)) : ''} <span class="muted">${verb}</span>`, btn: L('افتح', 'Open'), fn: () => openTrip(t.id) })); }
  if ((g === 'hr' && (can.hr() || isCEO())) || (g === 'fleet' && isFleet())) { const ex = (await q(() => collectExpiries())).filter(x => (g === 'hr' ? x.area === 'hr' : x.area === 'fleet') && x.days <= 30);
    if (ex.length) out.push({ txt: `🪪 <b>${ex.length}</b> ${L('وثيقة منتهية أو بتنتهي خلال 30 يوم', 'documents expired or expiring within 30 days')} — ${ex.slice(0, 3).map(x => esc(`${x.who}: ${x.doc}`)).join('، ')}${ex.length > 3 ? '…' : ''}`, btn: L('التفاصيل', 'Details'), fn: () => go(g === 'hr' ? 'hr_alerts' : 'fleet_alerts'), cls: 'warn' }); }
  for (const h of MOD_ALERT_HOOKS) { try { await h(g, out, q); } catch (e) { console.warn(e); } }
  if (!out.length || !$('#page') || PAGES[S.page]?.g !== g) return;
  page.insertAdjacentHTML('afterbegin', `<div class="malerts">${out.map((a, i) => `<div class="malert ${a.cls || ''}"><div>${a.txt}</div><button class="btn sm ${a.cls ? 'ghost' : 'green'}" data-ma="${i}">${a.btn}</button></div>`).join('')}</div>`);
  $$('[data-ma]', page).forEach(b => b.onclick = () => out[Number(b.dataset.ma)].fn());
}
{ const base = go; go = async function (p, r) { await base(p, r); try { await modAlerts(); } catch (e) { console.warn(e); }
    if (S._expScan !== today() && (isCEO() || ['hr', 'fleet'].includes(ME().role))) { S._expScan = today(); runExpiryScan().catch(e => console.warn(e)); } }; }

// ======================================================================
//  Note 9 — vehicles and drivers are separate; fleet pairs them per trip
// ======================================================================
pageFleetVehicles = async function () {
  const vs = await fetchAll(() => S.sb.from('vehicles').select('*').order('code'));
  $('#page').innerHTML = `<div class="page-head"><h1>🚛 ${L('العربيات', 'Vehicles')}</h1><div class="grow"></div>${fleetCan() ? `<button class="btn green" id="vh-new">+ ${L('عربية', 'Vehicle')}</button>` : ''}</div>
    <div class="kpis">${Object.entries(VTYPES).map(([k, v]) => `<div class="kpi"><div class="v num">${vs.filter(x => x.active !== false && x.vtype === k).length}</div><div class="l">${v}</div></div>`).join('')}</div><div id="vh-g"></div>`;
  grid($('#vh-g'), { rows: vs.filter(v => v.active !== false), footer: true, onRow: v => fleetCan() ? editFleetVehicle(v) : vehicleHistory(v), cols: [{ key: 'code', label: L('الكود', 'Code'), f: v => `<b class="ltr">${esc(v.code || '')}</b>` }, { key: 'plate', label: L('اللوحة', 'Plate'), f: v => `<b>${esc(v.plate)}</b>` },
    { key: 'vtype', label: L('النوع', 'Type'), f: v => esc(VTYPES[v.vtype] || v.vtype || '') }, { key: 'make_model', label: L('الموديل', 'Model') },
    { key: 'status', label: L('الحالة', 'Status'), f: v => `<span class="pill ${VST[v.status || 'available']?.[1]}">${esc(VST[v.status || 'available']?.[0])}</span>` }, { key: 'reg_expiry', label: L('الاستمارة', 'Registration'), f: v => expPill2(v.reg_expiry) },
    { key: 'insurance_expiry', label: L('التأمين', 'Insurance'), f: v => expPill2(v.insurance_expiry) }, { key: 'inspection_expiry', label: L('الفحص الدوري', 'Inspection'), f: v => expPill2(v.inspection_expiry) }] });
  if ($('#vh-new')) $('#vh-new').onclick = () => editFleetVehicle(null);
};
editFleetVehicle = async function (v) {
  const x = k => esc(v?.[k] ?? ''), files = v ? await refFiles('vehicles', v.id) : [];
  const m = modal({ wide: true, title: v ? `${v.code || ''} — ${v.plate}` : L('عربية جديدة', 'New vehicle'), body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="fv-t">${Object.entries(VTYPES).map(([k, t]) => `<option value="${k}" ${k === v?.vtype ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>${L('رقم اللوحة', 'Plate')} *</label><input id="fv-p" value="${x('plate')}"></div><div class="field"><label>${L('الموديل', 'Make / model')}</label><input id="fv-m" value="${x('make_model')}"></div><div class="field"><label>${L('السنة', 'Year')}</label><input type="number" id="fv-y" value="${x('year')}"></div>
      <div class="field"><label>${L('رقم الاستمارة', 'Registration no.')}</label><input id="fv-rn" value="${x('reg_no')}"></div><div class="field"><label>${L('انتهاء الاستمارة', 'Registration expiry')}</label><input type="date" id="fv-r" value="${x('reg_expiry')}"></div>
      <div class="field"><label>${L('شركة التأمين', 'Insurer')}</label><input id="fv-in" value="${x('insurer')}"></div><div class="field"><label>${L('انتهاء التأمين', 'Insurance expiry')}</label><input type="date" id="fv-i" value="${x('insurance_expiry')}"></div>
      <div class="field"><label>${L('انتهاء الفحص الدوري', 'Inspection expiry')}</label><input type="date" id="fv-x" value="${x('inspection_expiry')}"></div><div class="field"><label>${L('الحالة', 'Status')}</label><select id="fv-s">${Object.entries(VST).map(([k, t]) => `<option value="${k}" ${k === (v?.status || 'available') ? 'selected' : ''}>${t[0]}</option>`).join('')}</select></div>
      <div class="field"><label>${L('صورة الاستمارة', 'Registration copy')}</label><input type="file" id="fv-rf" accept="image/*,application/pdf"></div><div class="field"><label>${L('صورة التأمين', 'Insurance copy')}</label><input type="file" id="fv-if" accept="image/*,application/pdf"></div>
      <div class="field"><label>${L('صورة العربية', 'Vehicle photo')}</label><input type="file" id="fv-pf" accept="image/*"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="fv-n" value="${x('notes')}"></div></div>
      <p class="muted">${L('السواق مش مربوط بالعربية — مدير الحركة بيختار السواق في كل رحلة.', 'The driver is not tied to the vehicle — fleet picks the driver for every trip.')}</p>${v ? `<h3 class="sec">📎 ${L('الملفات', 'Files')}</h3>${filesHtml(files, 'vf')}` : ''}`,
    foot: `${v ? `<button class="btn ghost" id="fv-hist">📜 ${L('السجل', 'History')}</button><button class="btn red" id="fv-del">${L('إيقاف / حذف', 'Retire')}</button>` : ''}<button class="btn green" id="fv-ok">${L('حفظ', 'Save')}</button>` });
  if (v) wireFiles(m.el, files, 'vf');
  $('#fv-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { vtype: g('fv-t'), plate: g('fv-p'), make_model: g('fv-m'), year: Number(g('fv-y')) || null, reg_no: g('fv-rn'), reg_expiry: g('fv-r'), insurer: g('fv-in'), insurance_expiry: g('fv-i'), inspection_expiry: g('fv-x'), status: g('fv-s'), notes: g('fv-n'), active: true };
    if (!row.plate) return toast(L('رقم اللوحة مطلوب', 'Plate required'), true);
    const b = $('#fv-ok', m.el); b.disabled = true;
    try { if (!v) row.code = await nextCode({ trailer: 'TR', truck: 'TK', half: 'HT', pickup: 'PU', double_cab: 'DC', car: 'CA' }[row.vtype] || 'VH', 'vehicles');
      const { data, error } = v ? await S.sb.from('vehicles').update(row).eq('id', v.id).select().single() : await S.sb.from('vehicles').insert(row).select().single(); if (error) throw error;
      await putRefFiles('vehicles', data.id, 'registration', $('#fv-rf', m.el).files); await putRefFiles('vehicles', data.id, 'insurance', $('#fv-if', m.el).files); await putRefFiles('vehicles', data.id, 'vehicle_photo', $('#fv-pf', m.el).files);
      m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); go(S.page); } catch (e) { b.disabled = false; fail(e); } };
  if (v) { $('#fv-hist', m.el).onclick = () => vehicleHistory(v); $('#fv-del', m.el).onclick = async () => { if (!(await confirmBox(L('إيقاف العربية دي؟', 'Retire this vehicle?')))) return; await S.sb.from('vehicles').update({ active: false, status: 'stopped' }).eq('id', v.id); m.close(); go(S.page); }; }
};
async function pageFleetDrivers() {
  const ds = await fetchAll(() => S.sb.from('drivers').select('*').order('name')).catch(() => []);
  const act = ds.filter(d => d.active !== false);
  $('#page').innerHTML = `<div class="page-head"><h1>🧑‍✈️ ${L('السواقين', 'Drivers')}</h1><div class="grow"></div>${fleetCan() ? `<button class="btn green" id="dr-new">+ ${L('سواق', 'Driver')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${act.length}</div><div class="l">${L('سواق', 'drivers')}</div></div><div class="kpi"><div class="v num">${act.filter(d => d.external).length}</div><div class="l">${L('من برا', 'external')}</div></div>
      <div class="kpi"><div class="v num">${act.filter(d => d.licence_expiry && d.licence_expiry < today()).length}</div><div class="l">${L('رخصة منتهية', 'licence expired')}</div></div></div><div id="dr-g"></div>`;
  grid($('#dr-g'), { rows: act, footer: true, onRow: d => editDriver(d), cols: [{ key: 'name', label: L('الاسم', 'Name'), f: d => `<b>${esc(d.name)}</b>` }, { key: 'phone', label: L('الجوال', 'Mobile'), f: d => `<span class="ltr">${esc(d.phone || '')}</span>` },
    { key: 'iqama_no', label: L('الإقامة', 'Iqama') }, { key: 'iqama_expiry', label: L('انتهاء الإقامة', 'Iqama expiry'), f: d => expPill2(d.iqama_expiry) }, { key: 'licence_no', label: L('الرخصة', 'Licence') },
    { key: 'licence_expiry', label: L('انتهاء الرخصة', 'Licence expiry'), f: d => expPill2(d.licence_expiry) }, { key: 'external', label: L('النوع', 'Type'), f: d => d.external ? `<span class="pill gray">${L('من برا', 'external')}</span>` : `<span class="pill in">${L('موظف', 'staff')}</span>` }] });
  if ($('#dr-new')) $('#dr-new').onclick = () => editDriver(null);
}
async function editDriver(d) {
  const ppl = (await peopleAll()).filter(p => p.active !== false && !p.terminated_at), x = k => esc(d?.[k] ?? ''), files = d ? await refFiles('drivers', d.id) : [], ed = fleetCan();
  const m = modal({ wide: true, title: d ? `🧑‍✈️ ${d.name}` : L('سواق جديد', 'New driver'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('من موظفين الشركة (اختياري — بيملا البيانات)', 'From company staff (optional — fills the data)')}</label><select id="dv-e">${personOptions(ppl, d?.employee_id)}</select></div>
      <div class="field"><label>${L('الاسم', 'Name')} *</label><input id="dv-n" value="${x('name')}"></div><div class="field"><label>${L('الجوال', 'Mobile')}</label><input id="dv-p" value="${x('phone')}"></div>
      <div class="field"><label>${L('الجنسية', 'Nationality')}</label><input id="dv-na" value="${x('nationality')}"></div><div class="field"><label class="chk"><input type="checkbox" id="dv-x" ${d?.external ? 'checked' : ''}> ${L('سواق من برا (إيجار / مقاول)', 'External driver (rented / contractor)')}</label></div>
      <div class="field"><label>${L('رقم الإقامة / الهوية', 'Iqama / ID no.')}</label><input id="dv-i" value="${x('iqama_no')}"></div><div class="field"><label>${L('انتهاء الإقامة', 'Iqama expiry')}</label><input type="date" id="dv-ie" value="${x('iqama_expiry')}"></div>
      <div class="field"><label>${L('رقم الرخصة', 'Licence no.')}</label><input id="dv-l" value="${x('licence_no')}"></div><div class="field"><label>${L('نوع الرخصة', 'Licence type')}</label><input id="dv-lt" value="${x('licence_type')}"></div>
      <div class="field"><label>${L('انتهاء الرخصة', 'Licence expiry')}</label><input type="date" id="dv-le" value="${x('licence_expiry')}"></div><div class="field"><label>${L('الشركة (لو من برا)', 'Company (if external)')}</label><input id="dv-c" value="${x('company')}"></div>
      <div class="field"><label>${L('صورة الإقامة', 'Iqama copy')}</label><input type="file" id="dv-if" accept="image/*,application/pdf"></div><div class="field"><label>${L('صورة الرخصة', 'Licence copy')}</label><input type="file" id="dv-lf" accept="image/*,application/pdf"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="dv-no" value="${x('notes')}"></div></div>${d ? `<h3 class="sec">📎 ${L('الملفات', 'Files')}</h3>${filesHtml(files, 'df')}` : ''}`,
    foot: ed ? `${d ? `<button class="btn red" id="dv-del">${L('إيقاف', 'Deactivate')}</button>` : ''}<button class="btn green" id="dv-ok">${L('حفظ', 'Save')}</button>` : '' });
  if (d) wireFiles(m.el, files, 'df');
  $('#dv-e', m.el).onchange = async e => { const id = Number(e.target.value); if (!id) return; const { data: emp } = await S.sb.from('employees').select('*').eq('id', id).maybeSingle(); if (!emp) return;
    const set = (k, v) => { if (v && !$('#' + k, m.el).value) $('#' + k, m.el).value = v; }; set('dv-n', emp.name); set('dv-p', emp.phone); set('dv-na', emp.nationality); set('dv-i', emp.iqama_no); set('dv-ie', emp.iqama_expiry); set('dv-l', emp.licence_no); set('dv-lt', emp.licence_type); set('dv-le', emp.licence_expiry); };
  if (!ed) return;
  $('#dv-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { name: g('dv-n'), phone: g('dv-p'), nationality: g('dv-na'), external: $('#dv-x', m.el).checked, iqama_no: g('dv-i'), iqama_expiry: g('dv-ie'), licence_no: g('dv-l'), licence_type: g('dv-lt'), licence_expiry: g('dv-le'), company: g('dv-c'), employee_id: Number(g('dv-e')) || null, notes: g('dv-no'), active: true, updated_by_name: myName() };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true); const b = $('#dv-ok', m.el); b.disabled = true;
    try { const { data, error } = d ? await S.sb.from('drivers').update(row).eq('id', d.id).select().single() : await S.sb.from('drivers').insert(row).select().single(); if (error) throw error;
      await putRefFiles('drivers', data.id, 'iqama', $('#dv-if', m.el).files); await putRefFiles('drivers', data.id, 'licence', $('#dv-lf', m.el).files); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); go(S.page); } catch (e) { b.disabled = false; fail(e); } };
  if (d) $('#dv-del', m.el).onclick = async () => { if (!(await confirmBox(L('إيقاف السواق ده؟', 'Deactivate this driver?')))) return; await S.sb.from('drivers').update({ active: false }).eq('id', d.id); m.close(); go(S.page); };
}
Object.assign(PAGES, { fleet_drivers: { t: 'السواقين', ico: '🧑‍✈️', r: () => pageFleetDrivers(), g: 'fleet' } });
PAGES.fleet_vehicles.t = 'العربيات'; PAGES.fleet_vehicles.r = () => pageFleetVehicles();

// ======================================================================
//  Note 10 — expiry alerts in good time (90 / 60 / 30 / 7 days) + company government documents
// ======================================================================
async function expStages() { if (!S._expSt) { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'expiry_stages').maybeSingle(); S._expSt = (Array.isArray(data?.value) && data.value.length ? data.value : [90, 60, 30, 7]).map(Number).sort((a, b) => b - a); } return S._expSt; }
const expPill2 = d => { const n = daysTo(d); if (n === null) return ''; const top = (S._expSt || [90])[0] || 90;
  return `<span class="pill ${n < 0 ? 'out' : n <= 30 ? 'ret' : n <= top ? 'warn' : 'in'}">${esc(d)}${n < 0 ? ' — ' + L('منتهية', 'expired') : n <= top ? ' — ' + n + ' ' + L('يوم', 'd') : ''}</span>`; };
async function collectExpiries() {
  const st = await expStages(), top = st[0] || 90, q = async fn => { try { return await fn(); } catch (e) { return []; } };
  const [emps, drs, vs, cds] = await Promise.all([q(() => fetchAll(() => S.sb.from('employees').select('id,name,iqama_expiry,licence_expiry,drives,active,terminated_at'))), q(() => fetchAll(() => S.sb.from('drivers').select('*').eq('active', true))),
    q(() => fetchAll(() => S.sb.from('vehicles').select('id,code,plate,reg_expiry,insurance_expiry,inspection_expiry,active').eq('active', true))), q(() => fetchAll(() => S.sb.from('company_docs').select('*').eq('active', true)))]);
  const out = [], add = (area, type, id, field, who, doc, date, page) => { const days = daysTo(date); if (days === null || days > top) return; out.push({ area, type, id, field, who, doc, date, days, page }); };
  const drvEmp = new Set(drs.map(d => d.employee_id).filter(Boolean));
  emps.filter(e => e.active !== false && !e.terminated_at).forEach(e => { add('hr', 'emp', e.id, 'iqama', e.name, L('الإقامة', 'Iqama'), e.iqama_expiry, 'hr_alerts');
    if (e.drives && !drvEmp.has(e.id)) add('hr', 'emp', e.id, 'licence', e.name, L('رخصة السواقة', 'Driving licence'), e.licence_expiry, 'hr_alerts'); });
  drs.forEach(d => { if (!d.employee_id) add('fleet', 'drv', d.id, 'iqama', d.name, L('إقامة السواق', 'Driver iqama'), d.iqama_expiry, 'fleet_alerts'); add('fleet', 'drv', d.id, 'licence', d.name, L('رخصة السواق', 'Driver licence'), d.licence_expiry, 'fleet_alerts'); });
  vs.forEach(v => [['reg_expiry', L('الاستمارة', 'Registration')], ['insurance_expiry', L('التأمين', 'Insurance')], ['inspection_expiry', L('الفحص الدوري', 'Inspection')]].forEach(([k, n]) => add('fleet', 'veh', v.id, k, `${v.code || ''} ${v.plate}`, n, v[k], 'fleet_alerts')));
  cds.forEach(c => add('hr', 'doc', c.id, 'expiry', L('الشركة', 'Company'), c.name, c.expiry_date, 'hr_company_docs'));
  return out.sort((a, b) => a.days - b.days);
}
async function runExpiryScan() {
  const st = await expStages(), list = await collectExpiries(); if (!list.length) return;
  const stage = d => d < 0 ? 'expired' : [...st].sort((a, b) => a - b).find(s => d <= s);
  const keyed = list.map(x => ({ ...x, stg: stage(x.days) })).filter(x => x.stg != null).map(x => ({ ...x, key: `${x.type}:${x.id}:${x.field}:${x.date}:${x.stg}` }));
  const have = new Set(); for (let i = 0; i < keyed.length; i += 150) (await fetchAll(() => S.sb.from('expiry_alerts_sent').select('key').in('key', keyed.slice(i, i + 150).map(x => x.key))).catch(() => [])).forEach(r => have.add(r.key));
  const fresh = keyed.filter(x => !have.has(x.key)); if (!fresh.length) return;
  const { error } = await S.sb.from('expiry_alerts_sent').insert(fresh.map(x => ({ key: x.key }))); if (error) return;      // another user sent them already
  for (const x of fresh) await notify(x.area === 'fleet' ? ['fleet', 'ceo'] : ['hr', 'ceo'], `🪪 ${x.who}: ${x.doc} ${x.days < 0 ? L('منتهية من', 'expired on') : L('بتنتهي', 'expires')} ${x.date}${x.days >= 0 ? ` (${x.days} ${L('يوم', 'days')})` : ''}`, { kind: x.area === 'fleet' ? 'fleet_exp' : 'hr', ref: x.page });
  refreshInbox();
}
Object.assign(NOTICE_GO, { fleet_exp: 'fleet_alerts' }); Object.assign(NOTICE_MOD, { fleet_exp: 'fleet' });
function expTableHtml(list) {
  return list.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('الوثيقة', 'Document')}</th><th>${L('الانتهاء', 'Expiry')}</th></tr></thead><tbody>
    ${list.map(x => `<tr data-xp="${esc(x.page)}"><td>${esc(x.who)}</td><td>${esc(x.doc)}</td><td>${expPill2(x.date)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('مفيش حاجة بتنتهي قريب ✔', 'Nothing expiring soon ✔')}</div>`;
}
{ const base = pageHrAlerts; pageHrAlerts = async function () { await base();
    $$('#page h3.sec').forEach(h => { if (/🚗|🪪/.test(h.textContent)) { const n = h.nextElementSibling; h.remove(); if (n && n.tagName !== 'H3') n.remove(); } });
    const st = await expStages(), list = (await collectExpiries()).filter(x => x.area === 'hr' || isCEO());
    const head = $('#page .page-head'); if (head) head.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🪪 ${L('وثائق منتهية أو بتنتهي خلال', 'Documents expired or expiring within')} ${st[0]} ${L('يوم', 'days')} (${list.length})</h3>
      <p class="muted">${L('التنبيه بيوصل قبل الانتهاء بـ', 'Alerts go out')} ${st.join(' / ')} ${L('يوم، وبعد الانتهاء.', 'days before, and on expiry.')}</p>${expTableHtml(list)}</div>`);
    $$('[data-xp]').forEach(r => r.onclick = () => go(r.dataset.xp)); }; }
async function pageFleetAlerts() {
  const st = await expStages(), list = (await collectExpiries()).filter(x => x.area === 'fleet');
  $('#page').innerHTML = `<div class="page-head"><h1>🪪 ${L('تنبيهات الوثائق — العربيات والسواقين', 'Document alerts — vehicles and drivers')}</h1></div>
    <div class="card"><p class="muted">${L('التنبيه بيوصل قبل الانتهاء بـ', 'Alerts go out')} ${st.join(' / ')} ${L('يوم، وبعد الانتهاء.', 'days before, and on expiry.')}</p>${expTableHtml(list)}</div>`;
  $$('[data-xp]').forEach(r => r.onclick = () => go(r.dataset.xp === 'fleet_alerts' ? 'fleet_vehicles' : r.dataset.xp));
}
PAGES.fleet_alerts = { t: 'تنبيهات الوثائق', ico: '🪪', r: () => pageFleetAlerts(), g: 'fleet' };

// company government documents (HR)
async function pageCompanyDocs() {
  const [docs, files] = await Promise.all([fetchAll(() => S.sb.from('company_docs').select('*').eq('active', true).order('id')), fetchAll(() => S.sb.from('project_files').select('id,ref_id,name,kind').eq('ref_table', 'company_docs')).catch(() => [])]);
  await expStages(); const ed = can.hr() || isCEO(), top = (S._expSt || [90])[0];
  const fc = id => files.filter(f => f.ref_id === id).length;
  $('#page').innerHTML = `<div class="page-head"><h1>🏛 ${L('أوراق الشركة الحكومية', 'Company government documents')}</h1><div class="grow"></div>${ed ? `<button class="btn green" id="cd-new">+ ${L('مستند آخر', 'Another document')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${docs.length}</div><div class="l">${L('مستند', 'documents')}</div></div><div class="kpi ${docs.some(d => !fc(d.id)) ? 'hot' : ''}"><div class="v num">${docs.filter(d => !fc(d.id)).length}</div><div class="l">${L('ملفه مش مرفوع', 'file missing')}</div></div>
      <div class="kpi"><div class="v num">${docs.filter(d => d.expiry_date && daysTo(d.expiry_date) >= 0 && daysTo(d.expiry_date) <= top).length}</div><div class="l">${L('بينتهي خلال', 'expiring within')} ${top} ${L('يوم', 'days')}</div></div>
      <div class="kpi ${docs.some(d => d.expiry_date && daysTo(d.expiry_date) < 0) ? 'hot' : ''}"><div class="v num">${docs.filter(d => d.expiry_date && daysTo(d.expiry_date) < 0).length}</div><div class="l">${L('منتهي', 'expired')}</div></div></div><div id="cd-g"></div>`;
  grid($('#cd-g'), { rows: docs, footer: false, onRow: d => editCompanyDoc(d), cols: [{ key: 'name', label: L('المستند', 'Document'), f: d => `<b>${esc(d.name)}</b>` }, { key: 'number', label: L('الرقم', 'Number'), f: d => `<span class="ltr">${esc(d.number || '')}</span>` },
    { key: 'issue_date', label: L('الإصدار', 'Issued') }, { key: 'expiry_date', label: L('الانتهاء', 'Expiry'), f: d => d.expiry_date ? expPill2(d.expiry_date) : `<span class="muted">${L('بدون انتهاء', 'no expiry')}</span>` },
    { key: 'f', label: L('الملف', 'File'), f: d => fc(d.id) ? `<span class="pill in">✔ ${L('مرفوع', 'uploaded')} (${fc(d.id)})</span>` : `<span class="pill out">⚠ ${L('ناقص', 'missing')}</span>` }, { key: 'updated_by_name', label: L('آخر تعديل', 'Updated by') }] });
  if ($('#cd-new')) $('#cd-new').onclick = () => editCompanyDoc(null);
}
async function editCompanyDoc(d) {
  const ed = can.hr() || isCEO(), x = k => esc(d?.[k] ?? ''), files = d ? await refFiles('company_docs', d.id) : [];
  const m = modal({ wide: true, title: d ? d.name : L('مستند جديد', 'New document'), body: `<div class="form-grid"><div class="field span2"><label>${L('اسم المستند', 'Document name')} *</label><input id="cd-n" value="${x('name')}"></div>
      <div class="field"><label>${L('الرقم', 'Number')}</label><input id="cd-no" value="${x('number')}"></div><div class="field"><label>${L('الجهة المصدرة', 'Issuer')}</label><input id="cd-is" value="${x('issuer')}"></div>
      <div class="field"><label>${L('تاريخ الإصدار', 'Issue date')}</label><input type="date" id="cd-id" value="${x('issue_date')}"></div><div class="field"><label>${L('تاريخ الانتهاء (فاضي = بدون انتهاء)', 'Expiry date (empty = none)')}</label><input type="date" id="cd-ed" value="${x('expiry_date')}"></div>
      <div class="field span2"><label>${L('رفع الملف (PDF أو صورة)', 'Upload the file (PDF or image)')}</label><input type="file" id="cd-f" multiple accept="image/*,application/pdf"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="cd-nt" value="${x('notes')}"></div></div>
      ${d ? `<h3 class="sec">📎 ${L('الملفات', 'Files')}</h3>${filesHtml(files, 'cf')}` : ''}`, foot: ed ? `${d ? `<button class="btn red" id="cd-del">${L('حذف من القايمة', 'Remove')}</button>` : ''}<button class="btn green" id="cd-ok">${L('حفظ', 'Save')}</button>` : '' });
  if (d) wireFiles(m.el, files, 'cf'); if (!ed) return;
  $('#cd-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { name: g('cd-n'), number: g('cd-no'), issuer: g('cd-is'), issue_date: g('cd-id'), expiry_date: g('cd-ed'), notes: g('cd-nt'), active: true, updated_by_name: myName() };
    if (!row.name) return toast(L('اسم المستند مطلوب', 'Name required'), true); if (!d) row.kind = 'other'; const b = $('#cd-ok', m.el); b.disabled = true;
    try { const { data, error } = d ? await S.sb.from('company_docs').update(row).eq('id', d.id).select().single() : await S.sb.from('company_docs').insert(row).select().single(); if (error) throw error;
      await putRefFiles('company_docs', data.id, 'company_doc', $('#cd-f', m.el).files, 'HR', 'hr'); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); go(S.page); } catch (e) { b.disabled = false; fail(e); } };
  if (d) $('#cd-del', m.el).onclick = async () => { if (!(await confirmBox(L('شيل المستند ده من القايمة؟ (الملفات بتفضل محفوظة)', 'Remove this document from the list? (files are kept)')))) return; await S.sb.from('company_docs').update({ active: false }).eq('id', d.id); m.close(); go(S.page); };
}
PAGES.hr_company_docs = { t: 'أوراق الشركة الحكومية', ico: '🏛', r: () => pageCompanyDocs(), g: 'hr' };

// ======================================================================
//  menus and labels
// ======================================================================
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('fab_ship', 'fab_work'); place('store_ship', 'store_fab'); place('fleet_drivers', 'fleet_vehicles'); place('fleet_alerts', 'fleet_drivers'); place('hr_company_docs', 'hr_alerts'); }
Object.assign(EN, { 'طلبات الشحن': 'Shipping requests', 'أوامر الشحن': 'Shipping orders', 'السواقين': 'Drivers', 'العربيات': 'Vehicles', 'تنبيهات الوثائق': 'Document alerts', 'أوراق الشركة الحكومية': 'Company documents' });
