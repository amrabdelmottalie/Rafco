/* RAFCO ERP — every hour of work lands on a project or on overhead.
   My day (a person sees what is recorded about them and confirms the rest), the day sheet of the workshop and the site
   (the foreman, for people without an account), and the hours of the whole company on the "Work hours" page.
   Server side: 35_work_hours.sql. Without it none of these screens show and the rest works as before. Nothing here writes to the accounts. */
'use strict';
const WH = { on: false, crew: [] };
const WH_KIND = { precontract: ['شغل قبل العقد', 'Before the contract'], dept: ['شغل القسم', 'Department work'], meeting: ['اجتماعات', 'Meetings'], training: ['تدريب', 'Training'], other: ['شغل تاني', 'Other work'], absent: ['غايب', 'Absent'] };
const whKind = k => L(...(WH_KIND[k] || WH_KIND.dept));
const WH_SRC = { timer: ['عداد التصميم والديتيلنج', 'Design and detailing timer'], auto: ['عداد الشغل', 'Work timer'], pieces: ['مراحل القطع', 'Stages of the pieces'], site: ['حضور الموقع', 'Site attendance'], crew: ['ورقة اليوم', 'Day sheet'], hand: ['متسجلة بالإيد', 'Entered by hand'], day: ['إنت أكدتها', 'Confirmed by you'] };
const whH = v => fmt(nz(v), Math.round(nz(v) * 100) % 100 ? 2 : 0);
const whRpc = async (n, a) => { const { data, error } = await S.sb.rpc(n, a || {}); if (error) throw error; return data; };

// ---------- for other screens: the time of work that is not a design job. Never stops the work itself. ----------
async function whStart(o) { if (!WH.on) return; try { await whRpc('wh_start', { p: o }); } catch (e) { console.warn('wh_start', e); } }
async function whStop(ref) { if (!WH.on) return; try { await whRpc('wh_stop', { p_ref: ref }); } catch (e) { console.warn('wh_stop', e); } }

const whMine = () => WH.on && !S._permAs && !['viewer', 'pending'].includes(S.profile?.role);
{ const base = permLoad; permLoad = async function () { await base.apply(this, arguments);
    try { await whRpc('wh_me'); WH.on = true; const c = []; for (const p of ['factory', 'site']) if (await whRpc('wh_crew_can', { p_place: p }) === true) c.push(p); WH.crew = c; } catch (e) { WH.on = false; WH.crew = []; }
    if (S.perm?.pages && whMine()) { S.perm.pages.my_day = 'vaed'; if (WH.crew.length) S.perm.pages.wh_crew = 'vaed'; } }; }
{ const base = permPages; permPages = function () { return base().filter(p => !['my_day', 'wh_crew'].includes(p.k)); }; }   // everyone has their own day, it isn't given out
PAGES.my_day = { t: L('يومي', 'My day'), ico: '🕘', r: () => pageMyDay(), g: 'home', sub: true };
PAGES.wh_crew = { t: L('ورقة اليوم', 'Day sheet'), ico: '👷', r: () => pageCrew(), g: 'home', sub: true };
{ const base = buildNav; buildNav = function () { base(); if (!whMine()) return; const at = $('#nav-links a[data-p="inbox"]') || $('#nav-links a[data-p="home"]'); if (!at) return;
    for (const k of WH.crew.length ? ['wh_crew', 'my_day'] : ['my_day']) { if ($(`#nav-links [data-p="${k}"]`)) continue;
      at.insertAdjacentHTML('afterend', `<a data-p="${k}" class="${S.page === k ? 'active' : ''}"><span class="ico">${PAGES[k].ico}</span><span class="t">${PAGES[k].t}</span></a>`); $(`#nav-links [data-p="${k}"]`).onclick = () => go(k); } }; }

// where an hour can go: a project, an order before its contract, or work with neither
const whPick = (sel, orders, kinds) => `<option value="">—</option><optgroup label="${L('مشاريع', 'Projects')}">${(S.projects || []).map(p => `<option value="p:${esc(p.project_no)}" ${sel === 'p:' + p.project_no ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</optgroup>
  ${orders.length ? `<optgroup label="${L('أوردرات قبل العقد (أوفر هيد)', 'Orders before a contract (overhead)')}">${orders.map(o => `<option value="o:${o.id}" ${sel === 'o:' + o.id ? 'selected' : ''}>${esc(o.pcode)} — ${esc(o.project_name || whKind('precontract'))}</option>`).join('')}</optgroup>` : ''}
  <optgroup label="${L('من غير مشروع (أوفر هيد)', 'No project (overhead)')}">${kinds.map(k => `<option value="k:${k}" ${sel === 'k:' + k ? 'selected' : ''}>${esc(whKind(k))}</option>`).join('')}</optgroup>`;
const whVal = r => r.project_no ? 'p:' + r.project_no : r.order_id ? 'o:' + r.order_id : r.kind ? 'k:' + r.kind : '';
const whSet = (r, v) => { r.project_no = v.startsWith('p:') ? v.slice(2) : null; r.order_id = v.startsWith('o:') ? Number(v.slice(2)) : null; r.kind = v.startsWith('k:') ? v.slice(2) : r.order_id ? 'precontract' : null; };
const whWhere = r => r.project_no ? `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` : r.order_id ? `<b class="ltr">${esc(r.pcode || '')}</b> ${esc(whKind('precontract'))}` : esc(whKind(r.kind));
const whDay = d => new Date(d + 'T12:00:00').toLocaleDateString(S.lang === 'en' || document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
const whShift = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toYMD(); };

// ---------- my day ----------
async function pageMyDay() {
  if (!whMine()) return go('home');
  const now = today(), day = S._whDay || now, gen = S._goGen;
  const [days, lines, sug, orders, tm, jobs] = await Promise.all([whRpc('wh_my_days', { p_from: whShift(now, -6), p_to: now }), whRpc('wh_my_lines', { p_day: day }), whRpc('wh_suggest', { p_day: day }),
    fetchAll(() => S.sb.from('rfqs').select('id,pcode,project_name,status').in('status', ['new', 'estimating', 'quoted', 'revised', 'hold'])).catch(() => []),
    S.sb.from('work_timers').select('*').then(r => r.data?.[0] || null, () => null), day === now ? fetchAll(() => S.sb.from('eng_jobs').select('id,project_no,seg_start').eq('assignee', S.user.id).eq('work_state', 'running')).catch(() => []) : []]);
  if (gen !== S._goGen || S.page !== 'my_day') return;
  const D = days.find(x => x.day === day) || { base: 0 }, base = nz(D.base), mine = lines.filter(l => l.src === 'day'), fixed = lines.filter(l => l.src !== 'day');
  const from = s => { const a = new Date(s), b = new Date(now + 'T00:00:00+03:00'); return workSecs(a > b ? a : b, new Date()) / 3600; };   // what a running timer has counted today
  jobs.forEach(j => fixed.push({ project_no: j.project_no, hours: from(j.seg_start), src: 'timer', live: true })); if (tm && day === now) fixed.push({ project_no: tm.project_no, order_id: tm.order_id, kind: tm.kind, pcode: orders.find(o => o.id === tm.order_id)?.pcode, hours: from(tm.started_at), src: 'auto', live: true, ref: tm.ref });
  mine.concat(sug).filter(r => r.order_id && !orders.some(o => o.id === r.order_id)).forEach(r => orders.push({ id: r.order_id, pcode: r.pcode, project_name: '' }));
  const fx = fixed.reduce((a, r) => a + nz(r.hours), 0); let room = Math.max(0, base - fx);
  const done = !!D.ok, rows = done ? mine.filter(r => r.kind !== 'dept' || r.note).map(r => ({ ...r }))
    : sug.filter(s => !fixed.some(f => f.project_no ? f.project_no === s.project_no : f.order_id && f.order_id === s.order_id)).map(s => { const h = Math.min(nz(s.h), room); room -= h; return { ...s, kind: s.order_id ? 'precontract' : null, hours: h, sug: true }; }).filter(r => r.hours > 0);
  $('#page').innerHTML = `<div class="page-head"><h1>🕘 ${PAGES.my_day.t}</h1></div>
    <p class="muted">${L('ساعات شغلك المتسجلة كلها قدامك هنا. راجع اليوم، عدّل لو محتاج، ودوس تأكيد.', 'All your recorded work hours are here. Check the day, change it if needed, and confirm.')}</p>
    <div class="chips" id="wh-days">${days.map(d => `<span class="chip ${d.day === day ? 'on' : ''}" data-d="${d.day}">${d.ok ? '✔' : nz(d.base) ? '○' : '—'} ${esc(whDay(d.day).replace(/،? ?\d{4}/, ''))}</span>`).join('')}</div>
    <div class="card" style="margin-top:12px"><h3 class="sec" style="margin-top:0">${esc(whDay(day))} ${done ? `<span class="pill in">✔ ${L('متأكد', 'Confirmed')}</span>` : ''}</h3>
      ${fixed.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('اتسجل لوحده', 'Recorded by the program')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('من فين', 'From')}</th></tr></thead><tbody>${fixed.map(r => `<tr><td>${whWhere(r)}</td><td class="num">${whH(r.hours)}</td><td>${esc(L(...(WH_SRC[r.src] || WH_SRC.hand)))}${r.live ? ` <span class="pill in">⏱ ${L('شغال دلوقتي', 'Running now')}</span>${r.ref ? ` <button class="btn ghost sm" data-stop="${esc(r.ref)}">⏹ ${L('وقّف', 'Stop')}</button>` : ''}` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div id="wh-r"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn ghost" id="wh-add" data-perm-ok="1">+ ${L('شغل تاني', 'Other work')}</button><button class="btn green" id="wh-ok">✔ ${done ? L('حفظ التعديل', 'Save the change') : L('تمام، أكّد اليوم', 'Confirm the day')}</button></div></div>`;
  $$('[data-d]').forEach(c => c.onclick = () => { S._whDay = c.dataset.d; pageMyDay().catch(fail); });
  $$('[data-stop]').forEach(b => b.onclick = async () => { b.disabled = true; await whStop(b.dataset.stop); pageMyDay().catch(fail); });
  const B = $('#wh-r'), rest = () => Math.round((base - fx - rows.reduce((a, r) => a + nz(r.hours), 0)) * 100) / 100;
  const foot = () => { const x = rest(); $('#wh-rest').innerHTML = x > 0 ? `${L('الباقي', 'The rest')}: <b class="num">${whH(x)}</b> ${L('ساعة بتتسجل "شغل القسم" لوحدها (أوفر هيد)', 'h goes to "Department work" by itself (overhead)')}`
    : x < 0 ? `<span class="neg">${L('زيادة عن ساعات اليوم بـ', 'Above the hours of the day by')} <b class="num">${whH(-x)}</b></span> ${L('(لو اشتغلت أوفر تايم سيبها)', '(leave it if you worked overtime)')}` : `✔ ${L('اليوم كامل', 'The day is complete')}`; };
  const draw = () => { B.innerHTML = `${rows.map((r, i) => `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)"><select data-w="${i}" aria-label="${L('اشتغلت على', 'Worked on')}" style="flex:1 1 230px;min-width:0;max-width:420px">${whPick(whVal(r), orders, ['dept', 'meeting', 'training', 'other'])}</select>
      <span style="white-space:nowrap"><button class="btn ghost sm" data-m="${i}" aria-label="${L('أقل', 'Less')}">−</button> <input class="ltr" type="number" step="0.5" min="0" max="16" data-h="${i}" value="${nz(r.hours)}" aria-label="${L('ساعات', 'Hours')}" style="width:66px"> <button class="btn ghost sm" data-u="${i}" aria-label="${L('أكتر', 'More')}">+</button> ${L('ساعة', 'h')}</span>
      <input data-n="${i}" value="${esc(r.note || '')}" maxlength="300" placeholder="${L('ملاحظة (اختياري)', 'Note (optional)')}" style="flex:1 1 160px;min-width:0">${r.sug ? `<span class="pill gray" title="${esc(L('من اللي حفظته على البرنامج اليوم ده. عدّله زي ما تحب.', 'From what you saved in the program that day. Change it as you like.'))}">${L('اقتراح', 'Proposed')}</span>` : ''}<span class="del-line" data-x="${i}">✕</span></div>`).join('')}<p id="wh-rest" style="margin:10px 0 0"></p>`;
    $$('[data-w]', B).forEach(e => e.onchange = () => { whSet(rows[e.dataset.w], e.value); rows[e.dataset.w].sug = false; });
    $$('[data-h]', B).forEach(e => e.oninput = () => { rows[e.dataset.h].hours = nz(e.value); foot(); }); $$('[data-n]', B).forEach(e => e.oninput = () => { rows[e.dataset.n].note = e.value; });
    $$('[data-m],[data-u]', B).forEach(b => { b.dataset.permOk = '1'; b.onclick = () => { const i = b.dataset.m ?? b.dataset.u; rows[i].hours = Math.max(0, nz(rows[i].hours) + (b.dataset.u ? 0.5 : -0.5)); draw(); }; });
    $$('[data-x]', B).forEach(e => e.onclick = () => { rows.splice(Number(e.dataset.x), 1); draw(); }); foot(); };
  draw(); $('#wh-add').onclick = () => { rows.push({ hours: Math.max(0.5, Math.min(1, rest())) }); draw(); };
  $('#wh-ok').onclick = async () => { const out = rows.filter(r => nz(r.hours) > 0); if (out.some(r => !whVal(r))) return toast(L('اختار اشتغلت على إيه', 'Choose what you worked on'), true);
    const x = rest(); if (x > 0) out.push({ kind: 'dept', hours: x }); const b = $('#wh-ok'); b.disabled = true;
    try { await whRpc('wh_day_save', { p_day: day, p_rows: out.map(r => ({ project_no: r.project_no || null, order_id: r.order_id || null, kind: r.kind || null, hours: nz(r.hours), note: (r.note || '').trim() || null })) });
      toast(L('اتسجل ✔', 'Recorded ✔')); const nx = days.find(d => !d.ok && nz(d.base) && d.day < day); if (!done && nx && day !== now) S._whDay = nx.day; await pageMyDay(); } catch (e) { fail(e); b.disabled = false; } };
}
// the home screen says it in one line, no pop-ups
{ const h = PAGES.home.r; PAGES.home.r = async () => { await h(); if (!whMine() || S.page !== 'home') return;
    try { const now = today(), ds = await whRpc('wh_my_days', { p_from: whShift(now, -6), p_to: now }), t = ds.find(d => d.day === now), old = ds.filter(d => d.day < now && nz(d.base) && !d.ok).length; if (S.page !== 'home' || $('#wh-home')) return;
      $('#page .tiles')?.insertAdjacentHTML('beforebegin', `<div class="card" id="wh-home" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>🕘 <b>${L('يومي', 'My day')}</b>: ${t?.ok ? `✔ ${L('متأكد', 'confirmed')}` : `<b class="num">${whH(t?.rec)}</b> ${L('من', 'of')} <b class="num">${whH(t?.base)}</b> ${L('ساعة متسجلة', 'hours recorded')}`}${old ? ` · ${L('أيام مستنية تأكيدك', 'days to confirm')}: <b class="num">${old}</b>` : ''}</span><button class="btn sm" id="wh-go">${L('راجع يومك', 'Check my day')}</button></div>`);
      const b = $('#wh-go'); if (b) b.onclick = () => { S._whDay = null; go('my_day'); }; } catch (e) { console.warn('my day', e); } }; }

// ---------- the day sheet of the workshop and the site ----------
async function pageCrew() {
  if (!whMine() || !WH.crew.length) return go('home');
  const now = today(), place = WH.crew.includes(S._crewP) ? S._crewP : WH.crew[0], day = S._crewD || now, gen = S._goGen;
  const C = await whRpc('wh_crew', { p_place: place, p_day: day }); if (gen !== S._goGen || S.page !== 'wh_crew') return;
  const ppl = C.people.map(p => ({ ...p, lines: (p.today || (C.saved || p.off ? null : p.last) || []).map(l => ({ ...l })), touched: !C.saved && !p.off && !!p.last, on: false })), kinds = ['dept', 'training', 'other', 'absent'];
  $('#page').innerHTML = `<div class="page-head"><h1>👷 ${PAGES.wh_crew.t}</h1><div class="grow"></div>${WH.crew.length > 1 ? `<select id="cr-p">${WH.crew.map(p => `<option value="${p}" ${p === place ? 'selected' : ''}>${p === 'factory' ? L('المصنع', 'Workshop') : L('الموقع', 'Site')}</option>`).join('')}</select>` : ''}<input type="date" id="cr-d" value="${day}" min="${whShift(now, -14)}" max="${now}"></div>
    <p class="muted">${C.saved ? L('اليوم ده متسجل. تقدر تعدّله.', 'This day is recorded. You can change it.') : C.prev ? `${L('الورقة جاهزة زي آخر يوم متسجل', 'The sheet starts from the last recorded day')} (${esc(whDay(C.prev))}). ${L('عدّل اللي اتغير بس ودوس حفظ.', 'Change only what is different and save.')}` : L('علّم على العمال، اختار المشروع، ودوس "طبّق". من بكرة الورقة هتيجي جاهزة زي النهارده.', 'Tick the workers, choose the project and press "Apply". From tomorrow the sheet starts as today.')}</p>
    <div class="card" style="position:sticky;top:0;z-index:5"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="cr-q" placeholder="${L('اسم أو وظيفة أو رقم', 'Name, trade or number')}" style="max-width:200px"><label class="chk"><input type="checkbox" id="cr-all"> ${L('كل اللي ظاهر', 'All shown')}</label>
      <select id="cr-w" style="min-width:210px">${whPick('', [], kinds)}</select><input id="cr-h" class="ltr" type="number" step="0.5" min="0" max="16" placeholder="${L('ساعات', 'Hours')}" style="width:80px"><button class="btn" id="cr-go">${L('طبّق على المتعلّم', 'Apply to the ticked')}</button><div class="grow"></div><span id="cr-s" class="muted"></span><button class="btn green" id="cr-ok">✔ ${L('حفظ اليوم', 'Save the day')}</button></div></div>
    <div class="tbl-wrap" style="margin-top:10px"><table class="grid"><thead><tr><th></th><th>${L('العامل', 'Worker')}</th><th>${L('الشغل والساعات', 'Work and hours')}</th><th></th></tr></thead><tbody id="cr-b"></tbody></table></div>`;
  const shown = () => { const q = $('#cr-q').value.trim().toLowerCase(); return ppl.filter(p => !q || `${p.name} ${p.position || ''} ${p.no || ''}`.toLowerCase().includes(q)); };
  const sum = () => { const n = ppl.filter(p => p.lines.length).length, h = ppl.reduce((a, p) => a + p.lines.reduce((x, l) => x + nz(l.hours), 0), 0), off = ppl.filter(p => p.off).length; $('#cr-s').innerHTML = `<b class="num">${n}</b> ${L('من', 'of')} <b class="num">${ppl.length - off}</b> · <b class="num">${whH(h)}</b> ${L('ساعة', 'h')}`; };
  const draw = () => { $('#cr-b').innerHTML = shown().map(p => { const i = ppl.indexOf(p); return `<tr><td><input type="checkbox" data-c="${i}" ${p.on ? 'checked' : ''} ${p.off ? 'disabled' : ''} aria-label="${esc(p.name)}"></td><td><b>${esc(p.name)}</b><div class="muted">${esc([p.no, p.position].filter(Boolean).join(' · '))}</div></td>
      <td>${p.off ? `<span class="pill gray">${L('إجازة أو غياب بالبصمة', 'On leave, or absent by fingerprint')}</span>` : p.lines.map((l, k) => `<div style="display:flex;gap:6px;margin:2px 0"><select data-lw="${i}|${k}" style="min-width:200px">${whPick(whVal(l), [], kinds)}</select>${l.kind === 'absent' ? '' : `<input class="ltr" type="number" step="0.5" min="0" max="16" data-lh="${i}|${k}" value="${nz(l.hours)}" style="width:70px">`}<span class="del-line" data-lx="${i}|${k}">✕</span></div>`).join('') || `<span class="muted">${L('لسه', 'Not yet')}</span>`}${nz(p.pieces) ? `<div class="muted">${L('متسجل على القطع', 'Recorded on the pieces')}: <b class="num">${whH(p.pieces)}</b> ${L('ساعة (مش هتتحسب مرتين)', 'h (not counted twice)')}</div>` : ''}</td>
      <td>${p.off ? '' : `<button class="btn ghost sm" data-la="${i}" data-perm-ok="1">+ ${L('مشروع تاني', 'Another project')}</button>`}</td></tr>`; }).join('') || `<tr><td colspan="4" class="empty">${L('مفيش حد', 'Nobody')}</td></tr>`;
    const at = v => { const [i, k] = v.split('|').map(Number); return [ppl[i], k]; }, b = $('#cr-b');
    $$('[data-c]', b).forEach(e => e.onchange = () => { ppl[e.dataset.c].on = e.checked; }); $$('[data-lw]', b).forEach(e => e.onchange = () => { const [p, k] = at(e.dataset.lw); const was = p.lines[k].kind; whSet(p.lines[k], e.value); p.touched = true; if (p.lines[k].kind === 'absent') p.lines = [{ kind: 'absent', hours: 0 }]; else if (was === 'absent') p.lines[k].hours = nz(p.base) || 8; draw(); });
    $$('[data-lh]', b).forEach(e => e.oninput = () => { const [p, k] = at(e.dataset.lh); p.lines[k].hours = nz(e.value); p.touched = true; sum(); }); $$('[data-lx]', b).forEach(e => e.onclick = () => { const [p, k] = at(e.dataset.lx); p.lines.splice(k, 1); p.touched = true; draw(); });
    $$('[data-la]', b).forEach(e => e.onclick = () => { const p = ppl[e.dataset.la], left = (nz(p.base) || 8) - p.lines.reduce((a, l) => a + nz(l.hours), 0); p.lines = p.lines.filter(l => l.kind !== 'absent').concat({ hours: Math.max(0, left) }); p.touched = true; draw(); }); sum(); };
  draw(); $('#cr-q').oninput = draw; $('#cr-all').onchange = e => { shown().forEach(p => { if (!p.off) p.on = e.target.checked; }); draw(); };
  const leave = async () => !ppl.some(p => p.changed) || confirmBox(L('في تعديلات ما اتحفظتش. تسيبها؟', 'Some changes are not saved. Leave them?'));
  if ($('#cr-p')) $('#cr-p').onchange = async e => { if (await leave()) { S._crewP = e.target.value; pageCrew().catch(fail); } else e.target.value = place; }; $('#cr-d').onchange = async e => { if (e.target.value && await leave()) { S._crewD = e.target.value; pageCrew().catch(fail); } else e.target.value = day; };
  $('#cr-go').onclick = () => { const v = $('#cr-w').value, to = ppl.filter(p => p.on); if (!to.length) return toast(L('علّم على العمال الأول', 'Tick the workers first'), true); if (!v) return toast(L('اختار المشروع أو نوع الشغل', 'Choose the project or the kind of work'), true);
    to.forEach(p => { const l = {}; whSet(l, v); l.hours = l.kind === 'absent' ? 0 : nz($('#cr-h').value) || nz(p.base) || 8; p.lines = [l]; p.touched = p.changed = true; p.on = false; }); $('#cr-all').checked = false; draw(); };
  $('#cr-ok').onclick = async () => { const out = ppl.filter(p => p.touched && !p.off); if (!out.length) return toast(L('مفيش حاجة اتغيرت', 'Nothing has changed'), true);
    const bad = out.find(p => p.lines.some(l => !whVal(l))); if (bad) return toast(`${bad.name}: ${L('اختار المشروع أو نوع الشغل', 'Choose the project or the kind of work')}`, true);
    const b = $('#cr-ok'); b.disabled = true; try { const n = await whRpc('wh_crew_save', { p_place: place, p_day: day, p_rows: out.map(p => ({ id: p.id, lines: p.lines.map(l => ({ project_no: l.project_no || null, kind: l.kind || null, hours: nz(l.hours) })) })) });
      toast(`✔ ${L('اتسجل', 'Recorded')}: ${n}`); await pageCrew(); } catch (e) { fail(e); b.disabled = false; } };
}

// ---------- the hours of the whole company, on top of the "Work hours" page ----------
{ const base = pagePcHours; pagePcHours = async function () { await base(); if (!WH.on) return; const month = S._pcm || today().slice(0, 7), gen = S._goGen;
    const box = document.createElement('div'); box.id = 'wh-co'; $('#page .page-head').after(box);
    try { const t = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).toYMD(), R = await whRpc('wh_company', { p_from: month + '-01', p_to: t }); if (gen !== S._goGen || !box.isConnected) return;
      const T = k => R.reduce((a, r) => a + nz(r[k]), 0), paid = R.some(r => r.c_projects != null), dn = d => d === 'office' ? L('المكتب (من غير حساب)', 'Office (no account)') : posDeptName(d), pct = (a, b) => b ? fmt(a / b * 100, 0) + '%' : '';
      const cols = [['on_projects', 'على مشاريع', 'On projects'], ['before_contract', 'قبل العقد', 'Before a contract'], ['overhead', 'أوفر هيد متسجل', 'Recorded overhead'], ['missing', 'مش متسجل: أوفر هيد', 'Not recorded: overhead']];
      box.innerHTML = `<div class="card" style="margin-bottom:12px"><h3 class="sec" style="margin-top:0">🏢 ${L('ساعات الشركة كلها', 'Hours of the whole company')} — <span class="num">${esc(month)}</span></h3>
        <div class="kpis"><div class="kpi"><div class="v num">${fmt(T('base'), 0)}</div><div class="l">${L('ساعات الشغل', 'Working hours')}</div></div>${cols.map(([k, a, e]) => `<div class="kpi ${k === 'missing' && T(k) ? 'hot' : ''}"><div class="v num">${fmt(T(k), 0)}</div><div class="l">${L(a, e)} ${pct(T(k), T('base'))}</div></div>`).join('')}</div>
        ${T('assumed') ? `<div class="msg wait">${L('مفيش بصمة ولا تسجيل لـ', 'No fingerprint and no record for')} <b class="num">${fmt(T('assumed'), 0)}</b> ${L('ساعة، فمحسوبة كأن كل موظف حضر يومه كامل. ارفع شيت البصمة من HR عشان الرقم يبقى حقيقي.', 'hours, so a full day is assumed. Upload the fingerprint sheet in HR to get the real number.')}</div>` : ''}
        ${T('no_rate') ? `<div class="msg wait">${L('موظفين من غير مرتب أو أجر مسجل في HR:', 'Employees without a salary or rate in HR:')} <b class="num">${T('no_rate')}</b>. ${L('ساعاتهم بتتحسب بصفر ريال لحد ما يتسجل.', 'Their hours cost zero until it is entered.')}</div>` : ''}<div id="wh-cg"></div>
        <p class="muted">${L('للإدارة بس، القيود في الحسابات مش بتتغير. إجماليات أقسام من غير أسماء.', 'For management only, the accounts do not change. Department totals, no names.')}</p></div>`;
      grid($('#wh-cg', box), { rows: R, footer: true, cols: [{ key: 'dept', label: L('القسم', 'Department'), f: r => `<b>${esc(dn(r.dept))}</b>` }, { key: 'people', label: L('موظفين', 'People'), num: true, sum: true }, { key: 'base', label: L('ساعات الشغل', 'Working hours'), num: true, sum: true }]
        .concat(cols.map(([k, a, e]) => ({ key: k, label: L(a, e), num: true, sum: true })), [{ key: 'over_base', label: L('أوفر تايم', 'Overtime'), num: true, sum: true }], paid ? [{ key: 'c_projects', label: L('تكلفة على مشاريع SAR', 'Cost on projects SAR'), num: true, sum: true }, { key: 'c_oh', label: L('تكلفة أوفر هيد SAR', 'Overhead cost SAR'), num: true, sum: true, v: r => nz(r.c_before) + nz(r.c_overhead) + nz(r.c_missing) }] : []) });
    } catch (e) { box.remove(); if (e.code !== '42501') console.warn('wh_company', e); } }; PAGES.pc_hours.r = () => pagePcHours(); }
