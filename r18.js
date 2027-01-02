/* RAFCO ERP — round 18 (notes batch of 2026-12-12 evening)
   Wrappers over the earlier modules; loaded after r17.js. */
'use strict';

// ======================================================================
//  N3. the day rate is required for every daily worker (HR form)
// ======================================================================
{ const base = editPerson; editPerson = async function (e, type) {
    await base(e, type);
    const m = $$('.modal-bg').pop(); if (!m) return; const ok = $('#e-ok', m); if (!ok) return;
    const lab = () => { const dy = $('#e-dy', m); if (dy) { const l = dy.closest('.field')?.querySelector('label'); if (l && !/\*/.test(l.textContent)) l.textContent += ' *'; dy.required = true; } };
    lab(); const ty = $('#e-ty', m); if (ty) ty.addEventListener('change', () => setTimeout(lab, 0));
    ok.addEventListener('click', ev => { if (($('#e-ty', m)?.value) !== 'daily') return; const v = Number($('#e-dy', m)?.value);
      if (!(v > 0)) { ev.stopImmediatePropagation(); ev.preventDefault(); toast(L('اكتب اليومية — العامل اليومي مايتسجلش من غير يوميته', 'Enter the day rate — a daily worker cannot be saved without it'), true); $('#e-dy', m)?.focus(); } }, true);
  }; }

// ======================================================================
//  N1. HR → daily workers: approved site / work days not paid yet, and what he is owed;
//      workers with approved days and no day rate are listed first, with a box to set the rate
// ======================================================================
{ const base = pagePeople; pagePeople = async function (type) {
    await base(type); if (type !== 'daily') return;
    const from = new Date(); from.setDate(from.getDate() - 90);
    let W = []; try { W = await workerDays(from.toYMD(), today(), null); } catch (e) { W = []; }
    const open = W.map(w => ({ ...w, n: Object.values(w.days).filter(d => !d.paid).length })).filter(w => w.n > 0);
    const noRate = open.filter(w => !(w.rate > 0));
    const box = document.createElement('div'); box.id = 'dw-due';
    box.innerHTML = `${noRate.length ? `<div class="msg err">⚠ ${L('عمال ليهم حضور معتمد ومفيش يومية متسجلة — اكتب اليومية علشان تتحسب', 'Workers with approved attendance and no day rate — enter the rate')}:
        <div class="dw-nr">${noRate.map(w => `<span class="dw-it"><b>${esc(w.name)}</b> (${w.n} ${L('يوم', 'days')}) <input type="number" min="1" step="0.5" data-dr="${w.employee_id}" placeholder="${L('اليومية SAR', 'Day rate SAR')}" style="width:110px"> <button class="btn green sm" data-drs="${w.employee_id}">✔</button></span>`).join('')}</div></div>` : ''}
      <h3 class="sec">💵 ${L('مستحقات لسه ما اتصرفتش (آخر 90 يوم — حضور معتمد)', 'Unpaid dues (last 90 days — approved attendance)')}</h3><div id="dw-g"></div>`;
    const g = $('#em-g'); g.parentNode.insertBefore(box, g);
    grid($('#dw-g'), { rows: open, footer: true, cols: [{ key: 'name', label: L('العامل', 'Worker') }, { key: 'contractor', label: L('المقاول', 'Contractor') },
      { key: 'rate', label: L('اليومية', 'Day rate'), num: true, f: w => w.rate > 0 ? money(w.rate) : `<span class="neg">${L('مش متسجلة', 'not set')}</span>` },
      { key: 'n', label: L('أيام مش مصروفة', 'Unpaid days'), num: true, sum: true }, { key: 'p', label: L('المشاريع', 'Projects'), f: w => esc([...new Set(Object.values(w.days).flatMap(d => [...d.projects]))].join(', ')) },
      { key: 'amt', label: L('المستحق', 'Owed'), num: true, sum: true, v: w => w.n * nz(w.rate) }] });
    $$('[data-drs]', box).forEach(b => b.onclick = async () => { const id = Number(b.dataset.drs), v = Number($(`[data-dr="${id}"]`, box).value);
      if (!(v > 0)) return toast(L('اكتب اليومية', 'Enter the day rate'), true);
      const { error } = await S.sb.from('employees').update({ day_rate: v }).eq('id', id); if (error) return fail(error); S._pplAll = null; toast('✔'); pagePeople('daily'); });
  }; }

// ======================================================================
//  N4 + N5. site team: workers grouped by category (daily / sponsored / monthly not sponsored) with chips + search;
//           a person is on one project at a time — the app asks to move him from the other project
// ======================================================================
const CAT3 = { daily: L('عمالة يومية', 'Daily workers'), staff: L('موظفو الشركة', 'Company employees'), monthly: L('عقود أجير', 'Ajeer contracts') };
{ const base = teamEditor; teamEditor = async function (pno, el, unlocked) {
    await base(pno, el, unlocked);
    const list = $('.tm-list', el); if (!list) return;
    const ppl = await peopleAll(), ty = id => (ppl.find(p => String(p.id) === String(id))?.emp_type) || 'staff';
    // category chips + group headers
    const rows = $$('.team-row', list); rows.forEach(r => { const c = $('[data-w]', r); r.dataset.cat = ty(c?.dataset.w); });
    const cnt = k => rows.filter(r => r.dataset.cat === k).length;
    list.insertAdjacentHTML('beforebegin', `<div class="chips tm-cats"><span class="chip on" data-cat="">${L('الكل', 'All')} (${rows.length})</span>${Object.entries(CAT3).map(([k, t]) => `<span class="chip" data-cat="${k}">${t} (${cnt(k)})</span>`).join('')}</div>`);
    ['daily', 'staff', 'monthly'].forEach(k => { const rs = rows.filter(r => r.dataset.cat === k); if (!rs.length) return; const h = document.createElement('div'); h.className = 'tm-gh'; h.dataset.cat = k; h.textContent = CAT3[k]; list.appendChild(h); rs.forEach(r => list.appendChild(r)); });
    let cat = '';
    const apply = () => { const q = ($('#tm-q', el)?.value || '').trim().toLowerCase();
      rows.forEach(r => { r.style.display = (!cat || r.dataset.cat === cat) && (!q || r.dataset.q.includes(q)) ? '' : 'none'; });
      $$('.tm-gh', list).forEach(h => { h.style.display = rows.some(r => r.dataset.cat === h.dataset.cat && r.style.display !== 'none') ? '' : 'none'; }); };
    $$('.tm-cats .chip', el).forEach(c => c.onclick = () => { cat = c.dataset.cat; $$('.tm-cats .chip', el).forEach(x => x.classList.toggle('on', x === c)); apply(); });
    const q = $('#tm-q', el); if (q) { q.placeholder = L('بحث بالاسم أو الوظيفة أو الرقم', 'Search name, job or number'); q.oninput = apply; }
    // who is already on another project
    const busy = await fetchAll(() => S.sb.from('project_team').select('id,project_no,employee_id,role,name').eq('active', true).neq('project_no', pno)).catch(() => []);
    const on = id => busy.filter(b => String(b.employee_id) === String(id));
    rows.forEach(r => { const id = $('[data-w]', r)?.dataset.w, o = on(id); if (o.length) r.insertAdjacentHTML('beforeend', ` <span class="pill ret" title="${L('متسجل على مشروع تاني', 'On another project')}">📍 ${esc([...new Set(o.map(x => x.project_no))].join(', '))}</span>`); });
    ['#tm-e', '#tm-s'].forEach(s => { const sel = $(s, el); if (!sel) return; const mark = () => $$('option', sel).forEach(o => { const b = on(o.value); if (b.length && !/📍/.test(o.textContent)) o.textContent += ` 📍 ${[...new Set(b.map(x => x.project_no))].join(', ')}`; }); mark(); sel.addEventListener('focus', mark); });
    const ok = $('#tm-ok', el); if (!ok) return;
    ok.addEventListener('click', async ev => {
      if (ok.dataset.moved === '1') { delete ok.dataset.moved; return; }
      const e = $('#tm-e', el)?.value, s = $('#tm-s', el)?.value;
      const want = [...(e && e !== 'none' ? [e] : []), ...(s && s !== 'none' ? [s] : []), ...$$('[data-w]:checked', el).map(c => c.dataset.w)];
      const clash = busy.filter(b => want.includes(String(b.employee_id))); if (!clash.length) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      const txt = [...new Map(clash.map(c => [c.employee_id, c])).values()].map(c => `• ${c.name || ''} — ${L('متسجل على', 'on')} ${c.project_no} ${pname(c.project_no)}`).join('\n');
      if (!(await confirmBox(`${L('الناس دي متسجلين على مشروع تاني — الشخص مايتسجلش على أكتر من مشروع في نفس الوقت. تنقلهم لـ', 'These people are on another project — a person is on one project at a time. Move them to')} ${pno}؟\n${txt}`))) return;
      const { error } = await S.sb.from('project_team').update({ active: false, to_date: today() }).in('id', clash.map(c => c.id)); if (error) return fail(error);
      for (const p of [...new Set(clash.map(c => c.project_no))]) await logEvent({ pcode: p }, 'note', `${L('اتنقلوا لمشروع', 'Moved to project')} ${pno}: ${clash.filter(c => c.project_no === p).map(c => c.name).join('، ')}`).catch(() => {});
      S._myTeam = null; ok.dataset.moved = '1'; ok.click(); }, true);
  }; }

// ======================================================================
//  N2. site attendance in two steps: check-in in the morning (time in), check-out at the end of the day (time out → sent for approval)
// ======================================================================
const nowHM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
siteAttDay = async function (pno, el, day) {
  S._saD = day;
  const [team, rows, { data: P }] = await Promise.all([teamOf(pno), fetchAll(() => S.sb.from('site_attendance').select('*').eq('project_no', pno).eq('work_date', day)).catch(() => []), S.sb.from('projects').select('project_no,site_hours,site_lat,site_lng').eq('project_no', pno).maybeSingle()]);
  const sh = siteHours(P), ppl = team.filter(t => t.employee_id), rec = id => rows.find(r => String(r.employee_id) === String(id)), can = await siteCan(pno);
  const locked = rows.some(r => r.approved), sent = rows.some(r => r.submitted_at), started = rows.some(r => r.time_in), isToday = day === today();
  const mode = locked || sent ? 'done' : started ? 'out' : 'in', sig = rows.find(r => r.sign), sub = rows.find(r => r.submitted_at);
  const stTxt = locked ? `<span class="pill in">✔ ${L('معتمد من مدير التركيبات', 'Approved by the installation manager')}</span>` : sent ? `<span class="pill ret">${L('مستني اعتماد مدير التركيبات', 'Waiting for the manager')}</span>` : started ? `<span class="pill ret">🌅 ${L('الحضور اتسجل — سجّل الانصراف آخر اليوم', 'Check-in recorded — record check-out at the end of the day')}</span>` : '';
  el.innerHTML = `<div class="card"><div class="filters"><div><label>${L('اليوم', 'Day')}</label><input type="date" id="sa-d" value="${day}" max="${today()}"></div>
      <div class="sh-box">⏰ ${L('مواعيد الموقع', 'Site hours')}: <b class="num">${esc(sh.from)}–${esc(sh.to)}</b> — ${L('سماحية لحد', 'grace until')} <b class="num">${esc(sh.grace)}</b> — ${L('أوفر تايم من', 'overtime from')} <b class="num">${esc(sh.ot_from)}</b></div>
      <div class="grow"></div>${stTxt}</div>
    ${sub ? `<div class="muted">✍ ${esc(sub.recorded_by_name || '')} — ${L('اتبعت', 'submitted')} ${esc(dtL(sub.submitted_at))} — ${esc(VERIF[sub.verified] || '')}${sub.gps_lat != null ? ` — 📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${sub.gps_lat},${sub.gps_lng}">${L('الموقع', 'location')}</a>${sub.dist_m != null ? ` (${fmt(sub.dist_m)} m)` : ''}` : ''}</div>` : ''}
    ${!ppl.length ? `<div class="empty">${L('مفيش فريق متعيّن للمشروع ده — مدير التركيبات يعيّنه من "فريق المواقع"', 'No team assigned yet')}</div>` : `
    <div class="att-steps"><span class="${mode === 'in' ? 'on' : 'ok'}">① ${L('الحضور (الصبح)', 'Check-in (morning)')}</span><span class="${mode === 'out' ? 'on' : mode === 'done' ? 'ok' : ''}">② ${L('الانصراف (آخر اليوم) وإرسال للاعتماد', 'Check-out (end of day) and send')}</span></div>
    ${can && mode !== 'done' ? `<div class="bulk">${mode === 'in' ? `<label class="chk"><input type="checkbox" id="sa-all"> ${L('الكل حاضر', 'All present')}</label><span>${L('ساعة الحضور', 'Time in')}</span><input type="time" id="sa-t0" value="${isToday ? nowHM() : esc(sh.from)}">` : `<label class="chk"><input type="checkbox" id="sa-all" checked> ${L('الكل', 'All')}</label><span>${L('ساعة الانصراف', 'Time out')}</span><input type="time" id="sa-t0" value="${isToday ? nowHM() : esc(sh.to)}">`}<button class="btn ghost sm" id="sa-apply">${L('طبّق على المحدد', 'Apply to ticked')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid att-t"><thead><tr><th>${mode === 'out' ? L('انصرف', 'Out') : L('حاضر', 'Present')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Role')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('تأخير / خروج بدري', 'Late / early')}</th><th>${L('أوفر تايم', 'Overtime')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${ppl.map(t => { const r = rec(t.employee_id), pres = !!(r && r.present && r.time_in); return `<tr data-e="${t.employee_id}" data-role="${t.role}" class="${r?.unpaid ? 'unpaid-row' : ''} ${mode === 'out' && !pres ? 'att-abs' : ''}">
      <td>${mode === 'in' ? `<input type="checkbox" data-p ${pres ? 'checked' : ''}>` : mode === 'out' ? (pres ? `<input type="checkbox" data-x checked>` : `<input type="checkbox" data-late title="${L('وصل متأخر — سجّل حضوره', 'Arrived late — check him in')}">`) : (r?.present ? '✔' : '—')}</td>
      <td>${esc(t.name)}${mode === 'out' && !pres ? ` <span class="pill gray">${L('مش حاضر الصبح', 'not checked in')}</span>` : ''}${r?.unpaid ? ` <span class="pill out" title="${esc(r.unpaid_reason || '')}">🔴 ${L('بدون أجر', 'Unpaid')}</span>` : ''}</td><td>${esc(TROLE[t.role])}</td>
      <td>${mode === 'in' || (mode === 'out' && !pres) ? `<input type="time" data-i value="${esc(String(r?.time_in || '').slice(0, 5))}">` : `<span class="num">${esc(String(r?.time_in || '').slice(0, 5))}</span>`}</td>
      <td>${mode === 'out' ? `<input type="time" data-o value="${esc(String(r?.time_out || '').slice(0, 5))}" ${pres ? '' : 'disabled'}>` : `<span class="num">${esc(String(r?.time_out || '').slice(0, 5))}</span>`}</td>
      <td class="num" data-h>${r?.hours ? fmt(r.hours, 1) : ''}</td><td class="num" data-l>${r && (r.late_min || r.early_min) ? `${r.late_min ? '⏰' + r.late_min : ''} ${r.early_min ? '↩' + r.early_min : ''}` : ''}</td><td class="num" data-ot>${r?.ot_hours ? fmt(r.ot_hours, 1) : ''}</td>
      <td>${can && mode !== 'done' ? `<input data-n value="${esc(r?.notes || '')}">` : esc(r?.notes || '')}</td></tr>`; }).join('')}</tbody></table></div>
    ${can && mode === 'in' ? `<p class="muted">📍 ${L('لازم تفتح اللوكيشن (GPS). الانصراف هيتسجل آخر اليوم من نفس الشاشة.', 'Location (GPS) is required. Check-out is recorded at the end of the day from this screen.')}</p><button class="btn green" id="sa-in">🌅 ${L('تسجيل الحضور', 'Record check-in')}</button>` : ''}
    ${can && mode === 'out' ? `<div id="sa-ph"></div><h3 class="sec">✍ ${L('توقيع المسؤول', 'Signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="sa-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div><div style="margin:6px 0"><span class="link" id="sa-clr">${L('امسح التوقيع', 'Clear')}</span></div>
      <p class="muted">📍 ${L('لازم تفتح اللوكيشن (GPS) — وبعد التوقيع التليفون هيطلب بصمتك أو Face ID (أو باسورد حسابك).', 'Location (GPS) is required — after signing, the phone asks for your fingerprint / Face ID (or your account password).')}</p>
      <button class="btn green" id="sa-out">🌇 ${L('تسجيل الانصراف وإرسال للاعتماد', 'Record check-out and send for approval')}</button>` : ''}
    ${mode === 'done' ? '<div id="sa-ph"></div>' : ''}${mode === 'done' && sig ? `<div><img class="sig-img" src="${esc(sig.sign)}" alt=""></div>` : ''}`}</div>`;
  $('#sa-d', el).onchange = e => siteAttDay(pno, el, e.target.value || today());
  if (mode === 'done') spShowDay($('#sa-ph', el), pno, day); else spBox($('#sa-ph', el), pno, day, true);
  if (!ppl.length || !can || mode === 'done') { if (mode === 'done' || !can) $$('input', el).forEach(x => { if (x.id !== 'sa-d') x.disabled = true; }); return; }
  const rowOf = tr => { const r = rec(tr.dataset.e); return { ti: $('[data-i]', tr)?.value || String(r?.time_in || '').slice(0, 5) || null, to: $('[data-o]', tr)?.value || null }; };
  const calc = tr => { const { ti, to } = rowOf(tr), c = ti && to ? attCalc(sh, ti, to) : null; $('[data-h]', tr).textContent = c ? fmt(c.hours, 1) : '';
    const late = ti ? attCalc(sh, ti, sh.to) : null; const lm = c ? c.late_min : late?.late_min, em = c?.early_min;
    $('[data-l]', tr).textContent = lm || em ? `${lm ? '⏰' + lm : ''} ${em ? '↩' + em : ''}` : ''; $('[data-ot]', tr).textContent = c?.ot_hours ? fmt(c.ot_hours, 1) : ''; };
  $$('tr[data-e]', el).forEach(tr => { $$('input[type=time]', tr).forEach(x => { x.onchange = () => calc(tr); });
    const lt = $('[data-late]', tr); if (lt) lt.onchange = () => { const i = $('[data-i]', tr), o = $('[data-o]', tr); if (lt.checked) { if (!i.value) i.value = nowHM(); o.disabled = false; } else { i.value = ''; o.value = ''; o.disabled = true; } calc(tr); };
    const x = $('[data-x]', tr); if (x) x.onchange = () => { const o = $('[data-o]', tr); o.disabled = !x.checked; calc(tr); }; });
  $('#sa-all', el).onchange = e => $$(mode === 'in' ? '[data-p]' : '[data-x]', el).forEach(c => { c.checked = e.target.checked; c.onchange?.(); });
  $('#sa-apply', el).onclick = () => $$('tr[data-e]', el).forEach(tr => { const t = $('#sa-t0', el).value;
    if (mode === 'in') { if ($('[data-p]', tr)?.checked) { $('[data-i]', tr).value = t; calc(tr); } }
    else if ($('[data-x]', tr)?.checked || $('[data-late]', tr)?.checked) { $('[data-o]', tr).value = t; calc(tr); } });
  const where = async (b) => { const gps = await getGPS(); if (!gps) { b.disabled = false; toast(L('لازم تفتح اللوكيشن (GPS) وتسمح للبرنامج — الحضور مش هيتسجل من غيره', 'Turn on location (GPS) and allow it — attendance is not saved without it'), true); return null; }
    let dist = null; if (P?.site_lat != null && P?.site_lng != null) dist = geoDist({ lat: Number(P.site_lat), lng: Number(P.site_lng) }, gps); else await S.sb.from('projects').update({ site_lat: gps.lat, site_lng: gps.lng }).eq('project_no', pno);
    return { gps, dist }; };
  if (mode === 'in') $('#sa-in', el).onclick = async () => {
    const b = $('#sa-in', el); const out = $$('tr[data-e]', el).map(tr => { const p = $('[data-p]', tr).checked, ti = $('[data-i]', tr).value || null, id = Number(tr.dataset.e), late = p && ti ? attCalc(sh, ti, sh.to) : null;
      return { project_no: pno, work_date: day, employee_id: id, name: ppl.find(t => t.employee_id === id)?.name || '', present: p, time_in: p ? ti : null, time_out: null, hours: 0, late_min: late?.late_min || 0, early_min: 0, ot_hours: 0, notes: $('[data-n]', tr)?.value.trim() || null }; });
    if (!out.some(r => r.present)) return toast(L('علّم على اللي حضروا', 'Tick who is present'), true);
    if (out.some(r => r.present && !r.time_in)) return toast(L('اكتب ساعة الحضور لكل حد حاضر', 'Enter the time in for everyone present'), true);
    b.disabled = true;
    try { const w = await where(b); if (!w) return;
      const recs = out.map(r => ({ ...r, recorded_by_name: myName(), recorded_by: S.user?.id || null, approved: false, gps_lat: w.gps.lat, gps_lng: w.gps.lng, gps_acc: w.gps.acc, dist_m: w.dist, submitted_at: null }));
      const { error } = await S.sb.from('site_attendance').upsert(recs, { onConflict: 'project_no,work_date,employee_id' }); if (error) throw error;
      const lt = out.filter(r => r.present && r.late_min);
      if (lt.length) await notify('hr', `⏰ ${pno} — ${day}: ${lt.map(r => `${r.name} ${L('تأخير', 'late')} ${r.late_min}د`).join('، ')}`, { project_no: pno, kind: 'site_late' });
      if (w.dist != null && w.dist > 1000) await notify(['dept:installation', 'installation', 'ceo'], `📍 ${pno} — ${day}: ${myName()} ${L('سجّل الحضور على بعد', 'recorded check-in')} ${fmt(w.dist / 1000, 1)} km ${L('من الموقع', 'away from the site')}`, { project_no: pno, kind: 'inst_att' });
      toast(L('الحضور اتسجل ✔ — سجّل الانصراف آخر اليوم', 'Check-in recorded ✔ — record check-out at the end of the day')); siteAttDay(pno, el, day);
    } catch (e) { fail(e); b.disabled = false; } };
  if (mode === 'out') { const pad = sigPad($('#sa-sig', el)); $('#sa-clr', el).onclick = () => pad.clear();
    $('#sa-out', el).onclick = async () => {
      const b = $('#sa-out', el);
      const out = $$('tr[data-e]', el).map(tr => { const r = rec(tr.dataset.e), was = !!(r && r.present && r.time_in), late = $('[data-late]', tr)?.checked, p = was || !!late, gone = was ? $('[data-x]', tr).checked : late;
        const ti = was ? String(r.time_in).slice(0, 5) : late ? ($('[data-i]', tr).value || null) : null, to = p && gone ? ($('[data-o]', tr).value || null) : null, c = ti && to ? attCalc(sh, ti, to) : null, id = Number(tr.dataset.e);
        return { project_no: pno, work_date: day, employee_id: id, name: ppl.find(t => t.employee_id === id)?.name || '', present: p, time_in: ti, time_out: to, hours: c?.hours || 0, late_min: c?.late_min || 0, early_min: c?.early_min || 0, ot_hours: c?.ot_hours || 0, notes: $('[data-n]', tr)?.value.trim() || null, _need: p && gone }; });
      if (out.some(r => r._need && (!r.time_in || !r.time_out))) return toast(L('اكتب ساعة الانصراف لكل حد حاضر', 'Enter the time out for everyone present'), true);
      if (out.some(r => r.present && !r.time_out)) { if (!(await confirmBox(L('فيه ناس حاضرين ومش متعلّم على انصرافهم — هيتسجلوا من غير ساعات. تكمل؟', 'Some present people have no check-out — they will be saved without hours. Continue?')))) return; }
      if (!(await spEnough(pno, day))) return;
      if (pad.empty()) return toast(L('امضي الأول في المربع', 'Sign in the box first'), true);
      b.disabled = true;
      try { const w = await where(b); if (!w) return;
        let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك علشان الحضور يتسجل', 'Identity confirmation is required'), true); }
        const at = new Date().toISOString(), sign = pad.data();
        const recs = out.map(({ _need, ...r }, i) => ({ ...r, recorded_by_name: myName(), recorded_by: S.user?.id || null, approved: false, gps_lat: w.gps.lat, gps_lng: w.gps.lng, gps_acc: w.gps.acc, dist_m: w.dist, verified: how, submitted_at: at, sign: i === 0 ? sign : null }));
        await spSend(pno, day);
        const { error } = await S.sb.from('site_attendance').upsert(recs, { onConflict: 'project_no,work_date,employee_id' }); if (error) throw error;
        await notify(['dept:installation', 'ceo'], `🕘 ${pno} ${pname(pno)} — ${day}: ${out.filter(r => r.present).length}/${out.length} ${L('حاضر — مستني اعتمادك', 'present — waiting for your approval')}`, { project_no: pno, kind: 'inst_att' });
        const ea = out.filter(r => r.present && r.early_min); if (ea.length) await notify('hr', `↩ ${pno} — ${day}: ${ea.map(r => `${r.name} ${L('خروج بدري', 'early')} ${r.early_min}د`).join('، ')}`, { project_no: pno, kind: 'site_late' });
        toast(L('الانصراف اتسجل واتبعت للاعتماد ✔', 'Check-out recorded and sent for approval ✔')); siteAttDay(pno, el, day);
      } catch (e) { fail(e); b.disabled = false; } }; }
};
// approval only after the check-out was sent
{ const base = attApproveModal; attApproveModal = function (x) {
    if (!x.rs.some(r => r.submitted_at) && x.rs.some(r => r.time_in)) return toast(L('الحضور اتسجل الصبح بس — الانصراف لسه ما اتسجلش. الاعتماد بعد الانصراف.', 'Only the check-in was recorded — approve after the check-out.'), true);
    return base(x); }; }
{ const base = pageSiteAttOk; pageSiteAttOk = async function () { await base();
    // mark days that only have a check-in
    const rows = await fetchAll(() => S.sb.from('site_attendance').select('project_no,work_date,submitted_at,time_in').is('submitted_at', null).not('time_in', 'is', null).gte('work_date', (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toYMD(); })())).catch(() => []);
    if (!rows.length) return; const k = new Set(rows.map(r => r.project_no + '|' + r.work_date));
    $('#ao-g')?.insertAdjacentHTML('beforebegin', `<div class="msg wait">🌅 ${L('أيام اتسجل فيها الحضور بس ولسه الانصراف ما اتسجلش', 'Days with check-in only (no check-out yet)')}: ${[...k].map(x => esc(x.replace('|', ' — '))).join('، ')}</div>`); }; }

// ======================================================================
//  N6. a PO delivered to site belongs to Installation ("Incoming to site"): opened from the Store it shows no "Receive at site"
// ======================================================================
{ const base = openPo; openPo = async function (id) { await base(id);
    if (PAGES[S.page]?.g !== 'store') return;
    const { data: p } = await S.sb.from('purchase_orders').select('deliver_to').eq('id', id).maybeSingle(); if (p?.deliver_to !== 'site') return;
    ['#pw-rec', '#pw-rec2', '#pw-rec3'].forEach(s => $(s)?.remove());
    $('#page .page-head')?.insertAdjacentHTML('beforeend', `<span class="pill ret">🏗 ${L('التسليم على الموقع — بيتسلم من التركيبات (وارد للموقع)', 'Delivered to site — received by Installation (Incoming to site)')}</span>`); }; }

// ======================================================================
//  N11. received but no supplier invoice yet: alert for procurement and the supplier accountant until an invoice covers the receipt
// ======================================================================
async function recvNoInvoice() {
  if (S._rni && Date.now() - S._rni.at < 60000) return S._rni.list;
  const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,supplier_name,category,total,ordered_qty,received_qty,received_at,status').gt('received_qty', 0).not('status', 'in', '(draft,cancelled)')).catch(() => []);
  const ids = pos.map(p => p.id), inv = [];
  for (let i = 0; i < ids.length; i += 200) inv.push(...await fetchAll(() => S.sb.from('po_invoices').select('po_id,amount,status').in('po_id', ids.slice(i, i + 200)).in('status', ['pending', 'reviewed', 'approved'])).catch(() => []));
  const list = pos.map(p => { const rv = nz(p.total) * Math.min(1, nz(p.received_qty) / Math.max(1e-9, nz(p.ordered_qty))), iv = inv.filter(x => x.po_id === p.id).reduce((a, x) => a + nz(x.amount), 0);
    return { ...p, rv, iv, gap: rv - iv }; }).filter(p => p.gap > Math.max(1, 0.01 * p.rv));
  S._rni = { at: Date.now(), list }; return list;
}
MOD_ALERT_HOOKS.push(async (g, out) => {
  const proc = g === 'proc' && isProcU(), acc = g === 'acc' && canInvReview(); if (!proc && !acc) return;
  const list = await recvNoInvoice(); if (!list.length) return;
  const top = list.slice(0, 4).map(p => `<span class="ltr">${esc(p.po_no)}</span> ${esc(p.project_no || '')} ${esc(p.supplier_name || '')}${p.iv ? ` (${L('ناقص', 'missing')} ${money(p.gap)})` : ''}`).join('، ');
  out.push({ cls: 'warn', txt: `🧾 <b>${list.length}</b> ${proc ? L('أمر شراء اتسلم ولسه فاتورة المورد ما اترفعتش — ارفعها', 'PO(s) received with no supplier invoice yet — upload it') : L('أمر شراء اتسلم (مخزن / موقع) وفاتورته لسه ما وصلتش', 'PO(s) received (store / site) whose invoice has not arrived yet')} — ${top}${list.length > 4 ? '…' : ''}`,
    btn: L('القايمة', 'List'), fn: () => rniModal(list) });
});
function rniModal(list) {
  const m = modal({ wide: true, title: `🧾 ${L('اتسلم ومن غير فاتورة', 'Received without an invoice')} (${list.length})`, body: `<div id="rni-g"></div>` });
  grid($('#rni-g', m.el), { rows: list, footer: true, onRow: p => { m.close(); openPo(p.id); }, cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span> ${esc(pname(p.project_no))}` },
    { key: 'supplier_name', label: L('المورد / المقاول', 'Supplier / subcontractor') }, { key: 'category', label: L('النوع', 'Type'), f: p => esc(prCatName(p.category || '', null)) }, { key: 'received_at', label: L('اتسلم', 'Received'), f: p => `<span class="num">${esc(String(p.received_at || '').slice(0, 10))}</span>` },
    { key: 'rv', label: L('قيمة المستلم', 'Received value'), num: true, sum: true }, { key: 'iv', label: L('الفواتير', 'Invoiced'), num: true, sum: true }, { key: 'gap', label: L('من غير فاتورة', 'Not invoiced'), num: true, sum: true }] });
}

// ======================================================================
//  N7. erection of sheeting (sandwich panel / deck …): part of an item's quantity can be done now and the rest later —
//      "Done" asks how many; a partial quantity is split into its own line (same item) and only that line gets the step
// ======================================================================
{ const base = instProject; instProject = async function (pno, el, tab) {
    await base(pno, el, tab);
    const sheetTab = !!$$('[data-it]', el).find(a => a.classList.contains('active') && a.dataset.it !== 'assembly'); if (!sheetTab) return;
    const yes = $('[data-sv="yes"]', el); if (!yes) return;
    yes.addEventListener('click', async ev => {
      if (yes.dataset.split === '1') { delete yes.dataset.split; return; }
      const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      const items = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', ids)); const k = $('#iw-st', el).value;
      const m = modal({ wide: true, title: `🔢 ${L('الكمية اللي خلصت', 'Quantity done')} — ${$('#iw-st option:checked', el)?.textContent || ''}`, body: `<p class="muted">${L('اكتب الكمية اللي اتنفذت دلوقتي لكل بند. الباقي يفضل مفتوح وتسجله بعدين.', 'Enter the quantity done now for each item. The rest stays open for later.')}</p>
        <table class="grid"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('المواصفة', 'Specification')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('خلص منها', 'Done now')}</th></tr></thead><tbody>
        ${items.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b></td><td class="ltr">${esc(i.description || i.profile || '')}</td><td class="num">${fmt(i.qty)} ${esc(i.unit || '')}</td><td><input type="number" min="0" step="1" max="${esc(i.qty)}" data-dq="${i.id}" value="${esc(i.qty)}" style="width:100px"></td></tr>`).join('')}</tbody></table>`,
        foot: `<button class="btn green" id="dq-ok">✔ ${L('كمّل', 'Continue')}</button>` });
      $('#dq-ok', m.el).onclick = async () => {
        const want = items.map(i => ({ i, n: Math.min(nz(i.qty), Math.max(0, nz($(`[data-dq="${i.id}"]`, m.el).value))) }));
        if (!want.some(w => w.n > 0)) return toast(L('اكتب كمية', 'Enter a quantity'), true);
        $('#dq-ok', m.el).disabled = true;
        try { const pick = [];
          for (const { i, n } of want) { if (!(n > 0)) continue; if (n >= nz(i.qty)) { pick.push(i.id); continue; }
            const { id, created_at, updated_at, ...cp } = i;
            const { data: nw, error } = await S.sb.from('fab_items').insert({ ...cp, qty: n }).select('id').single(); if (error) throw error;
            const { error: e2 } = await S.sb.from('fab_items').update({ qty: nz(i.qty) - n }).eq('id', i.id); if (e2) { await S.sb.from('fab_items').delete().eq('id', nw.id); throw e2; }
            await logEvent({ pcode: pno }, 'note', `${i.mark}: ${L('اتقسم', 'split')} ${fmt(n)} / ${fmt(i.qty)} ${i.unit || ''} — ${$('#iw-st option:checked', el)?.textContent || k}`).catch(() => {});
            pick.push(nw.id); }
          m.close(); const curTab = $$('[data-it]', el).find(a => a.classList.contains('active'))?.dataset.it;
          await instProject(pno, el, curTab);
          const st = $('#iw-st', el); if (st) st.value = k;
          $$('input[data-id]', el).forEach(c => { c.checked = pick.includes(Number(c.dataset.id)); });
          const y2 = $('[data-sv="yes"]', el); if (y2) { y2.dataset.split = '1'; y2.click(); }
        } catch (e) { fail(e); $('#dq-ok', m.el).disabled = false; } };
    }, true);
  }; }

// ======================================================================
//  N12. detailing → nesting: pick the project first; the DXF files / archive (and a part list sheet) already uploaded
//       on the project are taken automatically — the upload boxes are only needed when nothing is found
// ======================================================================
async function nzProjectFiles(pno) {
  const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('id,stage,phase,rev').eq('project_no', pno).eq('stage', 'detailing')).catch(() => []);
  let fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', pno)).catch(() => []);
  const isB = f => /_NEST_BUNDLE\.zip$/i.test(String(f.name || ''));
  const bundles = fs.filter(isB).sort((a, b) => a.id - b.id);
  fs = fs.filter(f => !isB(f) && !isTeklaData(f) && (/\.(dxf|zip|rar)$/i.test(f.name || '') || (/\.(xlsx|xls|csv)$/i.test(f.name || '') && /part/i.test(f.name || ''))));
  const det = new Set(jobs.map(j => j.id)), fromDet = fs.filter(f => det.has(f.job_id)); if (fromDet.length) fs = fromDet;
  // newest revision of each file name only
  const by = new Map(); fs.sort((a, b) => a.id - b.id).forEach(f => by.set(String(f.name).split('/').pop().toLowerCase(), f));
  const all = [...by.values()], dxf = all.filter(f => /\.dxf$/i.test(f.name)), arc = all.filter(f => /\.(zip|rar)$/i.test(f.name)), pl = all.filter(f => /\.(xlsx|xls|csv)$/i.test(f.name));
  // 2.26 (N24): one zip of all the files, made the first time and reused while no newer file is uploaded
  const newest = Math.max(0, ...all.map(f => f.id)), bundle = bundles.length && bundles[bundles.length - 1].id > newest ? bundles[bundles.length - 1] : null;
  return { dxf, arc, pl, bundle };
}
// several downloads at once, each with a time limit and one retry; failed files are reported, not fatal
async function nzFetchAll(rows, onProg, n = 8) {
  const out = new Array(rows.length), bad = []; let i = 0, done = 0;
  const one = async f => { for (let t = 0; t < 2; t++) { try { return await Promise.race([fileBlob(f), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 60000))]); } catch (e) { if (t) throw e; } } };
  await Promise.all(Array.from({ length: Math.min(n, rows.length) }, async () => { while (i < rows.length) { const k = i++;
      try { out[k] = await one(rows[k]); } catch (e) { bad.push(String(rows[k].name).split('/').pop()); } onProg?.(++done, rows.length); } }));
  return { blobs: out, bad };
}
{ const base = nestZipUI; nestZipUI = async function (el) {
    await base(el);
    const sel = $('#nz-p', el), zin = $('#nz-z', el), pin = $('#nz-pl', el), go = $('#nz-go', el); if (!sel || !zin || !go) return;
    zin.closest('.field').insertAdjacentHTML('beforeend', `<div id="nz-auto" class="muted" style="font-size:12px"></div>`);
    let auto = null;
    const look = async () => { const pno = sel.value; auto = null; const box = $('#nz-auto', el); if (!pno) { box.innerHTML = ''; return; }
      box.innerHTML = L('بدوّر على ملفات المشروع…', 'Looking for the project files…');
      try { auto = await nzProjectFiles(pno); } catch (e) { auto = null; }
      const n = auto ? auto.dxf.length + auto.arc.length : 0;
      box.innerHTML = n ? `✔ ${L('لقيت على المشروع', 'Found on the project')}: ${auto.dxf.length ? `<b>${auto.dxf.length}</b> DXF` : ''}${auto.arc.length ? ` ${auto.dxf.length ? '+ ' : ''}<b>${auto.arc.length}</b> ${L('ملف مضغوط', 'archive(s)')}` : ''}${auto.pl.length ? ` + ${L('بارت ليست', 'part list')}` : ''} — ${L('هيتاخدوا أوتوماتيك، ومش محتاج ترفع حاجة', 'they are used automatically, no upload needed')}`
        : `<span class="neg">${L('مفيش ملفات DXF مرفوعة على المشروع — ارفع الملف المضغوط', 'No DXF files on the project — upload the archive')}</span>`;
      const lb = zin.closest('.field').querySelector('label'); if (lb) lb.textContent = lb.textContent.replace(/\s*\*\s*$/, '') + (n ? ` (${L('اختياري', 'optional')})` : ' *'); };
    sel.addEventListener('change', look); look();
    go.addEventListener('click', async ev => {
      if (go.dataset.auto === '1') { delete go.dataset.auto; return; }
      if (zin.files[0] || !auto || !(auto.dxf.length + auto.arc.length)) return;
      ev.stopImmediatePropagation(); ev.preventDefault(); go.disabled = true; const R = $('#nz-r', el); R.innerHTML = `<div class="muted">${L('بنزّل ملفات المشروع…', 'Downloading the project files…')}</div>`;
      try { let file; const prog = (a, b) => { R.innerHTML = `<div class="muted">${L('بنزّل ملفات المشروع…', 'Downloading the project files…')} <b class="num">${a}</b> / <b class="num">${b}</b></div>`; };
        if (auto.bundle) { prog(0, 1); file = new File([await fileBlob(auto.bundle)], `${sel.value}_project_files.zip`); prog(1, 1); }
        else if (!auto.dxf.length && auto.arc.length === 1) { const b = await fileBlob(auto.arc[0]); file = new File([b], auto.arc[0].name.split('/').pop()); }
        else { await loadScript('pizzip.min.js'); const z = new PizZip();
          const { blobs, bad } = await nzFetchAll(auto.dxf.concat(auto.arc, auto.pl.slice(-1)), prog);
          for (const [k, f] of auto.dxf.entries()) if (blobs[k]) z.file(f.name.split('/').pop(), new Uint8Array(await blobs[k].arrayBuffer()));
          for (const [k, f] of auto.arc.entries()) { const b = blobs[auto.dxf.length + k]; if (!b) continue; try { for (const e of await unpackBytes(f.name, new Uint8Array(await b.arrayBuffer()))) if (/\.(dxf|xlsx|xls|csv)$/i.test(e.name)) z.file(stemOf(e.name) + e.name.slice(e.name.lastIndexOf('.')), e.bytes); } catch (x) { console.warn(x); } }
          const plb = auto.pl.length ? blobs[auto.dxf.length + auto.arc.length] : null; if (plb) z.file(auto.pl[auto.pl.length - 1].name.split('/').pop(), new Uint8Array(await plb.arrayBuffer()));
          file = new File([z.generate({ type: 'uint8array' })], `${sel.value}_project_files.zip`);
          if (bad.length) toast(`${bad.length} ${L('ملف ما نزلش', 'files could not be downloaded')}: ${bad.slice(0, 8).join('، ')}${bad.length > 8 ? ' …' : ''}`, true);
          // save the bundle on the project, so the next nesting downloads one file (only when every file came down)
          else attachFiles(sel.value, 'detailing', [new File([file], `${sel.value}_NEST_BUNDLE.zip`, { type: 'application/zip' })]).catch(e => console.warn(e)); }
        const dt = new DataTransfer(); dt.items.add(file); zin.files = dt.files;
        if (pin && !pin.files[0] && auto.pl.length && !auto.bundle) { const f = auto.pl[auto.pl.length - 1], b = await fileBlob(f); const d2 = new DataTransfer(); d2.items.add(new File([b], f.name.split('/').pop())); pin.files = d2.files; }
        go.disabled = false; go.dataset.auto = '1'; go.click();
      } catch (e) { go.disabled = false; R.innerHTML = ''; fail(e); } }, true);
  }; }

// ======================================================================
//  N10. quotation — building description: a 3D view of the building (from RAFCO-Frame, or any view the estimator has)
//       with the building data laid out under it, in place of the plain table; anything the picture does not show is in the schedule
// ======================================================================
const QT3D_GROUPS = [
  ['Building parameters', ['frame_type', 'width', 'length', 'eave_height', 'bay_spacing', 'width_module', 'roof_slope', 'frames_types', 'min_thk', 'remarks_params', 'remarks2']],
  ['Loads', ['dead_load', 'collateral', 'live_load', 'seismic', 'wind', 'other_loads', 'loads_remarks']],
  ['Walls', ['few_len', 'few_h', 'few_desc', 'bew_len', 'bew_h', 'bew_desc', 'rsw_len', 'rsw_h', 'rsw_desc', 'lsw_len', 'lsw_h', 'lsw_desc']],
  ['Panels & insulation', ['roof_panel', 'roof_thk', 'roof_ral', 'roof_ins', 'roof_ins_thk', 'wall_panel', 'wall_thk', 'wall_ral', 'wall_ins', 'wall_ins_thk', 'panel_remarks']]];
const QT3D_UNIT = { dead_load: ' kN/m²', collateral: ' kN/m²', live_load: ' kN/m²', wind: ' m/sec' };
function qt3dEditorHtml(b, ed) {
  return `<div class="qt3d"><b>🧊 ${L('عرض 3D للمبنى — بيتحط في العرض مكان جدول الوصف', '3D view of the building — replaces the description table in the quotation')}</b>
    ${b.page3 ? `<div class="muted" style="margin:4px 0">📄 ${L('صفحة 3 من RAFCO-Frame (منظور + قطاع عرضي + قطاع طولي) — هتتحط في العرض', 'Page 3 from RAFCO-Frame (3D + cross + longitudinal sections) — goes into the quotation')} <img src="${esc(b.page3)}" alt="" style="height:70px;vertical-align:middle;border:1px solid #ddd"></div>` : ''}
    ${b.img3d ? `<div class="qt3d-img"><img src="${esc(b.img3d)}" alt=""></div>` : `<div class="muted">${L('ارفع أو الصق صورة الـ 3D من RAFCO-Frame (شاشة المعاينة فيها الأبعاد والارتفاعات). من غير صورة، العرض بيطلع بالجدول زي ما هو.', 'Upload or paste the 3D view from RAFCO-Frame (the preview shows the dimensions and heights). Without a picture the quotation keeps the table.')}</div>`}
    ${ed ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><label class="btn ghost sm">📷 ${L('ارفع صورة', 'Upload picture')}<input type="file" id="q3-f" accept="image/*" hidden></label>
      <button class="btn sm" id="q3-auto">🧊 ${L('خد الصورة من RAFCO-Frame', 'Take it from RAFCO-Frame')}</button><button class="btn ghost sm" id="q3-p">📋 ${L('الصق من الكليب بورد', 'Paste from clipboard')}</button>${typeof rfPreviewOpen === 'function' ? `<button class="btn ghost sm" id="q3-rf">🧊 ${L('افتح المعاينة 3D', 'Open the 3D preview')}</button>` : ''}
      ${b.img3d ? `<button class="btn red sm" id="q3-x">✕ ${L('شيل الصورة (يرجع الجدول)', 'Remove (back to the table)')}</button>` : ''}</div>` : ''}</div>`;
}
async function qt3dShrink(blob) {
  const src = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const k = Math.min(1, 1800 / img.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}
// N14: picture of the building from the engine — the job's view3d.png, or POST /render3d with the saved design inputs
const QT3D_TRIED = new WeakSet();
async function qt3dFromEngine(b, ests) {
  if (typeof RF_URL !== 'function') return null;
  const e = (ests || []).find(x => x.building === b.name) || (ests || []).find(x => x.inputs?._rframe); const R = e?.inputs?._rframe; if (!R?.fields) return null;
  const ask = async (url, opt) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 20000); try { const r = await fetch(url, { ...opt, signal: c.signal }); if (!r.ok || !/image\//.test(r.headers.get('content-type') || '')) return null; return await r.blob(); } catch (x) { return null; } finally { clearTimeout(t); } };
  let blob = R.job ? await ask(`${RF_URL()}/jobs/${encodeURIComponent(R.job)}/files/view3d.png`) : null;
  if (!blob) blob = await ask(`${RF_URL()}/render3d`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields: R.fields, options: { ...(R.buildings?.length ? { buildings: R.buildings } : {}) }, view: 'iso', width: 1800, height: 1100 }) });
  return blob ? qt3dShrink(blob) : null;
}
// 2.26 (engine 0.9.6): the ready A4 page-3 picture (3D view + cross + longitudinal sections) — the job's quote_page3.png or /render3d view "page3"
async function qt3dPage3FromEngine(b, ests) {
  if (typeof RF_URL !== 'function') return null;
  const e = (ests || []).find(x => x.building === b.name) || (ests || []).find(x => x.inputs?._rframe); const R = e?.inputs?._rframe; if (!R?.fields) return null;
  const ask = async (url, opt) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 30000); try { const r = await fetch(url, { ...opt, signal: c.signal }); if (!r.ok || !/image\//.test(r.headers.get('content-type') || '')) return null; return await r.blob(); } catch (x) { return null; } finally { clearTimeout(t); } };
  let blob = R.job ? await ask(`${RF_URL()}/jobs/${encodeURIComponent(R.job)}/files/quote_page3.png`) : null;
  if (!blob) blob = await ask(`${RF_URL()}/render3d`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields: R.fields, options: { ...(R.buildings?.length ? { buildings: R.buildings } : {}) }, view: 'page3' }) });
  if (!blob) return null;
  return await new Promise((res, rej) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'), k = Math.min(1, 1654 / i.naturalWidth); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.88)); }; i.onerror = rej;
    const fr = new FileReader(); fr.onload = () => { i.src = fr.result; }; fr.onerror = rej; fr.readAsDataURL(blob); }).catch(() => null);
}
function qt3dWire(B, b, ed, redraw, ests) {
  if (!ed || !b) return;
  const auto = $('#q3-auto', B); if (auto) auto.onclick = async () => { auto.disabled = true; const im = await qt3dFromEngine(b, ests); auto.disabled = false;
    if (!im) return toast(L('مش قادر آخد الصورة من RAFCO-Frame — اتأكد إن المحرك شغال ومحدّث، أو ارفع الصورة بإيدك', 'Could not get the picture from RAFCO-Frame — check the engine is running and up to date, or upload it'), true);
    b.img3d = im; qt3dPage3FromEngine(b, ests).then(p3 => { if (p3) { b.page3 = p3; redraw(); } }); redraw(); toast(L('اتحطت صورة الـ 3D من RAFCO-Frame — احفظ المسودة', '3D picture taken from RAFCO-Frame — save the draft')); };
  if (!b.img3d && !QT3D_TRIED.has(b) && ests?.some(x => x.inputs?._rframe?.fields)) { QT3D_TRIED.add(b); qt3dPage3FromEngine(b, ests).then(p3 => { if (p3 && !b.page3) { b.page3 = p3; redraw(); } }); qt3dFromEngine(b, ests).then(im => { if (im && !b.img3d) { b.img3d = im; redraw(); toast(L('اتحطت صورة الـ 3D من RAFCO-Frame', '3D picture taken from RAFCO-Frame')); } }); }
  const set = async blob => { try { b.img3d = await qt3dShrink(blob); redraw(); toast(L('اتحطت الصورة — احفظ المسودة', 'Picture set — save the draft')); } catch (e) { fail(e); } };
  const f = $('#q3-f', B); if (f) f.onchange = () => { if (f.files[0]) set(f.files[0]); };
  const p = $('#q3-p', B); if (p) p.onclick = async () => { try { const items = await navigator.clipboard.read(); for (const it of items) { const t = it.types.find(x => x.startsWith('image/')); if (t) return set(await it.getType(t)); } toast(L('مفيش صورة في الكليب بورد', 'No picture on the clipboard'), true); } catch (e) { toast(L('مش قادر أقرا الكليب بورد — استخدم "ارفع صورة"', 'Cannot read the clipboard — use "Upload picture"'), true); } };
  const x = $('#q3-x', B); if (x) x.onclick = () => { delete b.img3d; delete b.page3; redraw(); };
  const r = $('#q3-rf', B); if (r) r.onclick = () => rfPreviewOpen([{ span: String(b.width || '').replace(/[^\d.]/g, '') / 1000 || '', length: String(b.length || '').replace(/[^\d.]/g, '') / 1000 || '', eave: String(b.eave_height || '').replace(/[^\d.]/g, '') / 1000 || '', slope: b.roof_slope || '' }]);
}
// the picture + the schedule → one PNG (A4 content width)
async function qt3dCard(b, part) {   // part: 'pic' (title + full-width picture) | 'sched' (the schedule) | undefined (both)
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = b.img3d; });
  const W = 1600, pad = 24, c = document.createElement('canvas'), g = c.getContext('2d');
  const ih = part === 'sched' ? 0 : part === 'pic' ? Math.min(Math.round((W - 2 * pad) * 1.3), Math.round(img.naturalHeight * (W - 2 * pad) / img.naturalWidth)) : Math.min(820, Math.round(img.naturalHeight * (W - 2 * pad) / img.naturalWidth)), iw = ih ? Math.round(img.naturalWidth * ih / img.naturalHeight) : 0;
  const QL = Object.fromEntries(QB_FIELDS.filter(x => x[0] !== '§').map(x => [x[0], x[1]]));
  const v = k => String(b[k] ?? '').trim(), unit = k => v(k) + (QT3D_UNIT[k] && /^[\d.,\s]+$/.test(v(k)) ? QT3D_UNIT[k] : '');
  const wall = w => [v(w + '_len') && 'L ' + v(w + '_len'), v(w + '_h') && 'H ' + v(w + '_h'), v(w + '_desc')].filter(Boolean).join(' — ');
  const pan = w => [v(w + '_panel'), v(w + '_thk') && v(w + '_thk') + ' mm', v(w + '_ral') && 'RAL ' + v(w + '_ral'), v(w + '_ins') && (v(w + '_ins_thk') ? v(w + '_ins_thk') + ' mm ' : '') + v(w + '_ins')].filter(Boolean).join(', ');
  const groups = [[QT3D_GROUPS[0][0], QT3D_GROUPS[0][1]], [QT3D_GROUPS[1][0], QT3D_GROUPS[1][1]]].map(([t, ks]) => [t, ks.filter(k => v(k)).map(k => [QL[k] || k, unit(k)])])
    .concat([['Walls', [['Front end wall (FEW)', wall('few')], ['Back end wall (BEW)', wall('bew')], ['Right side wall (RSW)', wall('rsw')], ['Left side wall (LSW)', wall('lsw')]].filter(x => x[1])],
      ['Panels & insulation', [['Roof', pan('roof')], ['Walls', pan('wall')], ['Remarks', v('panel_remarks')]].filter(x => x[1])]]).filter(x => x[1].length);
  const colW = (W - 2 * pad - 3 * 16) / 2, lh = 34;
  g.font = '24px Arial';
  const wrap = (txt, w) => { const out = []; for (const para of String(txt).split('\n')) { let line = ''; for (const word of para.split(' ')) { const t = line ? line + ' ' + word : word; if (g.measureText(t).width > w && line) { out.push(line); line = word; } else line = t; } out.push(line); } return out; };
  const blocks = groups.map(([t, rows]) => { const r2 = rows.map(([k, v]) => [k, wrap(v, colW * 0.55 - 12)]); return { t, rows: r2, h: 44 + r2.reduce((a, r) => a + r[1].length * lh + 6, 0) }; });
  const cols = [[], []], hc = [0, 0]; blocks.forEach(bk => { const i = hc[0] <= hc[1] ? 0 : 1; cols[i].push(bk); hc[i] += bk.h + 16; });
  const top = part === 'sched' ? pad : pad + 56 + ih + 20, H = part === 'pic' ? pad + 56 + ih + pad : top + Math.max(hc[0], hc[1]) + pad;
  c.width = W; c.height = H; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  if (part !== 'sched') { g.fillStyle = '#c8102e'; g.fillRect(pad, pad, W - 2 * pad, 50); g.fillStyle = '#fff'; g.font = 'bold 28px Arial'; g.textBaseline = 'middle'; g.fillText(`Building Description — ${b.name || ''}`, pad + 16, pad + 25);
  g.drawImage(img, Math.round((W - iw) / 2), pad + 56, iw, ih); g.strokeStyle = '#d0d5dd'; g.lineWidth = 2; g.strokeRect(pad, pad + 56, W - 2 * pad, ih); }
  if (part !== 'pic') cols.forEach((col, ci) => { let y = top; const x0 = pad + ci * (colW + 16);
    col.forEach(bk => { g.fillStyle = '#1f3864'; g.fillRect(x0, y, colW, 38); g.fillStyle = '#fff'; g.font = 'bold 24px Arial'; g.fillText(bk.t, x0 + 12, y + 19); y += 44;
      bk.rows.forEach(([k, lines], ri) => { const h = lines.length * lh + 6; g.fillStyle = ri % 2 ? '#f5f7fa' : '#fff'; g.fillRect(x0, y - 3, colW, h); g.fillStyle = '#555'; g.font = '22px Arial'; g.fillText(k, x0 + 12, y + lh / 2);
        g.fillStyle = '#111'; g.font = 'bold 24px Arial'; lines.forEach((ln, li) => g.fillText(ln, x0 + colW * 0.45, y + lh / 2 + li * lh)); y += h; });
      g.strokeStyle = '#d0d5dd'; g.lineWidth = 1; y += 16; }); });
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H };
}
// docx: each building's description table → its picture card
async function qt3dInject(z, D) {
  const want = (D.buildings || []).filter(b => b.img3d); if (!want.length && !(D.buildings || []).some(b => b.page3)) return;
  let x = z.file('word/document.xml').asText();
  const body = x.indexOf('<w:body>') + 8, close = (tag, st) => { const r = new RegExp(`<w:${tag}[ >]|</w:${tag}>`, 'g'); r.lastIndex = st; let d = 0, m; while ((m = r.exec(x))) { if (m[0][1] === '/') { if (--d === 0) return m.index + m[0].length; } else d++; } return -1; };
  const blocks = []; { const re = /<w:(p|tbl|sectPr)[ >]/g; re.lastIndex = body; let m; while ((m = re.exec(x)) && m[1] !== 'sectPr') { const e = close(m[1], m.index); if (e < 0) break; blocks.push({ t: m[1], s: m.index, e }); re.lastIndex = e; } }
  const txt = bk => x.slice(bk.s, bk.e).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  const sect = x.slice(x.lastIndexOf('<w:sectPr')), pw = +(sect.match(/<w:pgSz w:w="(\d+)"/) || [0, 11906])[1], ml = +(sect.match(/w:left="(\d+)"/) || [0, 1000])[1], mr = +(sect.match(/w:right="(\d+)"/) || [0, 1000])[1];
  const cw = Math.round((pw - ml - mr) / 20 * 12700) - 12700 * 4;
  const pgH = +(sect.match(/<w:pgSz[^>]*w:h="(\d+)"/) || [0, 16838])[1], mt = +(sect.match(/<w:pgMar[^>]*w:top="(\d+)"/) || [0, 1440])[1], mb = +(sect.match(/<w:pgMar[^>]*w:bottom="(\d+)"/) || [0, 1440])[1];
  const bodyPt = Math.max(300, (pgH - mt - mb) / 20 - 24);   // a little room for the paragraph's own line
  let rels = z.file('word/_rels/document.xml.rels').asText(); const edits = []; let n = 0;
  for (const b of want) {
    const bk = blocks.find(k => k.t === 'tbl' && /Building Parameters/.test(txt(k)) && txt(k).includes(String(b.name || ''))); if (!bk) continue;
    // 2.26 (engine 0.9.6): the picture always at the full text width, the schedule as its own full-width picture under it
    let parts; try { parts = [await qt3dCard(b, 'pic'), await qt3dCard(b, 'sched')]; } catch (e) { console.warn(e); continue; }
    let pic = '';
    for (const card of parts) { if (card.h < 40) continue;

    n++; const rid = 'rIdRF3D' + n, file = `media/rf3d_${n}.png`; z.file('word/' + file, card.bytes);
    rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${file}"/></Relationships>`);
    const maxH = Math.round(bodyPt * 12700); let cx = cw, cy = Math.round(cw * card.h / card.w); if (cy > maxH) { cx = Math.round(maxH * card.w / card.h); cy = maxH; } const id = 9100 + n;
    pic += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Building ${esc(b.name || '')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="rf3d_${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    edits.push([bk.s, bk.e, pic]); }
  // 2.26 (engine 0.9.6): page 3 = the engine's A4 picture (one page per building that has it), before "Project Location"
  const p3s = (D.buildings || []).filter(b => b.page3), loc = blocks.find(k => k.t === 'p' && /Project Location/.test(txt(k)));
  // 2.29 (N40): no blank pages — the picture goes BEFORE the "To: / Attn:" lines that open the template's page 3
  // (they used to stay alone on one page, the picture went to the next, and the extra page-break paragraph made one more
  // empty page), each picture starts its own page, and it is never taller than the text area of the page.
  let at = loc ? blocks.indexOf(loc) : -1; while (at > 0 && blocks[at - 1].t === 'p' && /^\s*(To|Attn)\s*:/i.test(txt(blocks[at - 1]))) at--;
  const toBk = at >= 0 ? blocks[at] : null;
  // 2.30 (N41): the picture sits under the "Project: … OF …" title on the To / Attn / Project Location page and fills
  // the rest of that page; "Section 1. Material specifications" starts on the next page. More buildings: one page each.
  const sec1 = blocks.find(k => /Section\s*1\s*\./.test(txt(k)) && (!toBk || k.s > toBk.s));
  if (p3s.length && toBk) { let html = '', first = true;
    for (const b of p3s) { n++; const rid = 'rIdRF3D' + n, file = `media/rf3d_${n}.jpeg`, raw = atob(b.page3.split(',')[1]), u8 = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      z.file('word/' + file, u8); rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${file}"/></Relationships>`);
      const im = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = b.page3; }); const ar = im ? im.naturalHeight / im.naturalWidth : 2339 / 1654;
      const room = sec1 && first ? bodyPt - 175 : bodyPt;   // ≈ the To / Attn / Location / Project title lines above it
      const maxH = Math.round(room * 12700); let cx = cw + 12700 * 4, cy = Math.round(cx * ar); if (cy > maxH) { cy = maxH; cx = Math.round(cy / ar); }
      html += `<w:p><w:pPr>${sec1 && first ? '' : '<w:pageBreakBefore/>'}<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${9100 + n}" name="Page 3 ${esc(b.name || '')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${9100 + n}" name="p3_${n}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>${sec1 ? '<w:r><w:br w:type="page"/></w:r>' : ''}</w:p>`; first = false; }
    // the "To:" line (and the Project Location page after it) starts a new page after the last picture
    let tp = x.slice(toBk.s, toBk.e); if (!/<w:pageBreakBefore\/>/.test(tp)) tp = /<w:pPr>/.test(tp) ? tp.replace(/<w:pPr>(<w:pStyle [^>]*\/>)?/, (m, st) => `<w:pPr>${st || ''}<w:pageBreakBefore/>`) : tp.replace(/^(<w:p\b[^>]*>)/, '$1<w:pPr><w:pageBreakBefore/></w:pPr>');
    if (sec1) { edits.push([toBk.s, toBk.e, tp]); edits.push([sec1.s, sec1.s, html]); } else edits.push([toBk.s, toBk.e, html + tp]); }
  edits.sort((a, b) => b[0] - a[0]).forEach(([s, e, r]) => { x = x.slice(0, s) + r + x.slice(e); });
  x = qtGlueSection11(x);
  z.file('word/document.xml', x); z.file('word/_rels/document.xml.rels', rels);
  const ct = z.file('[Content_Types].xml').asText(); if (!/Extension="png"/i.test(ct)) z.file('[Content_Types].xml', ct.replace('<Types ', '<Types ').replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>'));
  { const c2 = z.file('[Content_Types].xml').asText(); if (!/Extension="jpe?g"/i.test(c2)) z.file('[Content_Types].xml', c2.replace(/(<Types[^>]*>)/, '$1<Default Extension="jpeg" ContentType="image/jpeg"/>')); }
}

// who may unlock an approved estimation: the CEO and the estimation / engineering heads
function canUnapprove() { return isCEO() || isHead('estimation') || isHead('engineering'); }

// 2.30 (N42): "Section 11. … Prices" starts a page with the price table right under it — the empty paragraphs before
// the heading are dropped, the heading gets "page break before" + "keep with next", and so does the empty line under it.
function qtGlueSection11(x) {
  const i = x.search(/Section\s*11\s*\./); if (i < 0) return x;
  const ps = x.lastIndexOf('<w:p>', i), ps2 = x.lastIndexOf('<w:p ', i), hs = Math.max(ps, ps2); if (hs < 0) return x;
  const he = x.indexOf('</w:p>', i) + 6;
  let head = x.slice(hs, he);
  const addP = (p, tag) => p.includes(tag) ? p : /<w:pPr>/.test(p) ? p.replace(/<w:pPr>(<w:pStyle [^>]*\/>)?/, (m, st) => `<w:pPr>${st || ''}${tag}`) : p.replace(/^(<w:p\b[^>]*>)/, `$1<w:pPr>${tag}</w:pPr>`);
  head = head.replace(/<w:keepNext\/>|<w:pageBreakBefore\/>/g, '');
  head = /<w:pPr>/.test(head) ? head.replace(/<w:pPr>(<w:pStyle [^>]*\/>)?/, (m, st) => `<w:pPr>${st || ''}<w:keepNext/><w:pageBreakBefore/>`) : head.replace(/^(<w:p\b[^>]*>)/, '$1<w:pPr><w:keepNext/><w:pageBreakBefore/></w:pPr>');
  // the empty paragraph(s) between the heading and the table keep with the table too
  let rest = x.slice(he); const tb = rest.indexOf('<w:tbl>');
  if (tb > 0) { let mid = rest.slice(0, tb); mid = mid.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>).)*?<\/w:p>/gs, p => /<w:t[ >]/.test(p) ? p : addP(p, '<w:keepNext/>')); rest = mid + rest.slice(tb); }
  // drop the empty paragraphs right before the heading (they pushed it down to the bottom of the previous page)
  let before = x.slice(0, hs);
  for (;;) { const m = before.match(/<w:p\b[^>]*>(?:(?!<w:p[ >])(?!<\/w:p>).)*<\/w:p>$/s); if (!m) break; const p = m[0]; if (/<w:t[ >]|<w:drawing|<mc:AlternateContent|<w:br |<w:sectPr|<w:tbl/.test(p)) break; before = before.slice(0, before.length - p.length); }
  return before + head + rest;
}
