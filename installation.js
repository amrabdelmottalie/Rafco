/* RAFCO ERP — Installation — site work, team, attendance, DN receiving
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from r3.js ──
async function pageInstWork() {
  const dns = (await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('status', 'issued').eq('approval', 'approved').order('id'))).filter(Boolean);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التركيب', 'Installation')}</h1><div class="grow"></div><button class="btn ghost" id="iw-pr">🛒 ${L('طلب شراء للموقع', 'Purchase request for site')}</button></div>
    ${dns.length ? `<div class="card"><h3 class="sec" style="margin-top:0">📥 ${L('شحنات وصلتك — سجّل الاستلام', 'Shipments to receive')} (${dns.length})</h3>${dns.map((d, i) => `<div class="dn-in"><b class="ltr">${esc(d.dn_no)}</b> — ${esc(d.project_no)} ${esc(pname(d.project_no))} — ${esc(d.driver_name || '')} ${esc(d.truck_no || '')} <button class="btn green sm" data-rc="${i}">${L('استلام', 'Receive')}</button></div>`).join('')}</div>` : ''}
    <div id="iw"></div>`;
  $$('[data-rc]').forEach(b => b.onclick = () => receiveDN(dns[Number(b.dataset.rc)]));
  $('#iw-pr').onclick = () => prChooser('installation', S._pick || null, { site: true });
  await pickProject($('#iw'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').in('kind', ['assembly', 'sheet']).eq('location', 'site'));
    return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, instProject, S._pick);
}

// ── from r4a.js ──
async function pageInstIncoming() {
  const pos = (await fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent']).eq('deliver_to', 'site').order('id', { ascending: false })).catch(() => [])).filter(p => p.delivery_status !== 'received');
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('وارد للموقع', 'Incoming to site')}</h1></div>
    <p class="muted">${L('أوامر الشراء اللي التسليم بتاعها على الموقع. لما توصل افتحها ودوس "استلام في الموقع" وارفع إشعار تسليم المورد.', 'Purchase orders delivered to site. When they arrive, open them, press "Receive at site" and attach the supplier delivery note.')}</p><div id="ii-g"></div>`;
  grid($('#ii-g'), { rows: pos, footer: true, onRow: p => openPo(p.id), cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span> ${esc(pname(p.project_no))}` },
    { key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'category', label: L('النوع', 'Type'), f: p => esc(prCatName(p.category || '', null)) }, { key: 'eta', label: L('المتوقع', 'ETA'), f: p => `<span class="num">${esc(p.eta || '')}</span>` }, { key: 'delivery_status', label: L('الحالة', 'Status'), f: p => poPill(p.delivery_status) }] });
}

// ── from r4e.js ──
async function pageInstEquipment() {
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('معدات المشاريع', 'Project equipment')}</h1></div><div id="ie"></div>`;
  const { eq } = await equipData(null); const by = {}; eq.forEach(e => { by[e.project_no] = (by[e.project_no] || 0) + 1; });
  await pickProject($('#ie'), async () => (S.projects || []).filter(p => by[p.project_no] || /^P\d+$/.test(p.project_no)).map(p => ({ code: p.project_no, name: p.name, extra: by[p.project_no] ? `(${by[p.project_no]})` : '' })), (code, el) => equipTab(el, code), S._pick);
}

// ── from r5b.js ──
async function myTeamProjects() { if (!S.user?.id) return []; const r = await fetchAll(() => S.sb.from('project_team').select('project_no,role').eq('active', true).eq('profile_id', S.user.id).in('role', ['engineer', 'supervisor'])).catch(() => []); return [...new Set(r.map(x => x.project_no))]; }
async function instOrderProjects() {
  const os = await fetchAll(() => S.sb.from('project_orders').select('project_no,status').eq('stage', 'installation').neq('status', 'cancelled')).catch(() => []);
  return [...new Set(os.map(o => o.project_no))];
}
async function pageInstTeam() {
  $('#page').innerHTML = `<div class="page-head"><h1>👷 ${L('فريق المواقع', 'Site teams')}</h1><div class="grow"></div><span class="muted">${L('مدير التركيبات بيعيّن مهندس و / أو مشرف (واحد على الأقل) والعمال لكل مشروع', 'The installation manager assigns an engineer and / or a supervisor (at least one) and the workers')}</span></div><div id="it-b"></div>`;
  await pickProject($('#it-b'), async () => (await instOrderProjects()).map(c => ({ code: c, name: pname(c) })), teamEditor, S._pick);
}
async function pageSiteAtt() {
  const mine = isCEO() ? await instOrderProjects() : await myTeamProjects();
  $('#page').innerHTML = `<div class="page-head"><h1>🕘 ${L('حضور الموقع اليومي', 'Daily site attendance')}</h1></div><div id="sa-b"></div>`;
  if (!mine.length) { $('#sa-b').innerHTML = `<div class="empty">${L('إنت مش متعيّن مهندس أو مشرف على أي مشروع', 'You are not assigned as engineer or supervisor on any project')}</div>`; return; }
  await pickProject($('#sa-b'), async () => mine.map(c => ({ code: c, name: pname(c) })), (c, el) => siteAttDay(c, el, S._saD || today()), S._pick);
}
async function siteAttDay(pno, el, day) {
  S._saD = day;
  const [team, rows] = await Promise.all([teamOf(pno), fetchAll(() => S.sb.from('site_attendance').select('*').eq('project_no', pno).eq('work_date', day)).catch(() => [])]);
  const ppl = team.filter(t => t.employee_id), rec = id => rows.find(r => String(r.employee_id) === String(id)), locked = rows.some(r => r.approved), can = await siteCan(pno);
  el.innerHTML = `<div class="card"><div class="filters"><div><label>${L('اليوم', 'Day')}</label><input type="date" id="sa-d" value="${day}" max="${today()}"></div>
      <div class="grow"></div>${locked ? `<span class="pill in">✔ ${L('معتمد من مدير التركيبات', 'Approved by the installation manager')}</span>` : rows.length ? `<span class="pill ret">${L('مستني اعتماد مدير التركيبات', 'Waiting for the manager')}</span>` : ''}</div>
    ${!ppl.length ? `<div class="empty">${L('مفيش فريق متعيّن للمشروع ده — مدير التركيبات يعيّنه من "فريق المواقع"', 'No team assigned yet')}</div>` : `
    <div class="bulk"><label class="chk"><input type="checkbox" id="sa-all"> ${L('الكل حاضر', 'All present')}</label><span>${L('من', 'In')}</span><input type="time" id="sa-in0" value="07:00"><span>${L('لـ', 'Out')}</span><input type="time" id="sa-out0" value="17:00"><button class="btn ghost sm" id="sa-apply">${L('طبّق على المحدد', 'Apply to ticked')}</button></div>
    <div class="tbl-wrap"><table class="grid att-t"><thead><tr><th>${L('حاضر', 'Present')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Role')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${ppl.map(t => { const r = rec(t.employee_id); return `<tr data-e="${t.employee_id}"><td><input type="checkbox" data-p ${r ? (r.present ? 'checked' : '') : ''}></td><td>${esc(t.name)}</td><td>${esc(TROLE[t.role])}</td>
      <td><input type="time" data-i value="${esc(String(r?.time_in || '').slice(0, 5))}"></td><td><input type="time" data-o value="${esc(String(r?.time_out || '').slice(0, 5))}"></td><td class="num" data-h>${fmt(r?.hours)}</td><td><input data-n value="${esc(r?.notes || '')}"></td></tr>`; }).join('')}</tbody></table></div>
    ${can && !locked ? `<button class="btn green" id="sa-ok">✔ ${L('حفظ الحضور وإرساله للاعتماد', 'Save and send for approval')}</button>` : ''}`}</div>`;
  $('#sa-d', el).onchange = e => siteAttDay(pno, el, e.target.value || today());
  if (!ppl.length) return;
  if (locked || !can) { $$('input', el).forEach(x => { if (x.id !== 'sa-d') x.disabled = true; }); return; }
  const calc = tr => { const h = tdiff($('[data-i]', tr).value, $('[data-o]', tr).value); $('[data-h]', tr).textContent = h == null ? '' : fmt(h, 1); };
  $$('tr[data-e]', el).forEach(tr => $$('input[type=time]', tr).forEach(x => x.onchange = () => calc(tr)));
  $('#sa-all', el).onchange = e => $$('[data-p]', el).forEach(c => c.checked = e.target.checked);
  $('#sa-apply', el).onclick = () => $$('tr[data-e]', el).forEach(tr => { if ($('[data-p]', tr).checked) { $('[data-i]', tr).value = $('#sa-in0', el).value; $('[data-o]', tr).value = $('#sa-out0', el).value; calc(tr); } });
  $('#sa-ok', el).onclick = async () => {
    const out = $$('tr[data-e]', el).map(tr => { const p = $('[data-p]', tr).checked, ti = $('[data-i]', tr).value || null, to = $('[data-o]', tr).value || null, id = Number(tr.dataset.e);
      return { project_no: pno, work_date: day, employee_id: id, name: ppl.find(t => t.employee_id === id)?.name || '', present: p, time_in: p ? ti : null, time_out: p ? to : null, hours: p ? tdiff(ti, to) : 0, notes: $('[data-n]', tr).value.trim() || null, recorded_by_name: myName(), approved: false }; });
    if (out.some(r => r.present && (!r.time_in || !r.time_out))) return toast(L('اكتب ساعة الحضور والانصراف لكل حد حاضر', 'Enter in and out for everyone present'), true);
    try { const { error } = await S.sb.from('site_attendance').upsert(out, { onConflict: 'project_no,work_date,employee_id' }); if (error) throw error;
      await notify(['dept:installation', 'ceo'], `🕘 ${pno} ${pname(pno)} — ${day}: ${out.filter(r => r.present).length}/${out.length} ${L('حاضر — مستني اعتمادك', 'present — waiting for your approval')}`, { project_no: pno, kind: 'inst_att' });
      toast(L('اتحفظ واتبعت للاعتماد ✔', 'Saved and sent for approval ✔')); siteAttDay(pno, el, day); } catch (e) { fail(e); } };
}
async function pageSiteAttOk() {
  const rows = await fetchAll(() => S.sb.from('site_attendance').select('*').order('work_date', { ascending: false }).limit(3000)).catch(() => []);
  const g = {}; rows.forEach(r => { const k = r.project_no + '|' + r.work_date; (g[k] = g[k] || []).push(r); });
  const groups = Object.entries(g).map(([k, rs]) => ({ k, pno: rs[0].project_no, day: rs[0].work_date, rs, ok: rs.every(r => r.approved), by: rs[0].recorded_by_name })).sort((a, b) => (a.ok - b.ok) || (b.day > a.day ? 1 : -1));
  $('#page').innerHTML = `<div class="page-head"><h1>✅ ${L('اعتماد حضور المواقع', 'Approve site attendance')}</h1></div><div id="ao-g"></div>`;
  grid($('#ao-g'), { rows: groups, footer: false, onRow: x => attApproveModal(x), cols: [{ key: 'day', label: L('اليوم', 'Day'), f: x => `<span class="num">${esc(x.day)}</span>` }, { key: 'pno', label: L('المشروع', 'Project'), f: x => `<b class="ltr">${esc(x.pno)}</b> ${esc(pname(x.pno))}` },
    { key: 'n', label: L('حاضر', 'Present'), num: true, v: x => x.rs.filter(r => r.present).length }, { key: 't', label: L('من', 'of'), num: true, v: x => x.rs.length }, { key: 'h', label: L('ساعات', 'Hours'), num: true, v: x => x.rs.reduce((a, r) => a + nz(r.hours), 0) },
    { key: 'by', label: L('سجّله', 'Recorded by') }, { key: 'ok', label: L('الحالة', 'Status'), f: x => x.ok ? `<span class="pill in">✔ ${L('معتمد', 'Approved')}</span>` : `<span class="pill ret">${L('مستني اعتمادك', 'Waiting')}</span>` }] });
}
async function receiveDN(d) {
  if (d.status === 'received') return printDN(d);
  if (!(await siteCan(d.project_no))) return toast(L('الاستلام للمهندس أو المشرف المتعيّن على المشروع ده بس', 'Only the engineer / supervisor assigned to this project can receive'), true);
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', d.id).order('mark').order('piece_no'));
  const w = items.reduce((a, i) => a + nz(i.weight_kg), 0);
  const m = modal({ wide: true, title: `📥 ${L('استلام', 'Receive')} ${d.dn_no} — ${d.project_no}`, body: `
    <div class="card" style="margin:0 0 10px"><b>DELIVERY NOTE — ${esc(d.dn_no)}</b> — ${esc(d.project_no)} ${esc(pname(d.project_no))}<div class="form-grid ro"><div><label>${L('إلى', 'To')}</label>${esc(d.to_place || '')}</div><div><label>${L('العربية', 'Vehicle')}</label>${esc(d.truck_no || '')} ${esc(d.vehicle_desc || '')}</div>
      <div><label>${L('السواق', 'Driver')}</label>${esc(d.driver_name || '')} — ${esc(d.driver_iqama || '')} ${esc(d.driver_phone || '')}</div><div><label>${L('الكمية', 'Quantity')}</label>${items.length} ${L('قطعة', 'pcs')} — ${fmt(w / 1000, 3)} t</div></div></div>
    <p class="muted">${L('علّم على كل قطعة وصلت، وشيل العلامة من الناقصة', 'Tick every piece that arrived; untick missing ones')}</p><label class="chk"><input type="checkbox" id="rv-all" checked> ${L('الكل', 'All')}</label>
    <div class="tbl-wrap" style="max-height:260px"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('وصل', 'Received')}</th></tr></thead><tbody>
    ${items.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td><td><label class="chk"><input type="checkbox" data-rv="${i.id}" checked> ✔</label></td></tr>`).join('')}</tbody></table></div>
    <div class="field"><label>${L('ملاحظات الاستلام (نواقص / تلفيات)', 'Receipt notes (missing / damaged)')}</label><input id="rv-n"></div>
    <h3 class="sec">✍ ${L('توقيع المستلم', 'Receiver signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="rv-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div>
    <div style="margin-top:6px"><span class="link" id="rv-clr">${L('امسح التوقيع', 'Clear')}</span></div>
    <p class="muted">${L('بعد التوقيع التليفون هيطلب بصمتك أو Face ID (أو باسورد حسابك)، والبرنامج هيطلب موقعك الجغرافي — لو رفضت الموقع هيكمل عادي.', 'After signing, the phone asks for your fingerprint / Face ID (or your password); location is requested — optional.')}</p>`,
    foot: `<button class="btn ghost" id="rv-p">🖨 ${L('الدليفري نوت', 'Delivery note')}</button><button class="btn green" id="rv-ok">✔ ${L('تأكيد الاستلام والتوقيع', 'Confirm receipt and sign')}</button>` });
  const pad = sigPad($('#rv-sig', m.el)); $('#rv-clr', m.el).onclick = () => pad.clear();
  $('#rv-all', m.el).onchange = e => $$('[data-rv]', m.el).forEach(c => c.checked = e.target.checked);
  $('#rv-p', m.el).onclick = () => printDN(d, items);
  $('#rv-ok', m.el).onclick = async () => {
    if (pad.empty()) return toast(L('امضي الأول في المربع', 'Sign in the box first'), true);
    const b = $('#rv-ok', m.el); b.disabled = true;
    try {
      let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك علشان الاستلام يتسجل', 'Identity confirmation is required'), true); }
      const gps = await getGPS(), sign = pad.data(), at = new Date().toISOString();
      const ok = $$('[data-rv]', m.el).filter(c => c.checked).map(c => Number(c.dataset.rv)), miss = $$('[data-rv]', m.el).filter(c => !c.checked).map(c => Number(c.dataset.rv)), note = $('#rv-n', m.el).value.trim();
      for (let k = 0; k < ok.length; k += 300) { const { error } = await S.sb.from('fab_items').update({ location: 'site', received: 'yes', updated_at: at }).in('id', ok.slice(k, k + 300)); if (error) throw error; }
      for (let k = 0; k < miss.length; k += 300) { const { error } = await S.sb.from('fab_items').update({ received: 'missing', updated_at: at }).in('id', miss.slice(k, k + 300)); if (error) throw error; }
      const team = await teamOf(d.project_no), me = team.find(t => t.profile_id === S.user?.id && t.role !== 'worker');
      const seal = { status: 'received', recv_by: S.user?.id || null, recv_name: ME().full_name || null, recv_role: me ? TROLE[me.role] : (ROLE_AR[ME().role] || ME().role), recv_at: at, recv_sign: sign, recv_verified: how, recv_lat: gps?.lat ?? null, recv_lng: gps?.lng ?? null, recv_acc: gps?.acc ?? null, notes: [d.notes, note].filter(Boolean).join(' — ') || null };
      const { data: dn2, error: e3 } = await S.sb.from('delivery_notes').update(seal).eq('id', d.id).select().single(); if (e3) throw e3;
      const { data: o } = await S.sb.from('project_orders').select('*').eq('project_no', d.project_no).eq('stage', 'installation').eq('status', 'issued').limit(1).maybeSingle();
      if (o) await S.sb.from('project_orders').update({ status: 'started', started_at: at }).eq('id', o.id);
      if (d.trip_vehicle_id) { const { data: tv } = await S.sb.from('trip_vehicles').select('vehicle_id').eq('id', d.trip_vehicle_id).maybeSingle(); if (tv?.vehicle_id) await S.sb.from('vehicles').update({ status: 'available' }).eq('id', tv.vehicle_id); }
      if (d.tr_id) { const { data: rest } = await S.sb.from('delivery_notes').select('id').eq('tr_id', d.tr_id).eq('status', 'issued'); if (!(rest || []).length) await S.sb.from('transport_requests').update({ status: 'delivered', delivered_at: at }).eq('id', d.tr_id); }
      await logEvent({ pcode: d.project_no }, 'order:installation:received', `${d.dn_no}: ${ok.length} ✔${miss.length ? ' / ' + miss.length + ' missing' : ''} — ${seal.recv_name} (${how}${gps ? ', GPS' : ''})${note ? ' — ' + note : ''}`);
      await notify(['pm', 'storekeeper', 'dept:installation'], `📥 ${d.dn_no} ${d.project_no}: ${L('اتستلمت في الموقع', 'received at site')} — ${seal.recv_name}${miss.length ? ` — ⚠ ${miss.length} ${L('قطعة ناقصة', 'missing')}` : ''}`, { project_no: d.project_no, kind: 'pm' });
      m.close(); refreshInbox();
      const m2 = modal({ title: '✔ ' + L('تم الاستلام والتوقيع', 'Received and signed'), body: `<p>${L('الدليفري نوت اتختم باسمك وتوقيعك', 'The delivery note is sealed with your name and signature')}${gps ? '' : ' — ' + L('من غير موقع جغرافي', 'without location')}.</p>`, foot: `<button class="btn green" id="rv-pdf">🖨 ${L('الدليفري نوت الموقّع PDF', 'Signed delivery note PDF')}</button>` });
      $('#rv-pdf', m2.el).onclick = () => { m2.close(); printDN(dn2 || { ...d, ...seal }); };
      go(S.page);
    } catch (e) { b.disabled = false; fail(e); }
  };
}

// ── from r6.js ──
function attCalc(sh, ti, to) {
  const a = hm(ti), b0 = hm(to); if (a == null || b0 == null) return null; let b = b0; if (b < a) b += 1440;
  const span = b - a, worked = Math.max(0, span - (span > 300 ? 60 : 0)), late = a > hm(sh.grace) ? Math.max(0, a - hm(sh.from)) : 0;
  const early = Math.max(0, hm(sh.to) - b0), ot = Math.max(0, b - hm(sh.ot_from)) / 60;
  return { hours: Math.round(worked / 6) / 10, late_min: late, early_min: b0 < a ? 0 : early, ot_hours: Math.round(ot * 10) / 10 };
}
siteAttDay = async function (pno, el, day) {
  S._saD = day;
  const [team, rows, { data: P }] = await Promise.all([teamOf(pno), fetchAll(() => S.sb.from('site_attendance').select('*').eq('project_no', pno).eq('work_date', day)).catch(() => []), S.sb.from('projects').select('project_no,site_hours,site_lat,site_lng').eq('project_no', pno).maybeSingle()]);
  const sh = siteHours(P), ppl = team.filter(t => t.employee_id), rec = id => rows.find(r => String(r.employee_id) === String(id)), locked = rows.some(r => r.approved), can = await siteCan(pno);
  const sig = rows.find(r => r.sign), sub = rows.find(r => r.submitted_at);
  el.innerHTML = `<div class="card"><div class="filters"><div><label>${L('اليوم', 'Day')}</label><input type="date" id="sa-d" value="${day}" max="${today()}"></div>
      <div class="sh-box">⏰ ${L('مواعيد الموقع', 'Site hours')}: <b class="num">${esc(sh.from)}–${esc(sh.to)}</b> — ${L('سماحية لحد', 'grace until')} <b class="num">${esc(sh.grace)}</b> — ${L('أوفر تايم من', 'overtime from')} <b class="num">${esc(sh.ot_from)}</b> <span class="muted">(${L('9 ساعات شغل + ساعة راحة مش محسوبة', '9 working hours + a 1-hour unpaid break')})</span></div>
      <div class="grow"></div>${locked ? `<span class="pill in">✔ ${L('معتمد من مدير التركيبات', 'Approved by the installation manager')}</span>` : rows.length ? `<span class="pill ret">${L('مستني اعتماد مدير التركيبات', 'Waiting for the manager')}</span>` : ''}</div>
    ${sub ? `<div class="muted">✍ ${esc(sub.recorded_by_name || '')} — ${L('اتبعت', 'submitted')} ${esc(dtL(sub.submitted_at))} — ${esc(VERIF[sub.verified] || '')}${sub.gps_lat != null ? ` — 📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${sub.gps_lat},${sub.gps_lng}">${L('الموقع', 'location')}</a>${sub.dist_m != null ? ` (${fmt(sub.dist_m)} m ${L('من الموقع', 'from the site')})` : ''}` : ''}</div>` : ''}
    ${!ppl.length ? `<div class="empty">${L('مفيش فريق متعيّن للمشروع ده — مدير التركيبات يعيّنه من "فريق المواقع"', 'No team assigned yet')}</div>` : `
    <div class="bulk"><label class="chk"><input type="checkbox" id="sa-all"> ${L('الكل حاضر', 'All present')}</label><span>${L('من', 'In')}</span><input type="time" id="sa-in0" value="${esc(sh.from)}"><span>${L('لـ', 'Out')}</span><input type="time" id="sa-out0" value="${esc(sh.to)}"><button class="btn ghost sm" id="sa-apply">${L('طبّق على المحدد', 'Apply to ticked')}</button></div>
    <div class="tbl-wrap"><table class="grid att-t"><thead><tr><th>${L('حاضر', 'Present')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Role')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('تأخير / خروج بدري', 'Late / early')}</th><th>${L('أوفر تايم', 'Overtime')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${ppl.map(t => { const r = rec(t.employee_id); return `<tr data-e="${t.employee_id}" data-role="${t.role}" class="${r?.unpaid ? 'unpaid-row' : ''}"><td><input type="checkbox" data-p ${r ? (r.present ? 'checked' : '') : ''}></td><td>${esc(t.name)}${r?.unpaid ? ` <span class="pill out" title="${esc(r.unpaid_reason || '')}">🔴 ${L('بدون أجر', 'Unpaid')}</span>` : ''}${r?.override_by_name ? ` <span class="pill gray" title="${esc(r.override_reason || '')}">${L('اتلغى البدون أجر', 'Unpaid overridden')}</span>` : ''}</td><td>${esc(TROLE[t.role])}</td>
      <td><input type="time" data-i value="${esc(String(r?.time_in || '').slice(0, 5))}"></td><td><input type="time" data-o value="${esc(String(r?.time_out || '').slice(0, 5))}"></td><td class="num" data-h>${fmt(r?.hours)}</td><td class="num" data-l>${r && (r.late_min || r.early_min) ? `${r.late_min ? '⏰' + r.late_min : ''} ${r.early_min ? '↩' + r.early_min : ''}` : ''}</td><td class="num" data-ot>${r?.ot_hours ? fmt(r.ot_hours, 1) : ''}</td><td><input data-n value="${esc(r?.notes || '')}"></td></tr>`; }).join('')}</tbody></table></div>
    ${can && !locked ? `<h3 class="sec">✍ ${L('توقيع المسؤول', 'Signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="sa-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div><div style="margin:6px 0"><span class="link" id="sa-clr">${L('امسح التوقيع', 'Clear')}</span></div>
      <p class="muted">📍 ${L('لازم تفتح اللوكيشن (GPS) — من غيره الحضور مش هيتسجل. وبعد التوقيع التليفون هيطلب بصمتك أو Face ID (أو باسورد حسابك).', 'Location (GPS) is required — without it the attendance is not saved. After signing, the phone asks for your fingerprint / Face ID (or your account password).')}</p>
      <button class="btn green" id="sa-ok">✔ ${L('حفظ الحضور وإرساله للاعتماد', 'Save and send for approval')}</button>` : sig ? `<div><img class="sig-img" src="${esc(sig.sign)}" alt=""></div>` : ''}`}</div>`;
  $('#sa-d', el).onchange = e => siteAttDay(pno, el, e.target.value || today());
  if (!ppl.length) return;
  if (locked || !can) { $$('input', el).forEach(x => { if (x.id !== 'sa-d') x.disabled = true; }); return; }
  const calc = tr => { const c = attCalc(sh, $('[data-i]', tr).value, $('[data-o]', tr).value); $('[data-h]', tr).textContent = c ? fmt(c.hours, 1) : ''; $('[data-l]', tr).textContent = c && (c.late_min || c.early_min) ? `${c.late_min ? '⏰' + c.late_min : ''} ${c.early_min ? '↩' + c.early_min : ''}` : ''; $('[data-ot]', tr).textContent = c?.ot_hours ? fmt(c.ot_hours, 1) : ''; };
  $$('tr[data-e]', el).forEach(tr => $$('input[type=time]', tr).forEach(x => { x.onchange = () => calc(tr); }));
  $('#sa-all', el).onchange = e => $$('[data-p]', el).forEach(c => { c.checked = e.target.checked; });
  $('#sa-apply', el).onclick = () => $$('tr[data-e]', el).forEach(tr => { if ($('[data-p]', tr).checked) { $('[data-i]', tr).value = $('#sa-in0', el).value; $('[data-o]', tr).value = $('#sa-out0', el).value; calc(tr); } });
  const pad = sigPad($('#sa-sig', el)); $('#sa-clr', el).onclick = () => pad.clear();
  $('#sa-ok', el).onclick = async () => {
    const out = $$('tr[data-e]', el).map(tr => { const p = $('[data-p]', tr).checked, ti = $('[data-i]', tr).value || null, to = $('[data-o]', tr).value || null, id = Number(tr.dataset.e), c = p ? attCalc(sh, ti, to) : null;
      return { project_no: pno, work_date: day, employee_id: id, name: ppl.find(t => t.employee_id === id)?.name || '', role: tr.dataset.role, present: p, time_in: p ? ti : null, time_out: p ? to : null, hours: c?.hours || 0, late_min: c?.late_min || 0, early_min: c?.early_min || 0, ot_hours: c?.ot_hours || 0, notes: $('[data-n]', tr).value.trim() || null }; });
    if (out.some(r => r.present && (!r.time_in || !r.time_out))) return toast(L('اكتب ساعة الحضور والانصراف لكل حد حاضر (بالدقيقة)', 'Enter in and out (to the minute) for everyone present'), true);
    if (pad.empty()) return toast(L('امضي الأول في المربع', 'Sign in the box first'), true);
    const b = $('#sa-ok', el); b.disabled = true;
    try {
      const gps = await getGPS(); if (!gps) { b.disabled = false; return toast(L('لازم تفتح اللوكيشن (GPS) وتسمح للبرنامج — الحضور مش هيتسجل من غيره', 'Turn on location (GPS) and allow it — attendance is not saved without it'), true); }
      let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك علشان الحضور يتسجل', 'Identity confirmation is required'), true); }
      let dist = null;
      if (P?.site_lat != null && P?.site_lng != null) dist = geoDist({ lat: Number(P.site_lat), lng: Number(P.site_lng) }, gps);
      else await S.sb.from('projects').update({ site_lat: gps.lat, site_lng: gps.lng }).eq('project_no', pno);
      const at = new Date().toISOString(), sign = pad.data();
      const recs = out.map(({ role, ...r }, i) => ({ ...r, recorded_by_name: myName(), recorded_by: S.user?.id || null, approved: false, gps_lat: gps.lat, gps_lng: gps.lng, gps_acc: gps.acc, dist_m: dist, verified: how, submitted_at: at, sign: i === 0 ? sign : null }));
      const { error } = await S.sb.from('site_attendance').upsert(recs, { onConflict: 'project_no,work_date,employee_id' }); if (error) throw error;
      await notify(['dept:installation', 'ceo'], `🕘 ${pno} ${pname(pno)} — ${day}: ${out.filter(r => r.present).length}/${out.length} ${L('حاضر — مستني اعتمادك', 'present — waiting for your approval')}`, { project_no: pno, kind: 'inst_att' });
      if (dist != null && dist > 1000) await notify(['dept:installation', 'installation', 'ceo'], `📍 ${pno} — ${day}: ${myName()} ${L('سجّل الحضور على بعد', 'recorded attendance')} ${fmt(dist / 1000, 1)} km ${L('من الموقع', 'away from the site')}`, { project_no: pno, kind: 'inst_att' });
      const lt = out.filter(r => r.present && (r.late_min || r.early_min));
      if (lt.length) await notify('hr', `⏰ ${pno} — ${day}: ${lt.map(r => `${r.name}${r.late_min ? ' ' + L('تأخير', 'late') + ' ' + r.late_min + 'د' : ''}${r.early_min ? ' ' + L('خروج بدري', 'early') + ' ' + r.early_min + 'د' : ''}`).join('، ')}`, { project_no: pno, kind: 'site_late' });
      toast(L('اتحفظ واتبعت للاعتماد ✔', 'Saved and sent for approval ✔')); siteAttDay(pno, el, day);
    } catch (e) { fail(e); b.disabled = false; } };
};
function attApproveModal(x) {
  const ed = instMgr() && !x.ok, s0 = x.rs.find(r => r.submitted_at) || {}, sig = x.rs.find(r => r.sign);
  const m = modal({ wide: true, title: `🕘 ${x.pno} — ${x.day}`, body: `<table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('حاضر', 'Present')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('تأخير / بدري', 'Late / early')}</th><th>OT</th><th>${L('الإنتاجية', 'Productivity')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${x.rs.map(r => `<tr class="${r.unpaid ? 'unpaid-row' : ''}"><td>${esc(r.name || '')}</td><td>${r.present ? ynh('yes') : `<span class="pill out">${L('غايب', 'Absent')}</span>`}</td><td class="num">${esc(String(r.time_in || '').slice(0, 5))}</td><td class="num">${esc(String(r.time_out || '').slice(0, 5))}</td><td class="num">${fmt(r.hours, 1)}</td>
      <td class="num">${r.late_min ? '⏰' + r.late_min : ''} ${r.early_min ? '↩' + r.early_min : ''}</td><td class="num">${r.ot_hours ? fmt(r.ot_hours, 1) : ''}</td>
      <td>${r.unpaid ? `<span class="pill out" title="${esc(r.unpaid_reason || '')}">🔴 ${L('بدون أجر', 'Unpaid')}</span>${instMgr() ? ` <button class="btn ghost sm" data-ov="${r.id}">${L('إلغاء (بسبب)', 'Override')}</button>` : ''}` : r.override_by_name ? `<span class="pill gray" title="${esc(r.override_reason || '')}">${L('اتلغى', 'Overridden')}: ${esc(r.override_by_name)}</span>` : ''}</td><td>${esc(r.notes || '')}</td></tr>`).join('')}</tbody></table>
    <p class="muted">${L('سجّله', 'Recorded by')}: ${esc(x.by || '')}${s0.submitted_at ? ` — ${esc(dtL(s0.submitted_at))} — ${esc(VERIF[s0.verified] || '')}` : ''}${s0.gps_lat != null ? ` — 📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${s0.gps_lat},${s0.gps_lng}">${L('الموقع', 'location')}</a>${s0.dist_m != null ? ` (${fmt(s0.dist_m)} m)` : ''}` : ` — <span class="neg">${L('بدون GPS', 'no GPS')}</span>`}${x.ok ? ' — ' + L('اعتمده', 'approved by') + ' ' + esc(x.rs[0].approved_by_name || '') : ''}</p>
    ${sig ? `<img class="sig-img" src="${esc(sig.sign)}" alt="">` : ''}`,
    foot: ed ? `<button class="btn red" id="ao-back">↩ ${L('رجّعه للتعديل', 'Return for correction')}</button><button class="btn green" id="ao-ok">✔ ${L('اعتماد', 'Approve')}</button>` : '' });
  addChat('siteatt', x.pno + '|' + x.day, `🕘 ${x.pno} — ${x.day}`, x.pno, ['dept:installation', 'hr']);
  $$('[data-ov]', m.el).forEach(b => b.onclick = async () => { const why = await prompt2(L('سبب إلغاء "بدون أجر"', 'Reason for overriding "unpaid"'), ''); if (!why) return;
    const { error } = await S.sb.from('site_attendance').update({ unpaid: false, override_by_name: myName(), override_reason: why }).eq('id', Number(b.dataset.ov)); if (error) return fail(error);
    await notify('hr', `↩ ${x.pno} — ${x.day}: ${L('مدير التركيبات لغى "بدون أجر"', 'the installation manager overrode "unpaid"')} — ${why}`, { project_no: x.pno, kind: 'site_unpaid' }); m.close(); toast('✔'); go(S.page); });
  if (!ed) return;
  $('#ao-ok', m.el).onclick = async () => { const { error } = await S.sb.from('site_attendance').update({ approved: true, approved_by_name: myName(), approved_at: new Date().toISOString() }).in('id', x.rs.map(r => r.id)); if (error) return fail(error); m.close(); toast(L('اتعتمد ✔', 'Approved ✔')); refreshInbox(); go(S.page); };
  $('#ao-back', m.el).onclick = async () => { const n = await prompt2(L('المطلوب تعديله', 'What to correct'), ''); if (!n) return; const rid = x.rs[0].recorded_by;
    if (rid) await notify('user:' + rid, `↩ ${x.pno} — ${x.day}: ${L('مدير التركيبات رجّع الحضور للتعديل', 'the manager returned the attendance')} — ${n}`, { project_no: x.pno, kind: 'inst_site' }); m.close(); toast(L('اتبعت للمهندس / المشرف', 'Sent back')); };
}

/* ── Site teams & site hours ── */

// ── from r5b.js ──
async function teamOf(pno) { return (await fetchAll(() => S.sb.from('project_team').select('*').eq('project_no', pno).eq('active', true).order('id')).catch(() => [])); }
async function siteCan(pno) { if (isCEO()) return true; return (await myTeamProjects()).includes(pno); }
const TROLE = { engineer: L('مهندس الموقع', 'Site engineer'), supervisor: L('مشرف التركيب', 'Erection supervisor'), worker: L('عامل', 'Worker') };
const VERIF = { biometric: L('✔ تم التأكيد ببصمة / رمز الجهاز', '✔ Confirmed with device biometrics / passcode'), password: L('✔ تم التأكيد بباسورد الحساب', '✔ Confirmed with the account password') };

// ── from r6.js ──
const SH_DEF = { from: '07:00', to: '17:00', grace: '07:15', ot_from: '17:00' };
const siteHours = p => Object.assign({}, SH_DEF, p?.site_hours || {});
const OT_RATE = 10;
