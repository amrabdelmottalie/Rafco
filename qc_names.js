/* RAFCO ERP — box entries 10 and 11: the name of the person in Quality who received the work, on every line of a store receipt and on every fabrication check.
   The names are a list Quality edits (table qc_team); the people on it need no account. Used by r20.js (grnQc) and qc.js (qcCheckForm). */
'use strict';
const QCT = { rows: [] };
const qcTeam = () => QCT.rows.filter(x => x.active);
async function qcTeamLoad() { try { QCT.rows = await fetchAll(() => S.sb.from('qc_team').select('*').order('id')); } catch (e) { console.warn('qc_team', e); } }
const qcNameOpts = (cur = '') => `<option value="">—</option>${qcTeam().map(x => `<option ${x.name === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}`;
// the person's last choice is not kept: a remembered name would be signed by habit
const qcNameField = (id, label) => `<div class="field"><label>👷 ${label} *</label><select id="${id}" data-qcn>${qcNameOpts()}<option value="+">✎ ${L('عدّل قايمة الأسماء…', 'Edit the names…')}</option></select></div>`;
function qcNameBind(el) { $$('[data-qcn]', el).forEach(s => s.addEventListener('change', () => { if (s.value !== '+') return; s.value = ''; qcTeamEdit(() => refill(el)); }));
  const refill = box => { $$('select[data-qcn], select[data-by]', box).forEach(s => { const v = s.value, more = s.matches('[data-qcn]') ? s.lastElementChild.outerHTML : ''; s.innerHTML = qcNameOpts(v) + more; }); }; }
// the chosen name; '' when no names are set up yet; null (and a message) when one must be chosen
function qcNameGet(el, id) { const v = $('#' + id, el).value; if (v && v !== '+') return v; if (!qcTeam().length) return ''; toast(L('اختار مين من الجودة استلم', 'Choose who in Quality received it'), true); return null; }
{ const base = qcCheckForm; qcCheckForm = async function (...a) { await qcTeamLoad(); return base(...a); }; }
async function qcTeamEdit(after) {
  await qcTeamLoad(); const m = modal({ title: `👷 ${L('أسماء فريق الجودة', 'Quality team names')}`, body: `<p class="muted">${L('الأسماء دي بتظهر في قايمة الاختيار وقت الفحص. لو حد ساب الفريق شيل علامته، والفحوصات القديمة بتفضل باسمه.', 'These names appear in the list during a check. Untick a person who left; old checks keep the name.')}</p><div id="qt-l"></div>
    <div class="form-grid"><div class="field"><label>${L('اسم جديد', 'New name')}</label><input id="qt-n" maxlength="60"></div></div><button class="btn ghost sm" id="qt-a">+ ${L('ضيف', 'Add')}</button>` });
  const done = async () => { await qcTeamLoad(); draw(); if (typeof after === 'function') after(); };
  const draw = () => { $('#qt-l', m.el).innerHTML = QCT.rows.map(x => `<div><label class="chk"><input type="checkbox" data-qt="${x.id}" ${x.active ? 'checked' : ''}> ${esc(x.name)}</label></div>`).join('');
    $$('[data-qt]', m.el).forEach(c => c.onchange = async () => { const { error } = await S.sb.from('qc_team').update({ active: c.checked }).eq('id', Number(c.dataset.qt)); if (error) fail(error); done(); }); }; draw();
  $('#qt-a', m.el).onclick = async () => { const name = $('#qt-n', m.el).value.trim(); if (!name) return; if (QCT.rows.some(x => x.name.trim().toLowerCase() === name.toLowerCase())) return toast(L('الاسم موجود', 'The name is already there'), true);
    const { error } = await S.sb.from('qc_team').insert({ name, active: true }); if (error) return fail(error); $('#qt-n', m.el).value = ''; done(); };
}
