/* RAFCO ERP — Fleet & shipping trips (vehicles, drivers, GPS, shipping requests / trips)
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from r4e.js ──
const VTYPES = { trailer: L('تريلا', 'Trailer'), truck: L('دينّا / لوري', 'Truck'), pickup: L('بيك أب', 'Pickup'), double_cab: L('دبل كابينة', 'Double cab'), car: L('عربية صغيرة', 'Small car') };
const VST = { available: [L('متاحة', 'Available'), 'in'], on_trip: [L('في رحلة', 'On a trip'), 'ret'], repair: [L('في الصيانة', 'In repair'), 'out'], stopped: [L('متوقفة', 'Stopped'), 'gray'] };
const fleetCan = () => ['fleet', 'admin'].includes(ME().role);
async function vehicleHistory(v) {
  const [ds, trips] = await Promise.all([fetchAll(() => S.sb.from('vehicle_drivers').select('*').eq('vehicle_id', v.id).order('from_date', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('transport_requests').select('*').eq('vehicle_id', v.id).order('id', { ascending: false })).catch(() => [])]);
  modal({ wide: true, title: `📜 ${v.code || ''} ${v.plate}`, body: `<h3 class="sec">${L('السواقين', 'Drivers')}</h3><table class="grid"><tbody>${ds.map(d => `<tr><td>${esc(d.driver_name || '')}</td><td class="num">${esc(d.from_date)}</td><td class="num">${esc(d.to_date || L('لحد دلوقتي', 'now'))}</td><td>${esc(d.by_name || '')}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>
    <h3 class="sec">${L('الرحلات', 'Trips')}</h3><table class="grid"><tbody>${trips.map(t => `<tr><td class="ltr">${esc(t.tr_no || '')}</td><td>${esc(t.project_no)}</td><td>${esc(t.destination || '')}</td><td class="num">${esc(String(t.depart_at || '').slice(0, 16).replace('T', ' '))}</td><td>${esc(TR_ST[t.status]?.[0] || t.status)}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>` });
}
const TR_ST = { requested: [L('مستني موافقة الإنتاج', 'Waiting for production OK'), 'gray'], prod_ok: [L('الإنتاج وافق — عند المخزن', 'Production OK — with the store'), 'ret'], store_ok: [L('عند التحركات', 'With fleet'), 'ret'],
  rent_requested: [L('عربية إيجار — عند المشتريات', 'Rented vehicle — with procurement'), 'ret'], fleet: [L('التحركات بتجهز الرحلة', 'Fleet preparing the trip'), 'ret'], scheduled: [L('متجدولة', 'Scheduled'), 'in'], departed: [L('اتحركت — في الطريق', 'Departed — on the way'), 'in'], delivered: [L('وصلت', 'Delivered'), 'in'], cancelled: [L('ملغية', 'Cancelled'), 'out'] };

// ── from r5.js ──
VTYPES.truck = L('نقل (لوري)', 'Truck (lorry)');
VTYPES.half = L('نص نقل', 'Half truck');
VTYPES.pickup = L('ربع نقل (بيك أب)', 'Pickup (quarter)');
VTYPES.car = L('عربية خاصة', 'Private car');
const SHIP_VT = ['trailer', 'truck', 'half', 'pickup', 'car'];
const LEN_BANDS = [[12000, 1e9, L('أكتر من 12 م', 'over 12 m')], [10000, 12000, L('من 10 لـ 12 م', '10 – 12 m')], [6000, 10000, L('من 6 لـ 10 م', '6 – 10 m')], [3000, 6000, L('من 3 لـ 6 م', '3 – 6 m')], [0, 3000, L('أقل من 3 م', 'under 3 m')]];
Object.assign(TR_ST, { requested: [L('مستني موافقة الإنتاج', 'Waiting for production'), 'gray'], prod_ok: [L('عند المخازن — مراجعة التحميلة والعربيات', 'With the store — load & vehicles'), 'ret'],
  store_ok: [L('عند الحركة — العربيات والسواقين', 'With fleet — vehicles & drivers'), 'ret'], fleet: [L('عند الحركة — العربية الإيجار وصلت', 'With fleet — rented vehicle arrived'), 'ret'],
  departed: [L('الدليفري نوت طلع — في الطريق للموقع', 'Delivery notes issued — on the way'), 'in'], delivered: [L('اتسلمت في الموقع', 'Received at site'), 'in'] });
const vplanTxt = t => (t.vehicle_plan || []).filter(x => x.n > 0).map(x => `${x.n} × ${VTYPES[x.vtype] || x.vtype}`).join(' + ') || (t.vtype ? VTYPES[t.vtype] : '');
function lenSummary(items) {
  const rows = LEN_BANDS.map(([a, b, n]) => { const its = items.filter(i => nz(i.length_mm) >= a && nz(i.length_mm) < b); return { n, c: its.length, w: its.reduce((s, i) => s + nz(i.weight_kg), 0), its }; }).filter(r => r.c);
  const longest = items.reduce((m, i) => nz(i.length_mm) > nz(m?.length_mm) ? i : m, null), heaviest = items.reduce((m, i) => nz(i.weight_kg) > nz(m?.weight_kg) ? i : m, null);
  return { rows, longest, heaviest, c: items.length, w: items.reduce((s, i) => s + nz(i.weight_kg), 0) };
}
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
async function pageFleetVehicles() {
  const vs = await fetchAll(() => S.sb.from('vehicles').select('*').order('code'));
  $('#page').innerHTML = `<div class="page-head"><h1>🚛 ${L('العربيات', 'Vehicles')}</h1><div class="grow"></div>${fleetCan() ? `<button class="btn green" id="vh-new">+ ${L('عربية', 'Vehicle')}</button>` : ''}</div>
    <div class="kpis">${Object.entries(VTYPES).map(([k, v]) => `<div class="kpi"><div class="v num">${vs.filter(x => x.active !== false && x.vtype === k).length}</div><div class="l">${v}</div></div>`).join('')}</div><div id="vh-g"></div>`;
  grid($('#vh-g'), { rows: vs.filter(v => v.active !== false), footer: true, onRow: v => fleetCan() ? editFleetVehicle(v) : vehicleHistory(v), cols: [{ key: 'code', label: L('الكود', 'Code'), f: v => `<b class="ltr">${esc(v.code || '')}</b>` }, { key: 'plate', label: L('اللوحة', 'Plate'), f: v => `<b>${esc(v.plate)}</b>` },
    { key: 'vtype', label: L('النوع', 'Type'), f: v => esc(VTYPES[v.vtype] || v.vtype || '') }, { key: 'make_model', label: L('الموديل', 'Model') },
    { key: 'status', label: L('الحالة', 'Status'), f: v => `<span class="pill ${VST[v.status || 'available']?.[1]}">${esc(VST[v.status || 'available']?.[0])}</span>` }, { key: 'reg_expiry', label: L('الاستمارة', 'Registration'), f: v => expPill2(v.reg_expiry) },
    { key: 'insurance_expiry', label: L('التأمين', 'Insurance'), f: v => expPill2(v.insurance_expiry) }, { key: 'inspection_expiry', label: L('الفحص الدوري', 'Inspection'), f: v => expPill2(v.inspection_expiry) }] });
  if ($('#vh-new')) $('#vh-new').onclick = () => editFleetVehicle(null);
}
async function editFleetVehicle(v) {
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
}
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
async function pageFleetAlerts() {
  const st = await expStages(), list = (await collectExpiries()).filter(x => x.area === 'fleet');
  $('#page').innerHTML = `<div class="page-head"><h1>🪪 ${L('تنبيهات الوثائق — العربيات والسواقين', 'Document alerts — vehicles and drivers')}</h1></div>
    <div class="card"><p class="muted">${L('التنبيه بيوصل قبل الانتهاء بـ', 'Alerts go out')} ${st.join(' / ')} ${L('يوم، وبعد الانتهاء.', 'days before, and on expiry.')}</p>${expTableHtml(list)}</div>`;
  $$('[data-xp]').forEach(r => r.onclick = () => go(r.dataset.xp === 'fleet_alerts' ? 'fleet_vehicles' : r.dataset.xp));
}

// ── from r7.js ──
{ const base = editDriver; editDriver = async function (d) {
    await base(d);
    try { const box = lastModal().bg; if (!box) return;
      if (!d) { const e = $('#dv-e', box); if (e) e.closest('.field').remove(); const x = $('#dv-x', box); if (x) { x.checked = true; x.disabled = true; }
        $('.modal-h h3', box).textContent = '🧑‍✈️ ' + L('سواق خارجي (عربية إيجار)', 'External driver (rented vehicle)');
        $('.modal-b', box).insertAdjacentHTML('afterbegin', `<div class="msg wait">${L('سواقين الشركة بيضيفهم HR كموظفين بوظيفة Driver أو Crane Operator — وبيظهروا هنا لوحدهم. هنا بتضيف سواق خارجي بس.', 'Company drivers are added by HR as employees (Driver / Crane Operator) and show here automatically. Here you add an external driver only.')}</div>`); }
      else if (d.employee_id && !d.external) { ['dv-e', 'dv-n', 'dv-na', 'dv-i', 'dv-ie', 'dv-x'].forEach(id => { const f = $('#' + id, box); if (f) f.disabled = true; });
        $('.modal-b', box).insertAdjacentHTML('afterbegin', `<div class="msg in">👤 ${L('موظف في الشركة — الاسم والإقامة من HR. تقدر تحدّث الرخصة وأوراقها هنا.', 'Company employee — name and iqama come from HR. You can update the licence and its papers here.')}</div>`); }
    } catch (e) { console.warn(e); } }; }

// ── from r12.js ──
function mapsLL(url) { const s = String(url || ''); let m = s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; }
Object.assign(TR_ST, { loading: [L('عند المخزن — التحميل على العربيات', 'With the store — loading the vehicles'), 'ret'] });
function lenTable(items, t, canTick) { const s = lenSummary(items.filter(i => i.kind !== 'bolt')), b = items.filter(i => i.kind === 'bolt'), C = new Set((t.checked || []).map(Number));
  const rowsOf = (its, kind) => `<table class="lines"><thead><tr><th>✓</th><th>Mark</th><th>${kind === 'bolt' ? L('الصنف', 'Item') : 'Profile'}</th>${kind === 'bolt' ? `<th>${L('الكمية', 'Qty')}</th>` : '<th>Length</th><th>Weight kg</th>'}</tr></thead><tbody>
    ${its.map(i => `<tr><td><input type="checkbox" data-ck="${i.id}" ${C.has(i.id) ? 'checked' : ''} ${canTick ? '' : 'disabled'}></td><td class="ltr"><b>${esc(i.mark)}</b>${kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(kind === 'bolt' ? (i.description || '') : (i.profile || ''))}</td>${kind === 'bolt' ? `<td class="num">${fmt(i.qty)}</td>` : `<td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>`}</tr>`).join('')}</tbody></table>`;
  return `<table class="grid ls"><thead><tr><th>${L('الطول', 'Length')}</th><th>${L('عدد القطع', 'Pieces')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('اتشيك', 'Checked')}</th></tr></thead><tbody>
    ${s.rows.map((r, i) => `<tr class="ls-r" data-lr="${i}" style="cursor:pointer"><td>▸ ${r.n}</td><td class="num">${fmt(r.c)}</td><td class="num">${fmt(r.w / 1000, 3)} t</td><td class="num">${r.its.filter(x => C.has(x.id)).length}/${r.c}</td></tr><tr class="hidden" id="lr-${i}"><td colspan="4">${rowsOf(r.its, 'a')}</td></tr>`).join('')}
    ${b.length ? `<tr class="ls-r" data-lr="b" style="cursor:pointer"><td>▸ Bolts</td><td class="num">${fmt(b.length)} ${L('بند', 'lines')}</td><td></td><td class="num">${b.filter(x => C.has(x.id)).length}/${b.length}</td></tr><tr class="hidden" id="lr-b"><td colspan="4">${rowsOf(b, 'bolt')}</td></tr>` : ''}</tbody>
    <tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(s.c)}</td><td class="num">${fmt(s.w / 1000, 3)} t</td><td class="num">${items.filter(x => C.has(x.id)).length}/${items.length}</td></tr></tfoot></table>`; }
function wireLenTable(el, t, after) { $$('[data-lr]', el).forEach(r => r.onclick = () => $('#lr-' + r.dataset.lr, el).classList.toggle('hidden'));
  $$('[data-ck]', el).forEach(c => c.onchange = async () => { const C = new Set((t.checked || []).map(Number)); c.checked ? C.add(Number(c.dataset.ck)) : C.delete(Number(c.dataset.ck)); t.checked = [...C];
    await S.sb.from('transport_requests').update({ checked: t.checked }).eq('id', t.id); after && after(); }); }
const inMod = g => ME().role !== 'admin' || PAGES[S.page]?.g === g;
async function openTrip(id, after) {
  const [{ data: t }, tvs] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('trip_vehicles').select('*').eq('tr_id', id).order('seq')).catch(() => [])]);
  if (!t) return toast(L('الطلب مش موجود', 'Request not found'), true);
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', (t.item_ids || []).length ? t.item_ids : [0]).order('mark').order('piece_no')).catch(() => []);
  const st = TR_ST[t.status] || [t.status, 'gray'], s = lenSummary(items.filter(i => i.kind !== 'bolt'));
  const loadedTo = {}; tvs.forEach(v => (v.item_ids || []).forEach(x => { loadedTo[x] = v; }));
  const step = (ok, lbl, who, at) => `<div class="tl-s ${ok ? 'ok' : ''}"><b>${ok ? '✔' : '○'} ${lbl}</b>${who ? `<span>${esc(who)}</span>` : ''}${at ? `<span class="num muted">${esc(dtL(at))}</span>` : ''}</div>`;
  const m = modal({ wide: true, title: `🚚 ${t.tr_no || ''} — ${t.project_no} — ${st[0]}`, body: `
      <div class="tl-steps">${step(true, L('طلب مدير المشروع', 'PM request'), t.requested_by_name, t.created_at)}${step(!!t.prod_by_name, L('موافقة الإنتاج', 'Production OK'), t.prod_by_name, t.prod_at)}
        ${step(!!t.store_by_name, L('المخزن — العربيات المطلوبة', 'Store — vehicles needed'), t.store_by_name, t.store_at)}${step(!!t.fleet_by_name, L('الحركة — العربيات والسواقين', 'Fleet — vehicles & drivers'), t.fleet_by_name, t.fleet_at)}
        ${step(!!t.issued_at, L('المخزن — التحميل والدليفري نوت', 'Store — loading & DNs'), t.load_by_name, t.issued_at)}${step(t.status === 'delivered', L('الاستلام في الموقع', 'Received at site'), '', t.delivered_at)}</div>
      <div class="form-grid ro"><div><label>${L('الوجهة', 'Destination')}</label>${esc(t.destination || '')}</div><div><label>${L('مطلوب يوصل', 'Needed on')}</label>${esc(t.needed_date || '')}</div>
        <div><label>${L('الكمية', 'Quantity')}</label>${fmt(items.filter(i => i.kind !== 'bolt').length)} ${L('قطعة', 'pcs')} — <b class="num">${fmt(s.w / 1000, 3)} t</b>${items.some(i => i.kind === 'bolt') ? ` + ${items.filter(i => i.kind === 'bolt').length} Bolts` : ''}</div><div><label>${L('العربيات المقترحة', 'Proposed vehicles')}</label>${esc(vplanTxt(t) || '—')}</div>
        ${t.location_url ? `<div class="span2"><label>📍 Location</label><a class="link ltr" href="${esc(t.location_url)}" target="_blank">🗺 ${L('افتح على الخريطة', 'Open on the map')}</a></div>` : ''}</div>
      ${t.notes ? `<p>📝 ${esc(t.notes)}</p>` : ''}${t.store_note ? `<p>📦 ${L('ملاحظة المخازن', 'Store note')}: ${esc(t.store_note)}</p>` : ''}
      <details ${['prod_ok', 'loading'].includes(t.status) ? 'open' : ''}><summary><b>📏 ${L('التحميلة حسب الطول', 'Load by length')}</b> <span class="muted">${L('دوس على أي سطر يفتح القطع', 'click a row to see its pieces')}</span></summary><div id="tp-len">${lenTable(items, t, isStore() && ['prod_ok', 'store_ok', 'loading'].includes(t.status))}</div></details>
      ${tvs.length ? `<h3 class="sec">🚛 ${L('العربيات', 'Vehicles')}</h3>${tvs.map(v => `<div class="veh-ro"><b>${v.seq}. ${esc(VTYPES[v.vtype] || v.vtype || '')} — ${esc(v.plate || '')}</b> ${v.rented ? `<span class="pill gray">${L('من برا', 'external')}</span>` : ''}
          <span>${esc(v.driver_name || '')}</span> <span class="muted">${fmt((v.item_ids || []).length)} ${L('قطعة', 'pcs')}</span>${v.dn_id ? ` <button class="btn ghost sm" data-dn="${v.dn_id}">🖨 ${L('الدليفري نوت', 'Delivery note')}</button>` : ''}</div>`).join('')}` : ''}
      <div id="tp-act"></div>`, foot: `${isCEO() ? ceoBtn('transport_requests', id) : ''}` });
  wireLenTable($('#tp-len', m.el), t);
  $$('[data-dn]', m.el).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.dn)).single(); if (dn) printDN(dn); });
  const A = $('#tp-act', m.el);
  const done = async (patch, ev, msg, who, kind) => { const { error } = await S.sb.from('transport_requests').update(patch).eq('id', id); if (error) return fail(error);
    if (ev) await logEvent({ pcode: t.project_no }, 'trip:' + ev, `${t.tr_no} ${msg || ''}`); if (who) await notify(who, `🚚 ${t.tr_no} ${t.project_no}: ${msg}`, { project_no: t.project_no, kind: kind || 'fleet', ref: id });
    m.close(); refreshInbox(); after ? after() : go(S.page); };
  // 1. production
  if (t.status === 'requested' && isProd() && inMod('fab')) { A.innerHTML = `<div class="act-box"><b>${L('مطلوب موافقتك على شحن الكمية دي', 'Your approval is needed to ship this load')}</b><div><button class="btn green" id="tp-p">✔ ${L('موافقة الإنتاج', 'Production OK')}</button> <button class="btn red" id="tp-px">✖ ${L('رفض', 'Reject')}</button></div></div>`;
    $('#tp-p', A).onclick = async () => (await mySign()) && done({ status: 'prod_ok', prod_by: S.user?.id || null, prod_by_name: myName(), prod_at: nowIso() }, 'prod_ok', L('الإنتاج وافق — مطلوب مراجعة التحميلة وتحديد العربيات', 'production OK — review the load and choose the vehicles'), 'storekeeper', 'store_ship');
    $('#tp-px', A).onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (n) done({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + n }, 'cancelled', L('الإنتاج رفض', 'production rejected') + ': ' + n, 'pm', 'pm'); }; }
  // 2. store: vehicle types + numbers
  if (t.status === 'prod_ok' && isStore() && inMod('store')) {
    const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: nz(s.longest?.length_mm) > 9000 ? 'trailer' : 'truck', n: Math.max(1, Math.ceil(s.w / 25000)) }]).map(x => ({ ...x }));
    const draw = () => { $('#vp-rows', A).innerHTML = plan.map((x, i) => `<div class="vp-row"><select data-vp="${i}" data-k="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === x.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select>
        <input type="number" min="1" step="1" data-vp="${i}" data-k="n" value="${x.n}" style="width:80px"> <span class="del-line" data-vpx="${i}">✕</span></div>`).join('');
      $$('[data-vp]', A).forEach(e => e.onchange = e.oninput = () => { const x = plan[Number(e.dataset.vp)]; x[e.dataset.k] = e.dataset.k === 'n' ? Math.max(0, Math.round(nz(e.value))) : e.value; });
      $$('[data-vpx]', A).forEach(e => e.onclick = () => { plan.splice(Number(e.dataset.vpx), 1); draw(); }); };
    A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات اللي محتاجها من الحركة — النوع والعدد', 'Vehicles you need from fleet — type and number')}</b><div id="vp-rows"></div>
      <button class="btn ghost sm" id="vp-add">+ ${L('نوع تاني', 'Another type')}</button><div class="field"><label>${L('ملاحظة للحركة (اختياري)', 'Note for fleet (optional)')}</label><input id="vp-n" value="${esc(t.store_note || '')}"></div>
      <div><button class="btn green" id="vp-ok">✔ ${L('موافقة — ابعت لمدير الحركة', 'OK — send to fleet')}</button> <button class="btn red" id="vp-x">✖ ${L('رجّع للإنتاج', 'Return to production')}</button></div></div>`;
    draw(); $('#vp-add', A).onclick = () => { plan.push({ vtype: 'truck', n: 1 }); draw(); };
    $('#vp-ok', A).onclick = () => { const p = plan.filter(x => x.n > 0); if (!p.length) return toast(L('حدد نوع وعدد العربيات', 'Choose the vehicle types and numbers'), true);
      done({ status: 'store_ok', vehicle_plan: p, vtype: p[0].vtype, store_note: $('#vp-n', A).value.trim() || null, store_by_name: myName(), store_at: nowIso() }, 'store', `${L('مطلوب', 'needed')}: ${p.map(x => `${x.n} × ${VTYPES[x.vtype]}`).join(' + ')}`, 'fleet', 'fleet'); };
    $('#vp-x', A).onclick = async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (n) done({ status: 'requested', prod_by_name: null, prod_at: null, notes: (t.notes ? t.notes + ' — ' : '') + L('المخازن', 'Store') + ': ' + n }, 'store_back', n, ['fabrication', 'dept:fabrication'], 'fab_ship'); }; }
  // 3. fleet: vehicles + drivers only
  if (['store_ok', 'fleet'].includes(t.status) && isFleet() && inMod('fleet')) await fleetPick(A, t, done);
  // 4. store: load each vehicle and issue its delivery note
  if (t.status === 'loading' && isStore() && inMod('store')) storeLoad(A, t, items, tvs, loadedTo, m, after);
  if (t.status === 'departed' && isInst() && inMod('inst')) A.innerHTML = `<div class="act-box"><b>📥 ${L('الاستلام بيتسجل من الدليفري نوت — كل عربية لوحدها', 'Receive each vehicle from its delivery note')}</b>
      <div>${tvs.filter(v => v.dn_id).map(v => `<button class="btn green sm" data-rcv="${v.dn_id}">📥 ${esc(v.plate || '')}</button>`).join(' ')}</div></div>`;
  $$('[data-rcv]', A).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.rcv)).single(); if (dn?.status === 'received') return toast(L('اتستلم قبل كده', 'Already received')); m.close(); receiveDN(dn); });
}
async function fleetPick(A, t, done) {
  const [vs, drs] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').eq('active', true).order('code')).catch(() => []), fetchAll(() => S.sb.from('drivers').select('*').eq('active', true).order('name')).catch(() => [])]);
  const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: t.vtype || 'truck', n: 1 }]).flatMap(x => Array.from({ length: Math.max(1, x.n) }, () => x.vtype));
  const V = plan.map((vt, i) => ({ seq: i + 1, vtype: vt, src: t.rent ? 'ext' : 'own', vehicle_id: '', driver: '', plate: t.rent && i === 0 ? (t.rent_vehicle || '') : '', reg_no: '', make_model: '', driver_name: t.rent && i === 0 ? (t.rent_driver || '') : '', phone: '', iqama_no: '', licence_no: '', licence_expiry: '', files: {} }));
  const dOk = d => !d.licence_expiry || d.licence_expiry >= today();
  const draw = () => { A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات والسواقين', 'Vehicles and drivers')}</b> <span class="muted">${L('عربية الشركة: اختار العربية والسواق بس — الاستمارة والإقامة والرخصة موجودين في ملفاتهم (HR / العربيات). التحميل على كل عربية بيحدده المخزن بعد كده.', 'Company vehicle: pick the vehicle and the driver only — their papers are on file (HR / vehicles). The store decides what each vehicle carries next.')}</span>
      ${V.map((v, i) => `<div class="veh" data-vi="${i}"><div class="veh-h"><b>${L('عربية', 'Vehicle')} ${i + 1}</b> — ${VTYPES[v.vtype] || ''} <select data-f="src"><option value="own" ${v.src === 'own' ? 'selected' : ''}>${L('عربية الشركة', 'Company vehicle')}</option><option value="ext" ${v.src === 'ext' ? 'selected' : ''}>${L('عربية من برا / إيجار', 'External / rented')}</option></select> ${V.length > 1 ? `<span class="del-line" data-vx="${i}">✕</span>` : ''}</div>
        <div class="form-grid">${v.src === 'own' ? `<div class="field span2"><label>${L('العربية', 'Vehicle')} *</label><select data-f="vehicle_id"><option value=""></option>${vs.map(x => `<option value="${x.id}" ${String(x.id) === String(v.vehicle_id) ? 'selected' : ''} ${['repair', 'stopped'].includes(x.status) ? 'disabled' : ''}>${esc(x.code || '')} — ${esc(x.plate || '')} — ${esc(VTYPES[x.vtype] || '')}${x.status === 'on_trip' ? ' (' + L('في رحلة', 'on a trip') + ')' : ''}</option>`).join('')}</select></div>
            <div class="field span2"><label>${L('السواق', 'Driver')} *</label><select data-f="driver"><option value=""></option>${drs.filter(d => !d.external).map(d => `<option value="${d.id}" ${String(d.id) === String(v.driver) ? 'selected' : ''} ${dOk(d) ? '' : 'disabled'}>${esc(d.name)}${dOk(d) ? '' : ' — ' + L('الرخصة منتهية', 'licence expired')}</option>`).join('')}</select></div>`
          : `<div class="field"><label>${L('النوع', 'Type')}</label><select data-f="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === v.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select></div><div class="field"><label>${L('رقم اللوحة', 'Plate')} *</label><input data-f="plate" value="${esc(v.plate)}"></div>
            <div class="field"><label>${L('رقم الاستمارة', 'Registration no.')} *</label><input data-f="reg_no" value="${esc(v.reg_no)}"></div><div class="field"><label>${L('الموديل', 'Make / model')}</label><input data-f="make_model" value="${esc(v.make_model)}"></div>
            <div class="field"><label>${L('صورة الاستمارة', 'Registration copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="registration"></div><div class="field"><label>${L('صورة العربية', 'Vehicle photo')} *</label><input type="file" accept="image/*" data-file="vehicle_photo"></div>
            <div class="field"><label>${L('اسم السواق', 'Driver name')} *</label><input data-f="driver_name" value="${esc(v.driver_name)}"></div><div class="field"><label>${L('الجوال', 'Mobile')}</label><input data-f="phone" value="${esc(v.phone)}"></div>
            <div class="field"><label>${L('رقم الإقامة / الهوية', 'Iqama / ID no.')} *</label><input data-f="iqama_no" value="${esc(v.iqama_no)}"></div><div class="field"><label>${L('رقم الرخصة', 'Licence no.')} *</label><input data-f="licence_no" value="${esc(v.licence_no)}"></div>
            <div class="field"><label>${L('انتهاء الرخصة', 'Licence expiry')}</label><input type="date" data-f="licence_expiry" value="${esc(v.licence_expiry)}"></div>
            <div class="field"><label>${L('صورة الإقامة', 'Iqama copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="iqama"></div><div class="field"><label>${L('صورة الرخصة', 'Licence copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="licence"></div>`}</div></div>`).join('')}
      <button class="btn ghost sm" id="fl-add">+ ${L('عربية كمان', 'Another vehicle')}</button>
      <div class="form-grid"><div class="field"><label>${L('ميعاد الحركة', 'Departure')}</label><input type="datetime-local" id="fl-dt" value="${esc(S._flDt || localIso(new Date(Date.now() + 36e5)))}"></div><div class="field"><label>${L('الوصول المتوقع', 'ETA')}</label><input type="datetime-local" id="fl-eta" value="${esc(S._flEta || '')}"></div></div>
      <div><button class="btn green" id="fl-ok">✔ ${L('تأكيد — للمخزن يحمّل', 'Confirm — to the store for loading')}</button></div></div>`;
    $$('.veh', A).forEach(box => { const v = V[Number(box.dataset.vi)]; $$('[data-f]', box).forEach(e => { e.onchange = () => { v[e.dataset.f] = e.value; if (['src', 'vtype'].includes(e.dataset.f)) { keep(); draw(); } }; if (e.tagName === 'INPUT') e.oninput = () => { v[e.dataset.f] = e.value; }; });
      $$('[data-file]', box).forEach(e => e.onchange = () => { v.files[e.dataset.file] = e.files; }); });
    $$('[data-vx]', A).forEach(e => e.onclick = () => { keep(); V.splice(Number(e.dataset.vx), 1); draw(); });
    $('#fl-add', A).onclick = () => { keep(); V.push({ seq: V.length + 1, vtype: V[V.length - 1]?.vtype || 'truck', src: 'own', vehicle_id: '', driver: '', files: {} }); draw(); };
    $('#fl-ok', A).onclick = () => { keep(); save(); }; };
  const keep = () => { S._flDt = $('#fl-dt', A)?.value || S._flDt; S._flEta = $('#fl-eta', A)?.value || S._flEta; };
  const save = async () => { const dt = S._flDt, eta = S._flEta; if (!dt || !eta) return toast(L('اكتب ميعاد الحركة والوصول المتوقع', 'Enter departure and ETA'), true);
    for (const [i, v] of V.entries()) { const n = `${L('عربية', 'Vehicle')} ${i + 1}: `, up = k => v.files[k]?.length;
      if (v.src === 'own') { if (!v.vehicle_id) return toast(n + L('اختار العربية', 'choose the vehicle'), true); if (!v.driver) return toast(n + L('اختار السواق', 'choose the driver'), true); }
      else { if (!v.plate || !v.reg_no || !v.driver_name || !v.iqama_no || !v.licence_no) return toast(n + L('كمّل بيانات العربية والسواق', 'complete the vehicle and driver data'), true); if (!up('registration') || !up('vehicle_photo') || !up('iqama') || !up('licence')) return toast(n + L('ارفع صور الاستمارة والعربية والإقامة والرخصة', 'upload the registration, vehicle, iqama and licence copies'), true); } }
    const btn = $('#fl-ok', A); btn.disabled = true;
    try { await S.sb.from('trip_vehicles').delete().eq('tr_id', t.id).is('dn_id', null);
      for (const [i, v] of V.entries()) { const veh = v.src === 'own' ? vs.find(y => String(y.id) === String(v.vehicle_id)) : null; let drv = v.src === 'own' ? drs.find(d => String(d.id) === String(v.driver)) : null;
        if (!drv) { const { data, error } = await S.sb.from('drivers').insert({ name: v.driver_name, phone: v.phone || null, iqama_no: v.iqama_no, licence_no: v.licence_no, licence_expiry: v.licence_expiry || null, external: true, active: true, updated_by_name: myName() }).select().single(); if (error) throw error; drv = data;
          await putRefFiles('drivers', drv.id, 'iqama', v.files.iqama); await putRefFiles('drivers', drv.id, 'licence', v.files.licence); }
        const row = { tr_id: t.id, seq: i + 1, vehicle_id: veh?.id || null, rented: !veh, vtype: veh?.vtype || v.vtype, plate: veh?.plate || v.plate, make_model: veh?.make_model || v.make_model || null, reg_no: veh?.reg_no || v.reg_no || null, reg_expiry: veh?.reg_expiry || null,
          driver_id: drv.id, driver_name: drv.name, iqama_no: drv.iqama_no || null, licence_no: drv.licence_no || null, licence_expiry: drv.licence_expiry || null, phone: drv.phone || null, item_ids: [] };
        const { data: tv, error: e1 } = await S.sb.from('trip_vehicles').insert(row).select().single(); if (e1) throw e1;
        if (!veh) { await putRefFiles('trip_vehicles', tv.id, 'registration', v.files.registration); await putRefFiles('trip_vehicles', tv.id, 'vehicle_photo', v.files.vehicle_photo); } }
      S._flDt = S._flEta = null;
      await done({ status: 'loading', fleet_by_name: myName(), fleet_at: nowIso(), depart_at: new Date(dt).toISOString(), eta: new Date(eta).toISOString() }, 'fleet', `${V.length} ${L('عربية جاهزة — حمّل وحدد كل عربية شايلة إيه', 'vehicles ready — load and set what each one carries')}`, ['storekeeper', 'dept:store'], 'store_ship');
    } catch (e) { fail(e); btn.disabled = false; } };
  draw();
}
function storeLoad(A, t, items, tvs, loadedTo, m, after) {
  const free = () => items.filter(i => !loadedTo[i.id] || !(loadedTo[i.id].item_ids || []).includes(i.id));
  let cur = tvs.find(v => !v.dn_id)?.id || tvs[0]?.id;
  const draw = () => { const v = tvs.find(x => x.id === cur), fr = items.filter(i => !Object.values(tvs).some(x => (x.item_ids || []).includes(i.id))), on = items.filter(i => (v?.item_ids || []).includes(i.id));
    A.innerHTML = `<div class="act-box"><b>📦 ${L('التحميل — حدد كل عربية شايلة إيه (ممكن بعد التحميل عشان تأكد اللي اتحمل فعلاً)', 'Loading — set what each vehicle carries (can be after loading, to confirm what was loaded)')}</b>
      <div class="tabs">${tvs.map(x => `<a data-tv="${x.id}" class="${x.id === cur ? 'active' : ''}">${x.seq}. ${esc(x.plate || '')} — ${esc(x.driver_name || '')} (${(x.item_ids || []).length})${x.dn_id ? ' ✔ DN' : ''}</a>`).join('')}</div>
      ${v ? `<div class="grid2"><div><h4>${L('على العربية دي', 'On this vehicle')} (${on.length}) — <span class="num">${fmt(on.filter(i => i.kind !== 'bolt').reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 3)} t</span></h4>
          <div class="tbl-wrap" style="max-height:300px"><table class="grid"><thead><tr><th></th><th>Mark</th><th>Profile</th><th>Length</th><th>kg</th></tr></thead><tbody>${on.map(i => `<tr><td>${v.dn_id ? '' : `<span class="del-line" data-off="${i.id}">✕</span>`}</td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.kind === 'bolt' ? 'Bolts ×' + fmt(i.qty) : i.profile || '')}</td><td class="num">${i.kind === 'bolt' ? '' : fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td></tr>`).join('')}</tbody></table></div>
          ${v.dn_id ? `<div class="msg ok">✔ ${L('الدليفري نوت طلع', 'Delivery note issued')}</div>` : `<button class="btn green" id="ld-dn" ${on.length ? '' : 'disabled'}>🖨 ${L('اطلع الدليفري نوت للعربية دي', 'Issue the delivery note for this vehicle')}</button>`}</div>
        <div><h4>${L('لسه ما اتحملش', 'Not loaded yet')} (${fr.length})</h4>${v.dn_id ? '' : `<div class="tbl-wrap" style="max-height:300px"><table class="grid"><thead><tr><th></th><th>Mark</th><th>Profile</th><th>Length</th><th>kg</th></tr></thead><tbody>
          ${fr.map(i => { const qok = i.kind !== 'assembly' || qcOf(i, 'ship')?.st === 'ok'; return `<tr data-m="${esc(String(i.mark).toLowerCase())}"><td>${qok ? `<input type="checkbox" data-id="${i.id}">` : `<span class="pill ret" title="${L('مستنية QC — فحص قبل الشحن', 'waiting for QC — check before shipping')}">QC</span>`}</td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.kind === 'bolt' ? 'Bolts ×' + fmt(i.qty) : i.profile || '')}</td><td class="num">${i.kind === 'bolt' ? '' : fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td></tr>`; }).join('')}</tbody></table></div>
          <button class="btn green sm" id="ld-on" ${fr.length ? '' : 'disabled'}>⬅ ${L('حمّل المحدد على العربية', 'Load the selected on this vehicle')}</button>`}</div></div>` : ''}
      ${tvs.every(x => x.dn_id) || !items.length ? '' : `<div style="margin-top:8px">${fr.length && tvs.some(x => x.dn_id) ? `<button class="btn ghost sm" id="ld-defer">⏭ ${L('أجّل الباقي (يرجع جاهز للشحن)', 'Postpone the rest (back to ready)')} (${fr.length})</button>` : ''}</div>`}</div>`;
    $$('[data-tv]', A).forEach(a => a.onclick = () => { cur = Number(a.dataset.tv); draw(); });
    const setIds = async ids => { v.item_ids = ids; const { error } = await S.sb.from('trip_vehicles').update({ item_ids: ids }).eq('id', v.id); if (error) fail(error); draw(); };
    $$('[data-off]', A).forEach(x => x.onclick = () => setIds((v.item_ids || []).filter(i => i !== Number(x.dataset.off))));
    $('#ld-on', A)?.addEventListener('click', () => { const ids = $$('[data-id]:checked', A).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true); setIds([...(v.item_ids || []), ...ids]); });
    $('#ld-dn', A)?.addEventListener('click', async () => { if (!(await mySign())) return; if (!(await confirmBox(`${L('إصدار الدليفري نوت لـ', 'Issue the delivery note for')} ${v.plate} — ${on.length} ${L('بند', 'items')}؟`))) return;
      try { const { data: no } = await S.sb.rpc('next_dn_no');
        const { data: dn, error } = await S.sb.from('delivery_notes').insert({ dn_no: no || ('DN-' + Date.now()), project_no: t.project_no, to_place: t.destination, driver_name: v.driver_name, driver_iqama: v.iqama_no || null, truck_no: v.plate, driver_phone: v.phone || null,
          vehicle_desc: [VTYPES[v.vtype], v.make_model].filter(Boolean).join(' — '), reg_no: v.reg_no, licence_no: v.licence_no || null, eta: t.eta || null, tr_id: t.id, trip_vehicle_id: v.id, notes: t.tr_no, status: 'issued', location_url: t.location_url || null }).select().single(); if (error) throw error;
        await S.sb.from('trip_vehicles').update({ dn_id: dn.id }).eq('id', v.id); v.dn_id = dn.id;
        const ids = v.item_ids || []; for (let k = 0; k < ids.length; k += 300) { const { error: e2 } = await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: nowIso() }).in('id', ids.slice(k, k + 300)); if (e2) throw e2; }
        if (v.vehicle_id) await S.sb.from('vehicles').update({ status: 'on_trip' }).eq('id', v.vehicle_id);
        await logEvent({ pcode: t.project_no }, 'trip:dn', `${t.tr_no} — DN ${dn.dn_no} — ${v.plate} — ${ids.length}`);
        const left = items.filter(i => !tvs.some(x => (x.item_ids || []).includes(i.id))).length;
        const allOut = tvs.every(x => x.dn_id) && !left;
        if (allOut) { await S.sb.from('transport_requests').update({ status: 'departed', issued_at: nowIso(), load_by_name: myName() }).eq('id', t.id);
          await logEvent({ pcode: t.project_no }, 'trip:departed', `${t.tr_no} — ${L('التحميل خلص وكل الدليفري نوت طلعت', 'loading done, all delivery notes issued')} (${myName()})`);
          await notify(['installation', 'pm', 'fleet'], `🚚 ${t.tr_no} ${t.project_no}: ${L('المخزن خلّص التحميل', 'the store finished loading')} — ${tvs.length} ${L('دليفري نوت اتصدر — مستني اعتماد الجودة ومدير المصنع قبل الخروج', 'delivery notes issued — waiting for QC & factory approval before leaving')}`, { project_no: t.project_no, kind: 'inst_ship', ref: t.id }); }
        else await notify(['installation', 'fleet'], `🚚 ${t.tr_no} ${t.project_no}: DN ${dn.dn_no} — ${v.plate} ${L('اتحملت — مستنية اعتماد الجودة ومدير المصنع', 'loaded — waiting for QC & factory approval')}`, { project_no: t.project_no, kind: 'inst_ship', ref: t.id });
        printDN(dn); refreshInbox();
        // show the new state right away: the trip window reopens with the step ticked
        m.close(); await openTrip(t.id, after);
        if (allOut) modal({ title: '✔ ' + L('التحميل خلص', 'Loading done'), body: `<p>${L('التحميل خلص وكل الدليفري نوت طلعت.', 'Loading is done and all delivery notes are issued.')} <b class="ltr">${esc(t.tr_no)}</b></p><p class="muted">${L('الدليفري نوت راحت لمدير الجودة ومدير المصنع يمضوا عليها. أول ما الاتنين يمضوا العربية تطلع، والتركيبات ومدير المشروع والحركة يتبلغوا لوحدهم.', 'The delivery notes went to the QC manager and the factory manager to sign. As soon as both sign, the truck can leave and installation, the PM and fleet are told automatically.')}</p>` });
        else toast(`✔ DN ${dn.dn_no} — ${L('كمّل العربيات الباقية', 'carry on with the other vehicles')}`);
      } catch (e) { fail(e); } });
    $('#ld-defer', A)?.addEventListener('click', async () => { const fr2 = items.filter(i => !tvs.some(x => (x.item_ids || []).includes(i.id))); if (!(await confirmBox(`${fr2.length} ${L('بند هيترجع جاهز للشحن في طلب نقل جديد. تكمل؟', 'items go back to ready for a new request. Continue?')}`))) return;
      const keepIds = (t.item_ids || []).filter(x => !fr2.some(i => i.id === x)); const all = tvs.every(x => x.dn_id);
      await S.sb.from('transport_requests').update({ item_ids: keepIds, ...(all ? { status: 'departed', issued_at: nowIso(), load_by_name: myName() } : {}) }).eq('id', t.id);
      await logEvent({ pcode: t.project_no }, 'note', `${t.tr_no}: ${fr2.length} ${L('بند اتأجل', 'items postponed')}`); m.close(); refreshInbox(); after ? after() : go(S.page); });
  };
  draw();
}

// ── from r14.js ──
const GPS = { at: 0, data: null, err: null, busy: null };
async function gpsCall(a, body) {
  const cfg = await window.desktop.getConfig(); const { data } = await S.sb.auth.getSession();
  const r = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, '')}/functions/v1/fleet-gps?a=${a}`, { method: 'POST', body: JSON.stringify(body || {}),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || ''), apikey: cfg.supabaseKey } });
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  return j;
}
async function gpsLive(force) {
  if (!force && GPS.data && Date.now() - GPS.at < 40000) return GPS.data;
  if (GPS.busy) return GPS.busy;
  GPS.busy = (async () => {
    try { const j = await gpsCall('live'); if (j.error) { GPS.err = j.error; return null; } GPS.data = j; GPS.at = Date.now(); GPS.err = null; return j; }
    catch (e) { GPS.err = e.message; return null; } finally { GPS.busy = null; }
  })();
  return GPS.busy;
}
const gpsKeyMissing = () => GPS.err === 'NIBRAS_API_KEY_MISSING';
async function factoryLoc() {
  try { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'factory_loc').maybeSingle(); const v = data?.value || {}; return v.lat != null && v.lng != null ? { lat: Number(v.lat), lng: Number(v.lng), name: v.name || 'RAFCO' } : null; }
  catch (e) { return null; }
}
const GST = { moving: [L('ماشية', 'Moving'), 'in'], stopped: [L('واقفة', 'Stopped'), 'gray'], idle: [L('واقفة والموتور شغال', 'Idle'), 'ret'] };
const gstPill = v => { const s = v.gps_status || v.status; const k = s === 'moving' ? 'moving' : (v.gps_ign || v.ignition) === 'on' ? 'idle' : 'stopped'; return `<span class="pill ${GST[k][1]}">${GST[k][0]}</span>`; };
const agoMin = t => t ? Math.round((Date.now() - new Date(t).getTime()) / 60000) : null;
const agoTxt = t => { const m = agoMin(t); if (m == null) return '—'; if (m < 1) return L('دلوقتي', 'now'); if (m < 60) return `${L('من', '')} ${m} ${L('دقيقة', 'min ago')}`; const h = Math.floor(m / 60); return h < 48 ? `${L('من', '')} ${h} ${L('ساعة', 'h ago')}` : String(t).slice(0, 10); };
const gpsHM = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function oilInfo(v) {
  const iv = Number(v.oil_interval_km || 5000), odo = v.odometer_km != null ? Number(v.odometer_km) : null;
  if (v.oil_last_km == null) return { next: null, left: null, html: `<span class="muted">${L('سجّل آخر تغيير', 'record last change')}</span>` };
  const next = Number(v.oil_last_km) + iv, left = odo == null ? null : next - odo;
  const cls = left == null ? 'gray' : left <= 0 ? 'out' : left <= 500 ? 'ret' : 'in';
  return { next, left, html: `<span class="pill ${cls}">${left == null ? fmt(next) + ' km' : left <= 0 ? L('متأخر', 'overdue') + ' ' + fmt(-left) + ' km' : L('فاضل', 'in') + ' ' + fmt(left) + ' km'}</span>` };
}
async function siteFromLink(url, pno) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  S._llCache = S._llCache || {}; if (url in S._llCache) return S._llCache[url];
  let ll = null; try { const r = await gpsCall('resolve', { url, project_no: pno }); if (r?.ok) ll = { lat: Number(r.lat), lng: Number(r.lng) }; } catch (e) { console.warn('resolve', e); }
  S._llCache[url] = ll; return ll;
}
async function roadTrips(filter = {}) {
  let q = S.sb.from('transport_requests').select('*').eq('status', 'departed');
  if (filter.project_no) q = q.eq('project_no', filter.project_no);
  const trs = (await q.order('id')).data || [];
  if (!trs.length) return [];
  await gpsLive();
  const ids = trs.map(t => t.id), pnos = [...new Set(trs.map(t => t.project_no))];
  const [tvs, prj, fac] = await Promise.all([
    S.sb.from('trip_vehicles').select('id,tr_id,seq,vehicle_id,rented,plate,vtype,driver_name').in('tr_id', ids).then(r => r.data || [], () => []),
    S.sb.from('projects').select('project_no,name,site_lat,site_lng,site_map').in('project_no', pnos).then(r => r.data || [], () => []), factoryLoc()]);
  const vids = [...new Set([...tvs.map(x => x.vehicle_id), ...trs.map(t => t.vehicle_id)].filter(Boolean))];
  const vs = vids.length ? ((await S.sb.from('vehicles').select('id,code,plate,gps_imei,gps_lat,gps_lng,gps_speed,gps_status,gps_ign,gps_at').in('id', vids)).data || []) : [];
  const out = [];
  for (const t of trs) {
    const P = prj.find(p => p.project_no === t.project_no) || {};
    let dest = P.site_lat != null ? { lat: Number(P.site_lat), lng: Number(P.site_lng) } : (typeof mapsLL === 'function' ? (mapsLL(P.site_map) || mapsLL(t.location_url)) : null);
    if (!dest) dest = await siteFromLink(P.site_map || t.location_url, t.project_no);
    const legs = tvs.filter(x => x.tr_id === t.id); if (!legs.length) legs.push({ vehicle_id: t.vehicle_id, rented: !!t.rent, plate: t.rent_vehicle || '' });
    for (const lg of legs) {
      const v = vs.find(x => x.id === lg.vehicle_id);
      const pos = v && v.gps_lat != null ? { lat: Number(v.gps_lat), lng: Number(v.gps_lng) } : null;
      let from = t.gps_from_lat != null ? { lat: Number(t.gps_from_lat), lng: Number(t.gps_from_lng) } : fac;
      if (!from && pos) { from = pos; S.sb.from('transport_requests').update({ gps_from_lat: pos.lat, gps_from_lng: pos.lng }).eq('id', t.id).then(() => {}, () => {}); t.gps_from_lat = pos.lat; t.gps_from_lng = pos.lng; }
      const r = { t, lg, v, P, dest, from, pos };
      if (pos && dest) {
        const total = from ? geoDist(from, dest) : null, rem = geoDist(pos, dest);
        r.remKm = rem * 1.25 / 1000;                 // road ≈ 1.25 × straight line
        r.pct = total ? Math.max(0, Math.min(1, 1 - rem / Math.max(total, 1))) : null;
        const sp = Number(v.gps_speed || 0), useSp = sp > 15 ? sp : 70;
        r.speed = sp; r.etaH = r.remKm / useSp; r.eta = new Date(Date.now() + r.etaH * 3600000);
        r.arrived = rem < 1500;
        if (r.arrived && !t.gps_arrived_at) { t.gps_arrived_at = new Date().toISOString();
          S.sb.from('transport_requests').update({ gps_arrived_at: t.gps_arrived_at }).eq('id', t.id).then(() => {}, () => {});
          notify(['pm', 'installation', 'fleet'], `📍 ${t.tr_no || ''} ${t.project_no}: ${L('العربية وصلت الموقع (GPS)', 'the truck reached the site (GPS)')} — ${v.code || v.plate}`, { project_no: t.project_no, kind: 'fleet', ref: t.id }); }
      }
      out.push(r);
    }
  }
  return out;
}
function roadHtml(list) {
  if (!list.length) return '';
  return `<div class="roads">${list.map(r => { const { t, lg, v, P } = r; const pct = r.pct != null ? Math.round(r.pct * 100) : (r.arrived ? 100 : 0);
    const name = v ? (v.code ? v.code + ' — ' : '') + (v.plate || '') : (lg.plate || L('عربية إيجار', 'rented vehicle'));
    let foot;
    if (!v || !v.gps_imei) foot = `<span class="muted">${lg.rented || !v ? L('عربية إيجار — مفيش GPS', 'Rented vehicle — no GPS') : L('العربية دي مش مربوطة بجهاز GPS', 'This vehicle has no GPS device linked')}</span>`;
    else if (!r.pos) foot = `<span class="muted">${L('مفيش إشارة GPS لسه', 'No GPS signal yet')}</span>`;
    else if (!r.dest) foot = `<span class="neg">${L('حدد لينك موقع المشروع (Google Maps) عشان نحسب الوصول', 'Set the project site location (Google Maps link) to compute the arrival')}</span>`;
    else if (r.arrived) foot = `<b class="pos">📍 ${L('وصلت الموقع', 'Reached the site')}</b>`;
    else foot = `${gstPill(v)} <b class="ltr">${fmt(r.speed || 0, 0)} km/h</b> · ${L('فاضل حوالي', 'about')} <b class="ltr">${fmt(r.remKm, 0)} km</b>`;
    const stale = v?.gps_at && agoMin(v.gps_at) > 15 ? ` <span class="pill ret">${L('آخر إشارة', 'last signal')} ${agoTxt(v.gps_at)}</span>` : '';
    return `<div class="road" data-trip="${t.id}"><div class="road-h"><b class="ltr">🚚 ${esc(t.tr_no || '')}</b> <span>${esc(t.project_no)} ${esc(P.name || (typeof pname === 'function' ? pname(t.project_no) : ''))}</span><span class="muted">· ${esc(name)}${lg.driver_name ? ' · ' + esc(lg.driver_name) : ''}</span>
        <div class="grow"></div>${r.eta && !r.arrived ? `<span class="road-eta">⏱ ${L('الوصول المتوقع', 'ETA')} <b class="ltr">${gpsHM(r.eta)}</b> <span class="muted">(${r.etaH < 1 ? Math.max(1, Math.round(r.etaH * 60)) + ' ' + L('دقيقة', 'min') : fmt(r.etaH, 1) + ' ' + L('ساعة', 'h')})</span></span>` : ''}</div>
      <div class="road-line"><span class="rp">🏭 ${L('المصنع', 'Factory')}</span><div class="rl"><div class="rl-fill" style="width:${pct}%"></div><span class="rl-truck ${r.speed > 5 ? 'go' : ''}" style="inset-inline-start:${pct}%">🚚</span></div><span class="rp">📍 ${L('الموقع', 'Site')}</span></div>
      <div class="road-f">${foot}${stale}</div></div>`; }).join('')}</div>`;
}
async function roadInto(el, filter) {
  if (!el) return;
  try { const list = await roadTrips(filter); el.innerHTML = list.length ? `<h3 class="sec">🛰 ${L('شحنات على الطريق دلوقتي', 'Shipments on the road now')}</h3>${roadHtml(list)}` : '';
    $$('[data-trip]', el).forEach(d => d.onclick = () => typeof openTrip === 'function' && openTrip(Number(d.dataset.trip))); } catch (e) { console.warn(e); }
}
async function needLeaflet() {
  if (!document.querySelector('link[data-lz="leaflet.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'leaflet.css'; l.dataset.lz = 'leaflet.css'; document.head.appendChild(l); }
  await loadScript('leaflet.js');
}
async function pageFleetGps() {
  const P = $('#page'); const ed = fleetCan();
  P.innerHTML = `<div class="page-head"><h1>🛰 ${L('التتبع المباشر (نبراس)', 'Live tracking (Nibras)')}</h1><div class="grow"></div>
      <span class="muted" id="gp-at"></span><button class="btn ghost" id="gp-ref">⟳ ${L('تحديث', 'Refresh')}</button>${ed ? `<button class="btn ghost" id="gp-fac">🏭 ${L('موقع المصنع', 'Factory location')}</button>` : ''}</div>
    <div id="gp-msg"></div><div id="gp-road"></div><div id="gp-map" class="gp-map"></div><div id="gp-g"></div><div id="gp-un"></div>`;
  let map = null, layer = null, track = null;
  try { await needLeaflet(); } catch (e) { $('#gp-map').innerHTML = `<div class="msg warn">${L('الخريطة مش متاحة', 'Map unavailable')}</div>`; }
  async function draw(force) {
    $('#gp-at').textContent = L('جاري التحديث…', 'Updating…');
    const j = await gpsLive(force);
    if (!j) {
      $('#gp-at').textContent = '';
      $('#gp-msg').innerHTML = gpsKeyMissing() ? `<div class="msg warn">🔑 ${L('لسه مفتاح نبراس مش متضاف. ضيفه في Supabase › Edge Functions › Secrets باسم', 'The Nibras key is not added yet. Add it in Supabase › Edge Functions › Secrets as')} <b class="ltr">NIBRAS_API_KEY</b></div>`
        : `<div class="msg warn">⚠ ${L('مش قادر أوصل لنبراس:', 'Cannot reach Nibras:')} <span class="ltr">${esc(GPS.err || '')}</span></div>`;
      return;
    }
    $('#gp-msg').innerHTML = '';
    const [vs, fac] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').order('code')), factoryLoc()]);
    const act = vs.filter(v => v.active !== false);
    $('#gp-at').textContent = L('آخر تحديث', 'Updated') + ' ' + gpsHM(new Date());
    // map
    if (window.L && $('#gp-map')) {
      if (!map) { map = window.L.map('gp-map', { zoomControl: true }); window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(map); }
      if (layer) layer.remove(); layer = window.L.layerGroup().addTo(map); const pts = [];
      for (const d of j.devices) { if (d.lat == null) continue; const v = vs.find(x => x.id === d.vehicle_id); const col = d.status === 'moving' ? '#16a34a' : d.ignition === 'on' ? '#f59e0b' : '#64748b';
        window.L.circleMarker([d.lat, d.lng], { radius: 9, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(layer)
          .bindTooltip(`<b>${esc(v ? (v.code || '') + ' ' + (v.plate || '') : d.name || d.plate || d.imei)}</b><br>${fmt(d.speed || 0, 0)} km/h · ${esc(d.heading || '')}`, { direction: 'top' }); pts.push([d.lat, d.lng]); }
      if (fac) { window.L.circleMarker([fac.lat, fac.lng], { radius: 11, color: '#1e3a8a', weight: 3, fillColor: '#fff', fillOpacity: 1 }).addTo(layer).bindTooltip('🏭 ' + esc(fac.name)); pts.push([fac.lat, fac.lng]); }
      if (pts.length && !map._fitted) { map.fitBounds(pts, { padding: [30, 30], maxZoom: 12 }); map._fitted = true; } else if (!pts.length) map.setView([26.4, 50.1], 8);
      setTimeout(() => map.invalidateSize(), 50);
    }
    // vehicles with a device
    const rows = act.filter(v => v.gps_imei).map(v => ({ ...v, _d: j.devices.find(d => String(d.imei) === String(v.gps_imei)) }));
    grid($('#gp-g'), { rows, footer: true, cols: [
      { key: 'code', label: L('العربية', 'Vehicle'), f: v => `<b class="ltr">${esc(v.code || '')}</b> <span class="ltr">${esc(v.plate || '')}</span>` },
      { key: 'gps_status', label: L('الحالة', 'Status'), f: v => gstPill(v) },
      { key: 'gps_speed', label: L('السرعة', 'Speed'), f: v => `<span class="ltr">${fmt(v.gps_speed || 0, 0)} km/h</span>` },
      { key: 'odometer_km', label: L('العداد', 'Odometer'), f: v => v.odometer_km != null ? `<span class="ltr">${fmt(v.odometer_km)} km</span>` : '' },
      { key: 'oil', label: L('تغيير الزيت', 'Oil change'), f: v => oilInfo(v).html + ` <span class="muted">/ ${fmt(v.oil_interval_km || 5000)} km</span>` },
      { key: 'gps_at', label: L('آخر إشارة', 'Last signal'), f: v => esc(agoTxt(v.gps_at)) },
      { key: 'act', label: '', f: v => `<button class="btn ghost sm" data-oil="${v.id}">🛢 ${L('الزيت', 'Oil')}</button> <button class="btn ghost sm" data-trk="${v.id}">🗺 ${L('مشوار النهارده', "Today's route")}</button>` }] });
    // devices not linked to a vehicle yet
    const un = j.devices.filter(d => !d.vehicle_id), free = act.filter(v => !v.gps_imei);
    $('#gp-un').innerHTML = un.length ? `<h3 class="sec">🔗 ${L('أجهزة GPS مش مربوطة بعربية', 'GPS devices not linked to a vehicle')} (${un.length})</h3><table class="grid"><thead><tr><th>${L('اسم الجهاز', 'Device')}</th><th>${L('اللوحة عند نبراس', 'Plate at Nibras')}</th><th>IMEI</th><th>${L('اربطه بـ', 'Link to')}</th></tr></thead><tbody>
      ${un.map(d => `<tr><td>${esc(d.name || '')}</td><td class="ltr">${esc(d.plate || '')}</td><td class="ltr">${esc(d.imei)}</td><td>${ed ? `<select data-link="${esc(d.imei)}"><option value="">—</option>${free.map(v => `<option value="${v.id}">${esc((v.code || '') + ' ' + (v.plate || ''))}</option>`).join('')}</select> <button class="btn ghost sm" data-newv="${esc(d.imei)}">➕ ${L('عربية جديدة', 'New vehicle')}</button>` : ''}</td></tr>`).join('')}</tbody></table>
      ${ed && un.length > 1 ? `<button class="btn green sm" id="gp-addall" style="margin-top:8px">➕ ${L('ضيف كل الأجهزة دي كعربيات جديدة', 'Add all these devices as new vehicles')} (${un.length})</button>` : ''}` : '';
    // a Nibras device → a new vehicle (plate and name taken from Nibras; the fleet manager completes the rest later)
    const newVeh = d => { const nm = String(d.name || ''); const m = nm.match(/^\s*(\d{1,4})\s*-?\s*([A-Za-z]{1,3})/) || String(d.plate || '').match(/^(\d{1,4})([A-Za-z]{1,3})/);
      const plate = m ? `${m[1]} ${m[2].toUpperCase()}` : (d.plate || nm || d.imei); const desc = (nm.match(/\(([^)]+)\)/) || [])[1] || null;
      return { plate, code: nm.slice(0, 40) || plate, make_model: desc, gps_imei: String(d.imei), active: true, status: 'available', oil_interval_km: 5000 }; };
    $$('[data-newv]').forEach(b => b.onclick = async () => { const d = un.find(x => String(x.imei) === b.dataset.newv); const { error } = await S.sb.from('vehicles').insert(newVeh(d)); if (error) return fail(error); toast(L('اتضافت', 'Added')); GPS.at = 0; draw(true); });
    if ($('#gp-addall')) $('#gp-addall').onclick = async () => { if (!(await confirmBox(`${L('إضافة', 'Add')} ${un.length} ${L('عربية جديدة من أجهزة نبراس؟', 'new vehicles from the Nibras devices?')}`))) return;
      const { error } = await S.sb.from('vehicles').insert(un.map(newVeh)); if (error) return fail(error); toast(`✔ ${un.length}`); GPS.at = 0; draw(true); };
    $$('[data-link]').forEach(s => s.onchange = async () => { if (!s.value) return; const { error } = await S.sb.from('vehicles').update({ gps_imei: s.dataset.link }).eq('id', Number(s.value)); if (error) return fail(error); toast(L('اتربط', 'Linked')); GPS.at = 0; draw(true); });
    $$('[data-oil]').forEach(b => b.onclick = e => { e.stopPropagation(); oilModal(vs.find(v => v.id === Number(b.dataset.oil)), () => draw()); });
    $$('[data-trk]').forEach(b => b.onclick = async e => { e.stopPropagation(); const v = vs.find(x => x.id === Number(b.dataset.trk)); if (!v || !map) return;
      const d0 = new Date(); d0.setHours(0, 0, 0, 0); const u = x => x.toISOString().slice(0, 19).replace('T', ' ');
      toast(L('جاري تحميل المسار…', 'Loading route…'));
      const h = await gpsCall('history', { imei: v.gps_imei, from: u(d0), to: u(new Date()) }); if (h.error) return toast(h.error, true);
      const pts = (h.points || []).filter(p => p.latitude != null).map(p => [p.latitude, p.longitude]);
      if (track) track.remove(); if (!pts.length) return toast(L('مفيش حركة النهارده', 'No movement today'));
      track = window.L.polyline(pts, { color: '#2563eb', weight: 4 }).addTo(map); map.fitBounds(track.getBounds(), { padding: [30, 30] });
      let km = 0; for (let i = 1; i < pts.length; i++) km += geoDist({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }) / 1000;
      toast(`${v.code || v.plate}: ${fmt(km, 1)} km ${L('النهارده', 'today')}`); });
    roadInto($('#gp-road'));
  }
  $('#gp-ref').onclick = () => draw(true);
  if ($('#gp-fac')) $('#gp-fac').onclick = async () => {
    const fac = await factoryLoc();
    const m = modal({ title: '🏭 ' + L('موقع المصنع (بداية كل شحنة)', 'Factory location (start of every shipment)'), body: `<div class="form-grid"><div class="field span2"><label>${L('الصق لينك Google Maps أو الإحداثيات (lat, lng)', 'Paste a Google Maps link or coordinates (lat, lng)')}</label><input id="fc-ll" class="ltr" value="${fac ? fac.lat + ', ' + fac.lng : ''}"></div></div>`,
      foot: `<button class="btn green" id="fc-ok">${L('حفظ', 'Save')}</button>` });
    $('#fc-ok', m.el).onclick = async () => { const s = $('#fc-ll', m.el).value.trim(); let ll = typeof mapsLL === 'function' ? mapsLL(s) : null;
      if (!ll) { const n = s.split(/[,\s]+/).map(Number).filter(x => isFinite(x) && x); if (n.length === 2) ll = { lat: n[0], lng: n[1] }; }
      if (!ll) return toast(L('اللينك أو الإحداثيات مش واضحة', 'Link or coordinates not recognised'), true);
      const r = await gpsCall('factory', { lat: ll.lat, lng: ll.lng, name: 'RAFCO Factory' }); if (r.error) return toast(r.error, true); m.close(); toast(L('اتحفظ', 'Saved')); draw(); };
  };
  await draw();
  const tm = setInterval(() => { if (S.page !== 'fleet_gps' || !document.body.contains($('#gp-map'))) return clearInterval(tm); draw(true); }, 60000);
}
function oilModal(v, after) {
  if (!v) return; const ed = fleetCan(); const o = oilInfo(v);
  const m = modal({ title: `🛢 ${L('تغيير الزيت', 'Oil change')} — ${v.code || ''} ${v.plate || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('تغيير الزيت كل (كم)', 'Change oil every (km)')}</label><input id="oi-iv" type="number" class="ltr" value="${v.oil_interval_km || 5000}" ${ed ? '' : 'disabled'}></div>
      <div class="field"><label>${L('العداد دلوقتي (من GPS)', 'Odometer now (GPS)')}</label><input class="ltr" value="${v.odometer_km != null ? fmt(v.odometer_km) + ' km' : '—'}" disabled></div>
      <div class="field"><label>${L('العداد عند آخر تغيير', 'Odometer at last change')}</label><input id="oi-km" type="number" class="ltr" value="${v.oil_last_km ?? ''}" ${ed ? '' : 'disabled'}></div>
      <div class="field"><label>${L('تاريخ آخر تغيير', 'Last change date')}</label><input id="oi-d" type="date" value="${v.oil_last_date || ''}" ${ed ? '' : 'disabled'}></div>
      <div class="field span2"><label>${L('الموعد الجاي', 'Next change')}</label><div>${o.next != null ? `<b class="ltr">${fmt(o.next)} km</b> ` : ''}${o.html}</div></div></div><div id="oi-h"></div>`,
    foot: ed ? `<button class="btn green" id="oi-now">✔ ${L('اتغير الزيت دلوقتي', 'Oil changed now')}</button><button class="btn" id="oi-save">${L('حفظ', 'Save')}</button>` : '' });
  S.sb.from('vehicle_service').select('*').eq('vehicle_id', v.id).order('id', { ascending: false }).limit(10).then(({ data }) => { const el = $('#oi-h', m.el); if (el && (data || []).length)
    el.innerHTML = `<h3 class="sec">${L('آخر مرات التغيير', 'Last changes')}</h3><table class="grid"><tbody>${data.map(x => `<tr><td>${esc(x.done_date)}</td><td class="ltr">${x.km != null ? fmt(x.km) + ' km' : ''}</td><td>${esc(x.by_name || '')}</td></tr>`).join('')}</tbody></table>`; });
  if (!ed) return;
  const save = async patch => { const { error } = await S.sb.from('vehicles').update(patch).eq('id', v.id); if (error) return fail(error); Object.assign(v, patch); m.close(); toast(L('اتحفظ', 'Saved')); after && after(); };
  $('#oi-save', m.el).onclick = () => save({ oil_interval_km: Number($('#oi-iv', m.el).value) || 5000, oil_last_km: $('#oi-km', m.el).value === '' ? null : Number($('#oi-km', m.el).value), oil_last_date: $('#oi-d', m.el).value || null });
  $('#oi-now', m.el).onclick = async () => {
    if (v.odometer_km == null && $('#oi-km', m.el).value === '') return toast(L('مفيش قراءة عداد — اكتب العداد عند التغيير', 'No odometer reading — type the odometer at the change'), true);
    const km = v.odometer_km != null ? Number(v.odometer_km) : Number($('#oi-km', m.el).value);
    await S.sb.from('vehicle_service').insert({ vehicle_id: v.id, kind: 'oil', km, done_date: today(), by_name: myName() });
    save({ oil_interval_km: Number($('#oi-iv', m.el).value) || 5000, oil_last_km: km, oil_last_date: today(), oil_alert_km: null });
  };
}
{ const PRE = ['requested', 'prod_ok', 'store_ok', 'rent_requested', 'fleet', 'scheduled', 'loading'];
  const base = openTrip; openTrip = async function (id, after) {
    await base(id, after);
    if (!(isCEO() || can.pm())) return;
    const [{ data: t }, tvs] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('trip_vehicles').select('id,dn_id').eq('tr_id', id)).catch(() => [])]);
    if (!t || !PRE.includes(t.status)) return;
    const { bg, foot } = lastModal(); if (!foot) return;
    if (tvs.some(v => v.dn_id)) { foot.insertAdjacentHTML('afterbegin', `<span class="muted">${L('في عربيات اتعمل لها دليفري نوت — مينفعش تتلغي', 'Some vehicles already have a delivery note — cannot be cancelled')}</span>`); return; }
    foot.insertAdjacentHTML('afterbegin', `<button class="btn red" id="tp-cfn">✖ ${L('إلغاء الشحن دلوقتي (Cancel for now)', 'Cancel for now')}</button>`);
    $('#tp-cfn', foot).onclick = async () => {
      const r = await prompt2(L('سبب إلغاء طلب الشحن (إجباري)', 'Reason for cancelling the shipment (required)'), ''); if (r === null) return;
      if (!r.trim()) return toast(L('السبب إجباري', 'The reason is required'), true);
      if (!(await confirmBox(`${L('إلغاء طلب الشحن', 'Cancel shipping request')} ${t.tr_no}؟ ${L('القطع هترجع متاحة للشحن تاني.', 'The pieces become available to ship again.')}`))) return;
      const note = `${L('اتلغى', 'Cancelled')} (${myName()}): ${r.trim()}`;
      const { error } = await S.sb.from('transport_requests').update({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + note }).eq('id', id); if (error) return fail(error);
      await logEvent({ pcode: t.project_no }, 'trip:cancelled', `${t.tr_no} — ${r.trim()} (${myName()})`);
      const to = ['fabrication', 'dept:fabrication', 'storekeeper', 'fleet', isCEO() ? 'pm' : 'ceo'];
      await notify(to, `✖ ${t.tr_no} ${t.project_no}: ${isCEO() ? L('المدير العام', 'the CEO') : L('مدير المشروع', 'the PM')} ${L('لغى طلب الشحن — وقّفوا التجهيز', 'cancelled the shipping request — stop preparing it')} — ${r.trim()}`, { project_no: t.project_no, kind: 'fleet', ref: id });
      bg?.remove(); refreshInbox(); toast(L('طلب الشحن اتلغى ✔', 'Shipping request cancelled ✔')); after ? after() : go(S.page);
    };
  }; }

// 💬 chat button on the trip screen (the r6 hook was lost when the screen was rebuilt in r12)
{ const base = openTrip; openTrip = async function (id, after) {
    const r = await base.apply(this, arguments);
    try { const { data: t } = await S.sb.from('transport_requests').select('tr_no,project_no').eq('id', id).maybeSingle(); await addChat('trip', id, `🚚 ${t?.tr_no || '#' + id}`, t?.project_no); } catch (e) { console.warn(e); }
    return r; }; }
