/* RAFCO ERP 2.2 — round 5 part B: signed site receipt (note 12), site team + daily attendance + who did what (13), progress on project cards (14). */
'use strict';

// ======================================================================
//  Note 14 — progress of every project (fabrication + erection) for the cards
// ======================================================================
async function projPctMap(codes) {
  codes = [...new Set(codes.filter(Boolean))]; if (!codes.length) return {};
  const key = codes.slice().sort().join(','); if (S._pctC && S._pctC.k === key && Date.now() - S._pctC.t < 60000) return S._pctC.m;
  const its = await fetchAll(() => S.sb.from('fab_items').select('project_no,kind,weight_kg,qty,cut,st_fab,st_weld,st_blast,st_paint,ready_ship,st_lift,st_torque,st_handover,received,location').in('project_no', codes).eq('approved', true)).catch(() => []);
  const by = {}; its.forEach(i => (by[i.project_no] = by[i.project_no] || []).push(i));
  const m = {}; for (const c of codes) { const x = by[c] || []; m[c] = { fab: x.length ? fabProgress(x).total : 0, inst: x.length ? instProgress(x).total : 0 }; }
  S._pctC = { k: key, t: Date.now(), m }; return m;
}

// ======================================================================
//  Note 13 — site team per project: engineer and / or supervisor (at least one) + workers
// ======================================================================
const instMgr = () => isCEO() || isHead('installation');
async function teamOf(pno) { return (await fetchAll(() => S.sb.from('project_team').select('*').eq('project_no', pno).eq('active', true).order('id')).catch(() => [])); }
async function myTeamProjects() { if (!S.user?.id) return []; const r = await fetchAll(() => S.sb.from('project_team').select('project_no,role').eq('active', true).eq('profile_id', S.user.id).in('role', ['engineer', 'supervisor'])).catch(() => []); return [...new Set(r.map(x => x.project_no))]; }
async function siteCan(pno) { if (isCEO()) return true; return (await myTeamProjects()).includes(pno); }
const TROLE = { engineer: L('مهندس الموقع', 'Site engineer'), supervisor: L('مشرف التركيب', 'Erection supervisor'), worker: L('عامل', 'Worker') };
async function instOrderProjects() {
  const os = await fetchAll(() => S.sb.from('project_orders').select('project_no,status').eq('stage', 'installation').neq('status', 'cancelled')).catch(() => []);
  return [...new Set(os.map(o => o.project_no))];
}
async function pageInstTeam() {
  $('#page').innerHTML = `<div class="page-head"><h1>👷 ${L('فريق المواقع', 'Site teams')}</h1><div class="grow"></div><span class="muted">${L('مدير التركيبات بيعيّن مهندس و / أو مشرف (واحد على الأقل) والعمال لكل مشروع', 'The installation manager assigns an engineer and / or a supervisor (at least one) and the workers')}</span></div><div id="it-b"></div>`;
  await pickProject($('#it-b'), async () => (await instOrderProjects()).map(c => ({ code: c, name: pname(c) })), teamEditor, S._pick);
}
async function teamEditor(pno, el) {
  const [team, ppl] = await Promise.all([teamOf(pno), peopleAll(true)]); const act = ppl.filter(p => p.active !== false && !p.terminated_at), ed = instMgr();
  const cur = r => team.find(t => t.role === r), wk = new Set(team.filter(t => t.role === 'worker').map(t => String(t.employee_id)));
  const opt = (r) => `<option value="none" ${cur(r) ? '' : 'selected'}>— ${r === 'engineer' ? L('بدون مهندس', 'No engineer') : L('بدون مشرف', 'No supervisor')} —</option>${act.map(p => `<option value="${p.id}" ${String(cur(r)?.employee_id) === String(p.id) ? 'selected' : ''} ${p.profile_id ? '' : 'disabled'}>${esc(p.name)}${p.position ? ' — ' + esc(p.position) : ''}${p.profile_id ? '' : ' (' + L('مالوش حساب في البرنامج', 'no app account') + ')'}</option>`).join('')}`;
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">👷 ${esc(pno)} — ${esc(pname(pno))}</h3>
    <div class="form-grid"><div class="field"><label>${TROLE.engineer}</label><select id="tm-e" ${ed ? '' : 'disabled'}>${opt('engineer')}</select></div><div class="field"><label>${TROLE.supervisor}</label><select id="tm-s" ${ed ? '' : 'disabled'}>${opt('supervisor')}</select></div></div>
    <p class="muted">${L('لازم واحد منهم على الأقل. هو اللي بيستلم الشحنات في الموقع ويسجّل الحضور والشغل — ولازم يكون له حساب في البرنامج.', 'At least one is required. He receives shipments at site and records attendance and work — he needs an app account.')}</p>
    <h3 class="sec">${L('العمال', 'Workers')} (<span id="tm-n">${wk.size}</span>)</h3><input type="search" id="tm-q" placeholder="${L('بحث بالاسم أو الوظيفة', 'Search name or job')}">
    <div class="tm-list" style="max-height:340px;overflow:auto;margin-top:6px">${act.map(p => `<label class="chk team-row" data-q="${esc((p.name + ' ' + (p.position || '') + ' ' + (p.emp_no || '')).toLowerCase())}"><input type="checkbox" data-w="${p.id}" ${wk.has(String(p.id)) ? 'checked' : ''} ${ed ? '' : 'disabled'}> ${esc(p.name)} <span class="muted">${esc(p.position || '')} ${p.emp_type === 'daily' ? '— ' + L('يومي', 'daily') : ''}</span></label>`).join('')}</div>
    ${ed ? `<div style="margin-top:10px"><button class="btn green" id="tm-ok">✔ ${L('حفظ فريق المشروع', 'Save the project team')}</button></div>` : ''}</div>`;
  $('#tm-q', el).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.team-row', el).forEach(r => r.style.display = !q || r.dataset.q.includes(q) ? '' : 'none'); };
  $$('[data-w]', el).forEach(c => c.onchange = () => { $('#tm-n', el).textContent = $$('[data-w]:checked', el).length; });
  if (!ed) return;
  $('#tm-ok', el).onclick = async () => {
    const e = $('#tm-e', el).value, s = $('#tm-s', el).value; if (e === 'none' && s === 'none') return toast(L('لازم تعيّن مهندس أو مشرف على الأقل', 'Assign at least an engineer or a supervisor'), true);
    const want = [...(e !== 'none' ? [['engineer', e]] : []), ...(s !== 'none' ? [['supervisor', s]] : []), ...$$('[data-w]:checked', el).map(c => ['worker', c.dataset.w])];
    const key = (r, id) => r + ':' + id, have = new Map(team.map(t => [key(t.role, t.employee_id), t])), wantK = new Set(want.map(([r, id]) => key(r, id)));
    try {
      const off = team.filter(t => !wantK.has(key(t.role, t.employee_id))).map(t => t.id);
      if (off.length) { const { error } = await S.sb.from('project_team').update({ active: false, to_date: today() }).in('id', off); if (error) throw error; }
      const add = want.filter(([r, id]) => !have.has(key(r, id))).map(([r, id]) => { const p = act.find(x => String(x.id) === String(id)); return { project_no: pno, role: r, employee_id: Number(id), profile_id: p?.profile_id || null, name: p?.name || '', active: true, assigned_by_name: myName() }; });
      if (add.length) { const { error } = await S.sb.from('project_team').insert(add); if (error) throw error; }
      const lead = add.filter(a => a.role !== 'worker' && a.profile_id);
      for (const a of lead) await notify('user:' + a.profile_id, `👷 ${pno} ${pname(pno)}: ${L('اتعيّنت', 'you were assigned as')} ${TROLE[a.role]} — ${L('هتستلم الشحنات وتسجّل الحضور والشغل', 'you receive shipments and record attendance and work')}`, { project_no: pno, kind: 'inst_site' });
      await logEvent({ pcode: pno }, 'note', `${L('فريق الموقع', 'Site team')}: ${want.filter(w => w[0] !== 'worker').map(([r, id]) => TROLE[r] + ' ' + (act.find(x => String(x.id) === String(id))?.name || '')).join('، ')} + ${want.filter(w => w[0] === 'worker').length} ${L('عامل', 'workers')}`);
      toast(L('اتحفظ ✔', 'Saved ✔')); S._myTeam = null; teamEditor(pno, el); refreshInbox();
    } catch (x) { fail(x); } };
}

// daily attendance at site — recorded by the engineer / supervisor
const tdiff = (a, b) => { if (!a || !b) return null; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); let d = (h2 * 60 + m2) - (h1 * 60 + m1); if (d < 0) d += 1440; return Math.round(d / 6) / 10; };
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
// approval by the installation manager
async function pageSiteAttOk() {
  const rows = await fetchAll(() => S.sb.from('site_attendance').select('*').order('work_date', { ascending: false }).limit(3000)).catch(() => []);
  const g = {}; rows.forEach(r => { const k = r.project_no + '|' + r.work_date; (g[k] = g[k] || []).push(r); });
  const groups = Object.entries(g).map(([k, rs]) => ({ k, pno: rs[0].project_no, day: rs[0].work_date, rs, ok: rs.every(r => r.approved), by: rs[0].recorded_by_name })).sort((a, b) => (a.ok - b.ok) || (b.day > a.day ? 1 : -1));
  $('#page').innerHTML = `<div class="page-head"><h1>✅ ${L('اعتماد حضور المواقع', 'Approve site attendance')}</h1></div><div id="ao-g"></div>`;
  grid($('#ao-g'), { rows: groups, footer: false, onRow: x => attApproveModal(x), cols: [{ key: 'day', label: L('اليوم', 'Day'), f: x => `<span class="num">${esc(x.day)}</span>` }, { key: 'pno', label: L('المشروع', 'Project'), f: x => `<b class="ltr">${esc(x.pno)}</b> ${esc(pname(x.pno))}` },
    { key: 'n', label: L('حاضر', 'Present'), num: true, v: x => x.rs.filter(r => r.present).length }, { key: 't', label: L('من', 'of'), num: true, v: x => x.rs.length }, { key: 'h', label: L('ساعات', 'Hours'), num: true, v: x => x.rs.reduce((a, r) => a + nz(r.hours), 0) },
    { key: 'by', label: L('سجّله', 'Recorded by') }, { key: 'ok', label: L('الحالة', 'Status'), f: x => x.ok ? `<span class="pill in">✔ ${L('معتمد', 'Approved')}</span>` : `<span class="pill ret">${L('مستني اعتمادك', 'Waiting')}</span>` }] });
}
function attApproveModal(x) {
  const ed = instMgr() && !x.ok;
  const m = modal({ wide: true, title: `🕘 ${x.pno} — ${x.day}`, body: `<table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('حاضر', 'Present')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${x.rs.map(r => `<tr><td>${esc(r.name || '')}</td><td>${r.present ? ynh('yes') : `<span class="pill out">${L('غايب', 'Absent')}</span>`}</td><td class="num">${esc(String(r.time_in || '').slice(0, 5))}</td><td class="num">${esc(String(r.time_out || '').slice(0, 5))}</td><td class="num">${fmt(r.hours, 1)}</td><td>${esc(r.notes || '')}</td></tr>`).join('')}</tbody></table>
    <p class="muted">${L('سجّله', 'Recorded by')}: ${esc(x.by || '')}${x.ok ? ' — ' + L('اعتمده', 'approved by') + ' ' + esc(x.rs[0].approved_by_name || '') : ''}</p>`,
    foot: ed ? `<button class="btn red" id="ao-back">↩ ${L('رجّعه للتعديل', 'Return for correction')}</button><button class="btn green" id="ao-ok">✔ ${L('اعتماد', 'Approve')}</button>` : '' });
  if (!ed) return;
  $('#ao-ok', m.el).onclick = async () => { const { error } = await S.sb.from('site_attendance').update({ approved: true, approved_by_name: myName(), approved_at: new Date().toISOString() }).in('id', x.rs.map(r => r.id)); if (error) return fail(error); m.close(); toast(L('اتعتمد ✔', 'Approved ✔')); refreshInbox(); go(S.page); };
  $('#ao-back', m.el).onclick = async () => { const n = await prompt2(L('المطلوب تعديله', 'What to correct'), ''); if (!n) return; const rid = x.rs[0].recorded_by;
    if (rid) await notify('user:' + rid, `↩ ${x.pno} — ${x.day}: ${L('مدير التركيبات رجّع الحضور للتعديل', 'the manager returned the attendance')} — ${n}`, { project_no: x.pno, kind: 'inst_site' }); m.close(); toast(L('اتبعت للمهندس / المشرف', 'Sent back')); };
}
Object.assign(PAGES, { inst_team: { t: 'فريق المواقع', ico: '👷', r: () => pageInstTeam(), g: 'inst' }, inst_att: { t: 'حضور الموقع', ico: '🕘', r: () => pageSiteAtt(), g: 'inst' }, inst_att_ok: { t: 'اعتماد حضور المواقع', ico: '✅', r: () => pageSiteAttOk(), g: 'inst' } });
Object.assign(NOTICE_GO, { inst_site: 'inst_att', inst_att: 'inst_att_ok' }); Object.assign(NOTICE_MOD, { inst_site: 'inst', inst_att: 'inst' });

// who did what: only this project's team, and only people present that day
{ const baseSet = setStage; setStage = async function (o) { if (o.dept !== 'installation' || o.val !== 'yes' || !o.pno) return baseSet(o);
    const team = (await teamOf(o.pno)).filter(t => t.employee_id); if (!team.length) { toast(L('مفيش فريق متعيّن للمشروع — مدير التركيبات يعيّنه الأول', 'No site team assigned — the installation manager assigns it first'), true); return false; }
    const ppl = await peopleAll(), ids = new Set(team.map(t => String(t.employee_id)));
    const saved = [S._people, S._peopleAt]; S._people = ppl.filter(p => ids.has(String(p.id))); S._peopleAt = Date.now(); S._wmPno = o.pno;
    try { return await baseSet(o); } finally { [S._people, S._peopleAt] = saved; S._wmPno = null; } }; }
{ const baseW = workersModal; workersModal = async function (o) { const r = await baseW(o); if (!r || !S._wmPno) return r;
    const att = await fetchAll(() => S.sb.from('site_attendance').select('employee_id,present').eq('project_no', S._wmPno).eq('work_date', r.date)).catch(() => []);
    const here = new Set(att.filter(a => a.present).map(a => String(a.employee_id))), bad = r.workers.filter(w => !here.has(String(w.employee_id)));
    if (bad.length && !(await confirmBox(`${bad.map(w => w.name).join('، ')}: ${L('مش متسجل حضوره في الموقع يوم', 'not marked present at site on')} ${r.date}. ${L('تكمل؟', 'Continue?')}`))) return null;
    return r; }; }
// only the assigned engineer / supervisor records erection on his project
{ const baseI = instProject; instProject = async function (pno, el, tab) { await baseI(pno, el, tab); if (await siteCan(pno)) return;
    $$('.bulk', el).forEach(b => b.remove()); $$('input[data-id]', el).forEach(c => c.remove());
    el.insertAdjacentHTML('afterbegin', `<div class="msg wait">${L('التسجيل هنا للمهندس أو المشرف المتعيّن على المشروع ده بس', 'Only the engineer / supervisor assigned to this project records here')}</div>`); }; }

// ======================================================================
//  Note 12 — receipt at site: signature + device confirmation (biometric / device code, or the account password) + GPS
// ======================================================================
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function deviceVerify() {
  try { if (!window.PublicKeyCredential || !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return null; } catch (e) { return null; }
  const k = 'rafco_wa_' + (S.user?.id || ''), ch = crypto.getRandomValues(new Uint8Array(32)); let id = null; try { id = localStorage.getItem(k); } catch (e) {}
  const create = async () => { const c = await navigator.credentials.create({ publicKey: { challenge: ch, rp: { name: 'RAFCO ERP' }, user: { id: new TextEncoder().encode(String(S.user?.id || 'u')).slice(0, 64), name: S.user?.email || 'rafco', displayName: ME().full_name || 'RAFCO' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000 } });
    try { localStorage.setItem(k, b64u(c.rawId)); } catch (e) {} return 'biometric'; };
  try { if (!id) return await create();
    const a = await navigator.credentials.get({ publicKey: { challenge: ch, allowCredentials: [{ type: 'public-key', id: unb64u(id) }], userVerification: 'required', timeout: 60000 } }); return a ? 'biometric' : null;
  } catch (e) { if (id && e && e.name === 'NotAllowedError') return null; try { if (id) { localStorage.removeItem(k); return await create(); } } catch (x) {} return null; }
}
function passwordVerify() {
  return new Promise(res => { let done = false; const m = modal({ title: '🔒 ' + L('تأكيد بالباسورد', 'Confirm with your password'), body: `<p>${L('الجهاز ده مفيهوش بصمة أو التأكيد اتلغى — اكتب باسورد حسابك علشان نتأكد إنك صاحب الحساب.', 'No device check available — enter your account password to confirm it is you.')}</p><input type="password" id="pv-p" class="ltr" autocomplete="current-password">`,
      foot: `<button class="btn green" id="pv-ok">${L('تأكيد', 'Confirm')}</button>` });
    $('#pv-ok', m.el).onclick = async () => { const p = $('#pv-p', m.el).value; if (!p) return; const { error } = await S.sb.auth.signInWithPassword({ email: S.user.email, password: p }); if (error) return toast(L('الباسورد غلط', 'Wrong password'), true); done = true; m.close(); res('password'); };
    const x = $('.x', m.el); if (x) x.addEventListener('click', () => { if (!done) res(null); }); });
}
const getGPS = () => new Promise(res => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); });
function sigPad(box) {
  const c = $('canvas', box), ctx = c.getContext('2d'); let drawing = false, any = false;
  const fit = () => { const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1; c.width = r.width * d; c.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, r.width, r.height); ctx.lineWidth = 2.4; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1f4d'; any = false; $('.sig-hint', box).style.display = ''; };
  setTimeout(fit, 30);
  const pt = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.onpointerdown = e => { drawing = true; c.setPointerCapture(e.pointerId); const [x, y] = pt(e); ctx.beginPath(); ctx.moveTo(x, y); e.preventDefault(); };
  c.onpointermove = e => { if (!drawing) return; const [x, y] = pt(e); ctx.lineTo(x, y); ctx.stroke(); if (!any) { any = true; $('.sig-hint', box).style.display = 'none'; } e.preventDefault(); };
  c.onpointerup = c.onpointercancel = () => { drawing = false; };
  return { clear: fit, empty: () => !any, data: () => { const o = document.createElement('canvas'), w = 480, h = Math.round(480 * c.height / c.width); o.width = w; o.height = h; const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0, w, h); return o.toDataURL('image/png'); } };
}
const VERIF = { biometric: L('✔ تم التأكيد ببصمة / رمز الجهاز', '✔ Confirmed with device biometrics / passcode'), password: L('✔ تم التأكيد بباسورد الحساب', '✔ Confirmed with the account password') };
receiveDN = async function (d) {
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
};
// the seal on the delivery note
{ const baseP = printDN; printDN = async function (dn, items) {
    if (!dn.recv_sign && !dn.recv_name) return baseP(dn, items);
    const e = v => esc(v ?? ''), at = dn.recv_at ? new Date(dn.recv_at) : null;
    const seal = `<div class="recv-seal pg-keep" style="margin-top:8px"><b>RECEIVED AT SITE — تم الاستلام في الموقع</b><table class="qt terms" style="margin-top:4px"><tbody>
      <tr><td rowspan="5" style="width:230px;text-align:center">${dn.recv_sign ? `<img src="${e(dn.recv_sign)}" alt="signature">` : ''}</td><td class="lbl">NAME الاسم</td><td>${e(dn.recv_name)}</td></tr><tr><td class="lbl">POSITION الوظيفة</td><td>${e(dn.recv_role)}</td></tr>
      <tr><td class="lbl">DATE / TIME</td><td>${at ? e(at.toLocaleDateString('en-GB') + ' ' + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) : ''}</td></tr><tr><td class="lbl">VERIFIED</td><td>${e(VERIF[dn.recv_verified] || '')}</td></tr>
      <tr><td class="lbl">GPS</td><td>${dn.recv_lat != null ? `${fmt(dn.recv_lat, 6)}, ${fmt(dn.recv_lng, 6)} (±${fmt(dn.recv_acc)} m)` : L('لم يتم مشاركة الموقع', 'location not shared')}</td></tr></tbody></table></div>`;
    const op = printPages; printPages = (inner, name, opt) => { printPages = op; return op(inner.replace('<div class="dn-sign">', seal + '<div class="dn-sign">'), name.replace('.pdf', ' - SIGNED.pdf'), opt); };
    try { return await baseP(dn, items); } finally { printPages = op; } }; }

// ======================================================================
//  alerts in the installation module
// ======================================================================
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'inst') return;
  const mine = isCEO() ? null : await myTeamProjects();
  // shipments coming to my sites
  const dns = (await q(() => fetchAll(() => S.sb.from('delivery_notes').select('*').eq('status', 'issued').order('id')))).filter(d => !mine || mine.includes(d.project_no));
  dns.forEach(d => out.push({ txt: `📥 <b class="ltr">${esc(d.dn_no)}</b> — ${esc(d.project_no)} ${esc(pname(d.project_no))} — ${esc(d.truck_no || '')} ${esc(d.driver_name || '')}${d.eta ? ' — ETA ' + esc(dtL(d.eta)) : ''} <span class="muted">${L('شحنة جاية — سجّل الاستلام ووقّع', 'shipment coming — receive and sign')}</span>`, btn: L('استلام', 'Receive'), fn: () => receiveDN(d) }));
  // today's attendance not recorded yet on my sites
  if (mine && mine.length) { const td = await q(() => fetchAll(() => S.sb.from('site_attendance').select('project_no').eq('work_date', today()).in('project_no', mine)));
    mine.filter(p => !td.some(r => r.project_no === p)).forEach(p => out.push({ txt: `🕘 ${esc(p)} ${esc(pname(p))} — ${L('حضور النهارده لسه ما اتسجلش', "today's attendance is not recorded yet")}`, btn: L('سجّل', 'Record'), fn: () => { S._pick = p; S._saD = today(); go('inst_att'); } })); }
  if (!instMgr()) return;
  // installation orders without a site team
  const [ords, team] = await Promise.all([q(() => fetchAll(() => S.sb.from('project_orders').select('project_no,status').eq('stage', 'installation').in('status', ['issued', 'started']))), q(() => fetchAll(() => S.sb.from('project_team').select('project_no,role').eq('active', true).in('role', ['engineer', 'supervisor'])))]);
  [...new Set(ords.map(o => o.project_no))].filter(p => !team.some(t => t.project_no === p)).forEach(p => out.push({ txt: `👷 ${esc(p)} ${esc(pname(p))} — ${L('مدير المشروع أصدر أمر التركيب — عيّن مهندس / مشرف والعمال', 'installation order issued — assign the engineer / supervisor and workers')}`, btn: L('عيّن الفريق', 'Assign team'), fn: () => { S._pick = p; go('inst_team'); } }));
  // attendance waiting for approval
  const pend = await q(() => fetchAll(() => S.sb.from('site_attendance').select('project_no,work_date').eq('approved', false)));
  const gp = [...new Set(pend.map(r => r.project_no + '|' + r.work_date))];
  if (gp.length) out.push({ txt: `✅ ${gp.length} ${L('يوم حضور في المواقع مستني اعتمادك', 'site attendance days waiting for your approval')}`, btn: L('اعتماد', 'Approve'), fn: () => go('inst_att_ok') });
});

{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('inst_team', 'inst_work'); place('inst_att', 'inst_team'); place('inst_att_ok', 'inst_att'); }
Object.assign(EN, { 'فريق المواقع': 'Site teams', 'حضور الموقع': 'Site attendance', 'اعتماد حضور المواقع': 'Approve site attendance' });
