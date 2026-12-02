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

// ---------- Note 17 — one "Projects" page for the PM ----------
if (PAGES.pmprojects) { PAGES.pmprojects.t = 'المشاريع'; }
if (PAGES.projects && PAGES.projects.g === 'pm') PAGES.projects.g = 'pm_hidden';
Object.assign(EN, { 'المشاريع': 'Projects' });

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
{ const start = () => new MutationObserver(() => { $$('#e-pos').forEach(wirePositionSelect); $$('.modal-bg #e-no').forEach(i => { i.readOnly = true; }); }).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start); }
positionsList().catch(() => {});

// ---------- Note 10 — quotations released from a phone get their PDF the next time the app opens on a computer ----------
{ const base = go; go = async function (p, r) { await base(p, r); try { if (S.profile) quotePdfBackfill(); } catch (e) { /* */ } }; }
