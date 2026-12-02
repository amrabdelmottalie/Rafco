/* RAFCO ERP — Maintenance — machines
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from r4b.js ──
async function pageMntDash() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).order('code')).catch(() => []);
  const over = ms.filter(m => m.next_due && m.next_due < today()), due = ms.filter(m => m.next_due && m.next_due >= today() && daysTo(m.next_due) <= 7), down = ms.filter(m => ['down', 'repair'].includes(m.status));
  const { data: st } = await S.sb.from('app_settings').select('value').eq('key', 'mnt_manager').maybeSingle(); const ppl = await peopleList();
  $('#page').innerHTML = `<div class="page-head"><h1>🔧 ${L('لوحة الصيانة', 'Maintenance dashboard')}</h1></div>
    <div class="kpis"><div class="kpi"><div class="v num">${ms.length}</div><div class="l">${L('ماكينة وونش', 'machines & cranes')}</div></div><div class="kpi"><div class="v num neg">${over.length}</div><div class="l">${L('صيانة متأخرة', 'service overdue')}</div></div>
      <div class="kpi"><div class="v num">${due.length}</div><div class="l">${L('مستحقة خلال 7 أيام', 'due within 7 days')}</div></div><div class="kpi"><div class="v num neg">${down.length}</div><div class="l">${L('عطلانة / في الصيانة', 'down / under repair')}</div></div></div>
    <div class="card"><div class="form-grid"><div class="field span2"><label>${L('مدير الصيانة (العهدة بتاعة الماكينات بتتسجل عليه)', 'Maintenance manager (machines are his custody)')}</label><select id="md-mgr" ${isCEO() || mntCan() || ME().role === 'storekeeper' ? '' : 'disabled'}>${personOptions(ppl, st?.value?.emp_id)}</select></div></div></div>
    <h3 class="sec">⚠ ${L('محتاجة اهتمام', 'Needs attention')}</h3><div id="md-g"></div>`;
  $('#md-mgr').onchange = async e => { const id = Number(e.target.value) || null; await S.sb.from('app_settings').upsert({ key: 'mnt_manager', value: { emp_id: id, name: personName(ppl, id) } }); toast(L('اتحفظ', 'Saved')); };
  grid($('#md-g'), { rows: [...new Set([...over, ...down, ...due])], footer: false, onRow: m => machinePage(m.id), cols: machineCols() });
}
const machineCols = () => [{ key: 'code', label: L('الكود', 'Code'), f: m => `<b class="ltr">${esc(m.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'kind', label: L('النوع', 'Type'), f: m => m.kind === 'crane' ? L('ونش', 'Crane') : L('ماكينة', 'Machine') },
  { key: 'location', label: L('المكان', 'Location') }, { key: 'status', label: L('الحالة', 'Status'), f: m => `<span class="pill ${MC_ST[m.status]?.[1] || 'gray'}">${esc(MC_ST[m.status]?.[0] || m.status)}</span>` },
  { key: 'last_service', label: L('آخر صيانة', 'Last service'), f: m => `<span class="num">${esc(m.last_service || '')}</span>` }, { key: 'next_due', label: L('الصيانة الجاية', 'Next due'), f: m => m.next_due ? `<span class="pill ${dueCls(m.next_due)}">${esc(m.next_due)}</span>` : '' }];
async function pageMachines() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>🏭 ${L('الماكينات والأوناش', 'Machines & cranes')}</h1><div class="grow"></div>${mntCan() ? `<button class="btn green" id="mc-new">+ ${L('ماكينة / ونش', 'Machine / crane')}</button>` : ''}</div>
    <div class="filters"><div><label>${L('النوع', 'Type')}</label><select id="mc-k"><option value="">${L('الكل', 'All')}</option><option value="machine">${L('ماكينات', 'Machines')}</option><option value="crane">${L('أوناش', 'Cranes')}</option></select></div>
      <div><label>${L('الحالة', 'Status')}</label><select id="mc-s"><option value="">${L('الكل', 'All')}</option>${Object.entries(MC_ST).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></div><div><label>${L('بحث', 'Search')}</label><input id="mc-q" type="search"></div></div><div id="mc-g"></div>`;
  const g = grid($('#mc-g'), { rows: [], footer: true, onRow: m => machinePage(m.id), cols: machineCols() });
  const f = () => { const k = $('#mc-k').value, s = $('#mc-s').value, q = $('#mc-q').value.trim().toLowerCase(); g.set(ms.filter(m => m.active !== false && (!k || m.kind === k) && (!s || m.status === s) && (!q || [m.code, m.name, m.brand, m.model, m.serial_no, m.location].join(' ').toLowerCase().includes(q)))); };
  ['mc-k', 'mc-s'].forEach(id => $('#' + id).onchange = f); $('#mc-q').oninput = f; f();
  if ($('#mc-new')) $('#mc-new').onclick = () => editMachine(null);
}
function editMachine(mc) {
  const v = k => esc(mc?.[k] ?? '');
  const m = modal({ wide: true, title: mc ? `${mc.code} — ${mc.name}` : L('ماكينة / ونش جديد', 'New machine / crane'), body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="m-k" ${mc ? 'disabled' : ''}><option value="machine">${L('ماكينة', 'Machine')} (MC-)</option><option value="crane" ${mc?.kind === 'crane' ? 'selected' : ''}>${L('ونش', 'Crane')} (CR-)</option></select></div>
      <div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="m-n" value="${v('name')}"></div><div class="field"><label>${L('الماركة', 'Brand')}</label><input id="m-b" value="${v('brand')}"></div>
      <div class="field"><label>${L('الموديل', 'Model')}</label><input id="m-m" value="${v('model')}"></div><div class="field"><label>${L('السيريال', 'Serial no.')}</label><input id="m-sn" value="${v('serial_no')}"></div>
      <div class="field"><label>${L('القدرة / الحمولة', 'Capacity')}</label><input id="m-c" value="${v('capacity')}"></div><div class="field"><label>${L('المكان', 'Location')}</label><input id="m-l" value="${v('location')}"></div>
      <div class="field"><label>${L('سنة الصنع', 'Year')}</label><input type="number" id="m-y" value="${v('year')}"></div><div class="field"><label>${L('الحالة', 'Status')}</label><select id="m-s">${Object.entries(MC_ST).map(([k, x]) => `<option value="${k}" ${k === (mc?.status || 'working') ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الصيانة الدورية كل (يوم)', 'Service every (days)')}</label><input type="number" id="m-i" value="${v('interval_days')}"></div><div class="field"><label>${L('آخر صيانة', 'Last service')}</label><input type="date" id="m-ls" value="${v('last_service')}"></div>
      <div class="field"><label>${L('الصورة', 'Photo')}</label><input type="file" id="m-ph" accept="image/*"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="m-o" value="${v('notes')}"></div></div>
      <p class="muted">${L('الصيانة الجاية = آخر صيانة + الفترة (بتتحسب أوتوماتيك).', 'Next due = last service + interval (automatic).')}</p>`,
    foot: `<button class="btn green" id="m-ok">${L('حفظ', 'Save')}</button>` });
  $('#m-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { name: g('m-n'), brand: g('m-b'), model: g('m-m'), serial_no: g('m-sn'), capacity: g('m-c'), location: g('m-l'), year: Number(g('m-y')) || null, status: g('m-s'), interval_days: Number(g('m-i')) || null, last_service: g('m-ls'), notes: g('m-o') };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true); row.next_due = addDays(row.last_service || today(), row.interval_days);
    try { const ph = $('#m-ph', m.el).files[0]; if (ph) row.photo_path = (await attachFiles('MNT', 'maintenance', [ph], { kind: 'photo' }))[0];
      let saved;
      if (mc) { const { data, error } = await S.sb.from('machines').update(row).eq('id', mc.id).select().single(); if (error) throw error; saved = data; }
      else { const kind = $('#m-k', m.el).value; row.kind = kind; row.code = await nextCode(kind === 'crane' ? 'CR' : 'MC', 'machines'); row.active = true;
        const { data, error } = await S.sb.from('machines').insert(row).select().single(); if (error) throw error; saved = data; await machineToCustody(saved); }
      m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); if (S.page === 'mnt_machines') pageMachines(); else go(S.page);
    } catch (e) { fail(e); } };
}
async function machineToCustody(mc) {
  const { data: st } = await S.sb.from('app_settings').select('value').eq('key', 'mnt_manager').maybeSingle(); const mgr = st?.value;
  const { data: ci } = await S.sb.from('custody_items').insert({ name: `${mc.code} — ${mc.name}`, category: 'machine', code: mc.serial_no || mc.code, qty: 1, unit: 'pcs', condition: mc.status === 'working' ? 'good' : 'needs_repair', machine_id: mc.id,
    holder_type: mgr?.emp_id ? 'person' : 'stock', employee_id: mgr?.emp_id || null, holder_name: mgr?.name || null, location: mc.location || 'RAFCO factory', since: today(), active: true, brand: mc.brand || null }).select().single();
  if (ci) await S.sb.from('custody_moves').insert({ custody_id: ci.id, action: mgr?.emp_id ? 'assign' : 'in', to_name: mgr?.name || L('ستوك رافكو', 'RAFCO stock'), employee_id: mgr?.emp_id || null, qty: 1, notes: L('ماكينة جديدة من الصيانة', 'new machine from maintenance'), by_name: myName() });
  if (ci && mgr?.emp_id) await custodyFormNew({ key: 'emp:' + mgr.emp_id, name: mgr.name, employee_id: mgr.emp_id }, 'assign');
  else await notify('storekeeper', `🔧 ${mc.code}: ${L('ماكينة جديدة — سجّلها عهدة على مدير الصيانة', 'new machine — record it as custody on the maintenance manager')}`, { kind: 'custody' });
}
