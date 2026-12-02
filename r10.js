/* RAFCO ERP 2.7 — round 8, batch 4:
   20 the project schedule like MS Project: tasks / subtasks, duration, automatic dates (Sat–Thu), predecessors FS/SS/FF/SF + lag,
      % from the department progress, baseline, critical path, hours; Gantt chart (links, today line, green / yellow / red, day / week / month)
      and an A3 / A4 landscape PDF with the RAFCO logo
   18 hold on a stage: reason required, Hold ⇄ Unhold, the department sees it and is locked, yellow progress bar, logged
   13 QA documents: the PM can say "check by yourself"; the PM or the QA manager add new document types kept for future projects
   12 person names come from HR (assignee picker) + linking old typed names */
'use strict';

// ======================================================================
//  20. schedule engine (working-day index: Saturday–Thursday, Friday off)
// ======================================================================
const SD = s => new Date(String(s).slice(0, 10) + 'T00:00:00Z'), SS = d => d.toISOString().slice(0, 10);
const PTYPES = ['FS', 'SS', 'FF', 'SF'];

// ======================================================================
//  18. hold on a stage
// ======================================================================
S._holds = {};
// the department is locked while its stage is on hold
{ const base = openJob; openJob = async function (j, stage) { const r = await base(j, stage); await loadHolds(); const h = heldOf(j?.project_no, stage || j?.stage);
    if (h) { const { body, foot } = lastModal(); body?.insertAdjacentHTML('afterbegin', `<div class="msg wait">⏸ ${L('المشروع عليه هولد من مدير المشروع — الشغل موقوف', 'The PM put this project stage on hold — work is locked')}: <b>${esc(h.hold_reason || '')}</b></div>`);
      $$('button', foot).forEach(b => { b.disabled = true; b.title = L('موقوف — هولد', 'Locked — on hold'); }); } return r; }; }
new MutationObserver(() => { $$('.pcard[data-pc]').forEach(c => { const h = S._holds?.[c.dataset.pc]; if (!h || c.dataset.r10) return; c.dataset.r10 = '1'; c.classList.add('hold');
  $('.pc-no', c)?.insertAdjacentHTML('beforeend', ` <span class="pill hold-pill" title="${esc(Object.values(h).map(o => L(STAGES[o.stage]?.ar, STAGES[o.stage]?.en) + ': ' + (o.hold_reason || '')).join(' — '))}">⏸</span>`); }); })
  .observe(document.body, { childList: true, subtree: true });
{ const base = inboxCounts; inboxCounts = async function () { const out = await base(); await loadHolds(); return out; }; }

// ======================================================================
//  13. QA: "check by yourself" + new document types
// ======================================================================
{ const base = qaPanel; qaPanel = async function (el, pno) {
    await loadQaTypes(); await base(el, pno);
    const [{ data: p }, docs] = await Promise.all([S.sb.from('projects').select('qa_started_at,qa_self').eq('project_no', pno).maybeSingle(), fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', pno)).catch(() => [])]);
    const redraw = () => qaPanel(el, pno), last = qaLast(docs);
    const st = $('#qa-st', el); if (st) st.onclick = () => qaPicker(pno, last, redraw, { start: true });
    if (p?.qa_started_at) { const pk = $('#qa-pick', el);
      if (pk) pk.onclick = () => qaPicker(pno, last, redraw);
      else if (can.pm()) $('.card > div', el)?.insertAdjacentHTML('beforeend', `<button class="btn ghost sm" id="qa-pick2">☑ ${L('المستندات المطلوبة', 'Required documents')}</button>`);
      $('#qa-pick2', el)?.addEventListener('click', () => qaPicker(pno, last, redraw));
      if (p.qa_self) $('.card > div', el)?.insertAdjacentHTML('beforeend', `<span class="pill ret">✋ Check by yourself</span>`); } }; }

// ======================================================================
//  12. person names from HR
// ======================================================================
async function peopleSelect(inp, { allowOld = true } = {}) {
  if (!inp || inp.dataset.r10) return; inp.dataset.r10 = '1'; const ps = await peopleList();
  const cur = inp.value.trim(), sel = document.createElement('select'); sel.id = inp.id; sel.dataset.r10 = '1'; sel.disabled = inp.disabled;
  const act = ps.filter(p => p.active !== false && !p.terminated_at);
  sel.innerHTML = `<option value=""></option>${cur && allowOld && !act.some(p => p.name === cur) ? `<option selected value="${esc(cur)}">${esc(cur)} ${L('(اسم قديم)', '(old name)')}</option>` : ''}${act.map(p => `<option value="${esc(p.name)}" ${p.name === cur ? 'selected' : ''}>${esc(p.name)}${p.position ? ' — ' + esc(p.position) : ''}</option>`).join('')}`;
  inp.replaceWith(sel);
}
new MutationObserver(() => { const a = $('#io-a'); if (a && a.tagName === 'INPUT') peopleSelect(a); }).observe(document.body, { childList: true, subtree: true });
PAGES.hr_names = { t: 'ربط الأسماء القديمة', ico: '🔗', r: () => pageNameLinks(), g: 'hr' };
Object.assign(EN, { 'ربط الأسماء القديمة': 'Link old names' });
