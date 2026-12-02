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
// approval by the installation manager
// replaced later — see the newer version
Object.assign(PAGES, { inst_team: { t: 'فريق المواقع', ico: '👷', r: () => pageInstTeam(), g: 'inst' }, inst_att: { t: 'حضور الموقع', ico: '🕘', r: () => pageSiteAtt(), g: 'inst' }, inst_att_ok: { t: 'اعتماد حضور المواقع', ico: '✅', r: () => pageSiteAttOk(), g: 'inst' } });
Object.assign(NOTICE_GO, { inst_site: 'inst_att', inst_att: 'inst_att_ok' }); 
// who did what: only this project's team, and only people present that day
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
// the seal on the delivery note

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

Object.assign(EN, { 'فريق المواقع': 'Site teams', 'حضور الموقع': 'Site attendance', 'اعتماد حضور المواقع': 'Approve site attendance' });
