/* RAFCO ERP 2.4 — round 8 (batch 1): tabs race fix + department chats, one "Projects" page for the PM, equipment requested by installation only,
   one positions list with a picture per trade, company drivers from HR (fleet adds external drivers only), quotation PDF made on the desktop. */
'use strict';

// ---------- project tabs: a slow tab can no longer paint over the tab you opened after it ----------
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('.stage-tabs a'); if (!a) return;
  const old = document.getElementById('pj-body'); if (!old) return;
  const n = old.cloneNode(false); old.replaceWith(n);   // renders still running write into the old (detached) box
}, true);

// ---------- Note 16 — chats on the project: one chat with every department ----------
const DEPT_CHATS = [['fabrication', '🏭', L('الإنتاج', 'Production'), ['dept:fabrication', 'fabrication']], ['installation', '🏗', L('التركيبات', 'Installation'), ['dept:installation', 'installation']],
  ['detailing', '🧩', L('الديتيلنج', 'Detailing'), ['dept:detailing']], ['design', '📐', L('الديزاين', 'Design'), ['dept:design']], ['qa', '🧪', L('الجودة QA/QC', 'QA/QC'), ['dept:qa', 'qa']],
  ['procurement', '🛒', L('المشتريات', 'Procurement'), ['procurement']], ['store', '📦', L('المخازن', 'Store'), ['storekeeper']], ['accounts', '🧾', L('الحسابات', 'Accounts'), ['accountant']]];
{ const base = pageChats; pageChats = async function (pno, el) {
    await base(pno, el); if (!pno || !el) return;
    el.insertAdjacentHTML('afterbegin', `<div class="card"><h3 class="sec" style="margin-top:0">💬 ${L('محادثة مع الإدارات على المشروع ده', 'Chat with the departments on this project')}</h3>
      <div class="dept-chats">${DEPT_CHATS.map(([k, ico, t]) => `<button class="btn ghost" data-dc="${k}">${ico} ${esc(t)}</button>`).join('')}</div></div>
      <h3 class="sec">${L('محادثات الطلبات على المشروع', 'Chats on the project requests')}</h3>`);
    $$('[data-dc]', el).forEach(b => b.onclick = () => { const d = DEPT_CHATS.find(x => x[0] === b.dataset.dc);
      openChat({ type: 'dept:' + d[0], id: pno, title: `${d[1]} ${d[2]} — ${pno}`, pno, to: d[3] }); });
  }; }

// ---------- Note 17 — one "Projects" page for the PM ----------
if (PAGES.pmprojects) { PAGES.pmprojects.t = 'المشاريع'; }
if (PAGES.projects && PAGES.projects.g === 'pm') PAGES.projects.g = 'pm_hidden';
Object.assign(EN, { 'المشاريع': 'Projects' });
{ const base = pagePmProjects; pagePmProjects = async function (...a) { await base(...a);
    const h = $('#page .page-head'); if (h && !$('#pm-old', h)) { h.insertAdjacentHTML('beforeend', `<button class="btn ghost sm" id="pm-old">📦 ${L('أكواد مشاريع المخزن', 'Store project codes')}</button>`); $('#pm-old', h).onclick = () => pageProjects(); } }; }

// ---------- Note 14 — equipment: requested by the installation manager only; the PM sees estimated / actual time and the daily log ----------
{ const base = equipTab; equipTab = async function (el, pno, month) {
    await base(el, pno, month);
    try { const instOk = isCEO() || ME().role === 'installation' || isHead('installation');
      if (!instOk) { const b = $('#eq-add', el); if (b) b.remove(); $$('[data-ed]', el).forEach(c => { c.disabled = true; }); }
      const { eq, days } = await equipData(pno); if (!eq.length) return;
      const wd = (a, b) => { if (!a) return null; let n = 0; const d = new Date(a), e = new Date(b || today()); while (d <= e) { if (d.getDay() !== 5) n++; d.setDate(d.getDate() + 1); } return n; };
      el.insertAdjacentHTML('afterbegin', `<div class="card"><h3 class="sec" style="margin-top:0">⏱ ${L('المعدات: الوقت المتوقع والفعلي', 'Equipment: estimated vs actual time')}</h3>
        <table class="grid"><thead><tr><th>${L('المعدّة', 'Equipment')}</th><th>${L('من', 'From')}</th><th>${L('لحد', 'To')}</th><th>${L('المتوقع (يوم)', 'Estimated (days)')}</th><th>${L('الفعلي (يوم شغل)', 'Actual (days worked)')}</th><th>${L('الفرق', 'Difference')}</th></tr></thead><tbody>
        ${eq.map(e => { const est = e.to_date ? wd(e.from_date, e.to_date) : null, act = days.filter(d => d.equipment_id === e.id && d.worked).length;
          return `<tr><td><b>${esc(e.name)}</b></td><td class="num">${esc(e.from_date || '')}</td><td class="num">${esc(e.to_date || '')}</td><td class="num">${est ?? '—'}</td><td class="num">${act}</td><td class="num ${est != null && act > est ? 'neg' : ''}">${est != null ? act - est : ''}</td></tr>`; }).join('')}</tbody></table>
        ${!instOk ? `<p class="muted">${L('طلب المعدات من مدير التركيبات في موديول التركيبات.', 'Equipment is requested by the installation manager in the installation module.')}</p>` : ''}</div>`);
    } catch (e) { console.warn(e); } }; }

// ---------- Note 1 — one positions list (HR), with a picture for each trade ----------
let POSITIONS = null;
async function positionsList(force) { if (!POSITIONS || force) POSITIONS = await fetchAll(() => S.sb.from('job_positions').select('*').eq('active', true).order('name')).catch(() => []); return POSITIONS; }
const posIcon = p => (POSITIONS || []).find(x => x.name === String(p || '').toUpperCase())?.icon || '';
function wirePositionSelect(inp) {
  if (inp.dataset.pw) return; inp.dataset.pw = '1';
  positionsList().then(list => {
    const cur = String(inp.value || '').toUpperCase().trim();
    const sel = document.createElement('select'); sel.className = 'pos-sel';
    sel.innerHTML = `<option value=""></option>${list.map(p => `<option value="${esc(p.name)}" ${p.name === cur ? 'selected' : ''}>${p.icon || ''} ${esc(p.name)}</option>`).join('')}${cur && !list.some(p => p.name === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : ''}${hrRole() || isCEO() ? `<option value="__new">+ ${L('وظيفة جديدة', 'New position')}</option>` : ''}`;
    inp.type = 'hidden'; inp.insertAdjacentElement('afterend', sel); inp.value = cur;
    sel.onchange = async () => {
      if (sel.value === '__new') { const n = (await prompt2(L('اسم الوظيفة الجديدة (إنجليزي)', 'New position name'), '') || '').trim().toUpperCase(); if (!n) { sel.value = inp.value; return; }
        const ic = (await prompt2(L('إيموجي للوظيفة (اختياري)', 'Emoji for the position (optional)'), '👤')) || '👤';
        await S.sb.from('job_positions').upsert({ name: n, icon: ic }); await positionsList(true); sel.insertAdjacentHTML('afterbegin', `<option value="${esc(n)}">${esc(ic)} ${esc(n)}</option>`); sel.value = n; }
      inp.value = sel.value; inp.dispatchEvent(new Event('input', { bubbles: true })); };
  });
}
// fleet: company drivers come from HR (name / iqama / licence read-only); "+ driver" adds an external (rented-vehicle) driver only
{ const base = editDriver; editDriver = async function (d) {
    await base(d);
    try { const box = lastModal().bg; if (!box) return;
      if (!d) { const e = $('#dv-e', box); if (e) e.closest('.field').remove(); const x = $('#dv-x', box); if (x) { x.checked = true; x.disabled = true; }
        $('.modal-h h3', box).textContent = '🧑‍✈️ ' + L('سواق خارجي (عربية إيجار)', 'External driver (rented vehicle)');
        $('.modal-b', box).insertAdjacentHTML('afterbegin', `<div class="msg wait">${L('سواقين الشركة بيضيفهم HR كموظفين بوظيفة Driver أو Crane Operator — وبيظهروا هنا لوحدهم. هنا بتضيف سواق خارجي بس.', 'Company drivers are added by HR as employees (Driver / Crane Operator) and show here automatically. Here you add an external driver only.')}</div>`); }
      else if (d.employee_id && !d.external) { ['dv-e', 'dv-n', 'dv-na', 'dv-i', 'dv-ie', 'dv-x'].forEach(id => { const f = $('#' + id, box); if (f) f.disabled = true; });
        $('.modal-b', box).insertAdjacentHTML('afterbegin', `<div class="msg in">👤 ${L('موظف في الشركة — الاسم والإقامة من HR. تقدر تحدّث الرخصة وأوراقها هنا.', 'Company employee — name and iqama come from HR. You can update the licence and its papers here.')}</div>`); }
    } catch (e) { console.warn(e); } }; }
{ const start = () => new MutationObserver(() => { $$('#e-pos').forEach(wirePositionSelect); $$('.modal-bg #e-no').forEach(i => { i.readOnly = true; }); }).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start); }
positionsList().catch(() => {});

// ---------- Note 10 — quotations released from a phone get their PDF the next time the app opens on a computer ----------
async function quotePdfBackfill() {
  if (!window.desktop?.docxToPdf || S._qpdf || !['admin', 'engineering', 'sales'].includes(ME().role)) return; S._qpdf = true;
  const ds = await fetchAll(() => S.sb.from('quote_docs').select('id,rfq_id,rev,docx_path').not('released_at', 'is', null).is('pdf_path', null).not('docx_path', 'is', null).limit(10)).catch(() => []);
  for (const q of ds) {
    try { const { data: r } = await S.sb.from('rfqs').select('pcode').eq('id', q.rfq_id).single(); const { blob, name } = await getBlob(q.docx_path);
      const pdfName = String(name || 'quotation').replace(/\.docx$/i, '') + '.pdf';
      const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), pdfName); if (res?.error) continue;
      const path = await putFile(r.pcode, 'quotation', pdfName, new Blob([res.pdf], { type: 'application/pdf' }));
      await S.sb.from('quote_docs').update({ pdf_path: path }).eq('id', q.id);
    } catch (e) { console.warn('pdf backfill', e); }
  }
}
{ const base = go; go = async function (p, r) { await base(p, r); try { if (S.profile) quotePdfBackfill(); } catch (e) { /* */ } }; }
