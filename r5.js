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
const nowIso = () => new Date().toISOString();
const localIso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const dtL = v => v ? localIso(new Date(v)).replace('T', ' ') : '';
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
// QA projects as cards

// ======================================================================
//  Note 4 — N/A stages; progress counts only the stages that apply
// ======================================================================

// ======================================================================
//  Note 2 — the PM sees every piece: fabrication and installation, as recorded by those departments
// ======================================================================
const LOC_LBL = { factory: [L('في المصنع', 'In the factory'), 'gray'], store: [L('في المخزن — جاهز للشحن', 'In store — ready'), 'ret'], transit: [L('في الطريق', 'In transit'), 'ret'], site: [L('في الموقع', 'On site'), 'in'] };

// ======================================================================
//  Notes 3, 5–8, 11 — shipping: PM → production (fab module) → store (vehicle types, length summary) → fleet (vehicles + drivers + papers)
//  → delivery note per vehicle → installation receives
// ======================================================================
Object.assign(NOTICE_GO, { fab_ship: 'fab_ship', store_ship: 'store_ship', fleet: 'fleet_trips', inst_ship: 'inst_work' });
const isProd = () => isCEO() || ME().role === 'fabrication' || isHead('fabrication'), isStore = () => isCEO() || ME().role === 'storekeeper', isFleet = () => isCEO() || ME().role === 'fleet', isInst = () => isCEO() || ME().role === 'installation';
function lenSummaryHtml(s, key = 'ls') {
  return `<div class="ls-top">${s.longest ? `<span>📏 ${L('أطول قطعة', 'Longest')}: <b class="ltr">${esc(s.longest.mark)}</b> <b class="num">${fmt(nz(s.longest.length_mm) / 1000, 2)} m</b></span>` : ''}
      ${s.heaviest ? `<span>⚖️ ${L('أتقل قطعة', 'Heaviest')}: <b class="ltr">${esc(s.heaviest.mark)}</b> <b class="num">${fmt(nz(s.heaviest.weight_kg), 0)} kg</b></span>` : ''}</div>
    <table class="grid ls"><thead><tr><th>${L('الطول', 'Length')}</th><th>${L('عدد القطع', 'Pieces')}</th><th>${L('الوزن', 'Weight')}</th><th></th></tr></thead><tbody>
    ${s.rows.map((r, i) => `<tr><td>${r.n}</td><td class="num">${fmt(r.c)}</td><td class="num">${fmt(r.w / 1000, 2)} t</td><td><span class="link" data-${key}="${i}">${L('القطع', 'pieces')}</span></td></tr>
      <tr class="ls-d hidden" id="${key}-d${i}"><td colspan="4"><div class="ltr muted">${[...new Map(r.its.map(x => [x.mark, x])).values()].map(x => `${esc(x.mark)} (${esc(x.profile || '')}, ${fmt(nz(x.length_mm) / 1000, 2)} m) ×${r.its.filter(y => y.mark === x.mark).length}`).join(' · ')}</div></td></tr>`).join('')}
    </tbody><tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(s.c)}</td><td class="num">${fmt(s.w / 1000, 2)} t</td><td></td></tr></tfoot></table>`;
}
const wireLen = (el, key = 'ls') => $$(`[data-${key}]`, el).forEach(a => a.onclick = () => $(`#${key}-d${a.dataset[key]}`, el).classList.toggle('hidden'));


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
    if (!(await mySign())) return;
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

// installation receives a delivery note; when every vehicle of the shipment is received the request is closed

// one shipping page per module — each department works from its own module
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
{ const base = go; go = async function (p, r) { await base(p, r); try { await modAlerts(); } catch (e) { console.warn(e); }
    if (S._expScan !== today() && (isCEO() || ['hr', 'fleet'].includes(ME().role))) { S._expScan = today(); runExpiryScan().catch(e => console.warn(e)); } }; }

// ======================================================================
//  Note 9 — vehicles and drivers are separate; fleet pairs them per trip
// ======================================================================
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
Object.assign(NOTICE_GO, { fleet_exp: 'fleet_alerts' }); function expTableHtml(list) {
  return list.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('الوثيقة', 'Document')}</th><th>${L('الانتهاء', 'Expiry')}</th></tr></thead><tbody>
    ${list.map(x => `<tr data-xp="${esc(x.page)}"><td>${esc(x.who)}</td><td>${esc(x.doc)}</td><td>${expPill2(x.date)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('مفيش حاجة بتنتهي قريب ✔', 'Nothing expiring soon ✔')}</div>`;
}
PAGES.fleet_alerts = { t: 'تنبيهات الوثائق', ico: '🪪', r: () => pageFleetAlerts(), g: 'fleet' };

// company government documents (HR)
PAGES.hr_company_docs = { t: 'أوراق الشركة الحكومية', ico: '🏛', r: () => pageCompanyDocs(), g: 'hr' };

// ======================================================================
//  menus and labels
// ======================================================================
Object.assign(EN, { 'طلبات الشحن': 'Shipping requests', 'أوامر الشحن': 'Shipping orders', 'السواقين': 'Drivers', 'العربيات': 'Vehicles', 'تنبيهات الوثائق': 'Document alerts', 'أوراق الشركة الحكومية': 'Company documents' });
