/* RAFCO ERP 2.21 — the company chart of accounts (old-program codes, levels 1..5):
   tree + account card like the old program (F2..F8), sub-account codes made automatically, general ledger as its own page. */
'use strict';

// ---------- tree helpers ----------
const coaKids = () => { const m = {}; ACC.accs.forEach(a => { if (a.parent_id) (m[a.parent_id] = m[a.parent_id] || []).push(a); }); return m; };
const coaReal = () => ACC.accs.filter(a => /^\d+$/.test(a.code) && a.level);
function coaSubtree(id) { const k = coaKids(), out = new Set(), st = [id]; while (st.length) { const x = st.pop(); out.add(x); (k[x] || []).forEach(c => st.push(c.id)); } return out; }
function coaAt(a, lv) { if (!a) return a; const by = Object.fromEntries(ACC.accs.map(x => [x.id, x])); let x = a; while (x && (x.level || 1) > lv && x.parent_id && by[x.parent_id]) x = by[x.parent_id]; return x; }
const coaName = a => a ? L(a.name_ar || a.name, a.name) : '';
const coaOpts = (sel, groups) => coaReal().filter(a => a.active !== false && (groups || !a.is_group))
  .map(a => `<option value="${a.id}" ${String(a.id) === String(sel) ? 'selected' : ''}>${' '.repeat(((a.level || 1) - 1) * 3)}${esc(a.code)} — ${esc(coaName(a))}</option>`).join('');
const COA_TYPE_AR = { asset_receivable: 'ذمم مدينة (عملاء)', asset_cash: 'بنوك وصناديق', asset_current: 'أصول متداولة', asset_prepayments: 'مصروفات مقدمة', asset_fixed: 'أصول ثابتة', asset_non_current: 'أصول غير متداولة',
  liability_payable: 'ذمم دائنة (موردين)', liability_current: 'خصوم متداولة', liability_non_current: 'خصوم طويلة الأجل', equity: 'حقوق ملكية', equity_unaffected: 'أرباح غير موزعة',
  income: 'إيرادات النشاط', income_other: 'إيرادات أخرى', expense: 'مصروفات', expense_direct_cost: 'تكلفة مباشرة', expense_depreciation: 'إهلاك', off_balance: 'خارج الميزانية' };
const COA_CUR = ['SAR', 'USD', 'EUR', 'AED', 'EGP', 'SYP', 'CNY'];

// next code under a parent: one after the last child (same width as most of the brothers); first child: 1 digit under 1-2 digit codes, else 3
function coaNextCode(parent) {
  if (!parent) { const r = coaReal().filter(a => !a.parent_id).map(a => Number(a.code)); return String(Math.max(0, ...r) + 1); }
  const sib = ACC.accs.filter(a => a.parent_id === parent.id && a.code.startsWith(parent.code));
  let w = parent.code.length <= 2 ? 1 : 3;
  if (sib.length) { const cnt = {}; sib.forEach(a => { const k = a.code.length - parent.code.length; cnt[k] = (cnt[k] || 0) + 1; }); w = Number(Object.entries(cnt).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]); }
  const used = new Set(ACC.accs.map(a => a.code));
  let n = Math.max(0, ...sib.filter(a => a.code.length === parent.code.length + w).map(a => Number(a.code.slice(parent.code.length)))) + 1;
  let c = parent.code + String(n).padStart(w, '0'); while (used.has(c)) c = parent.code + String(++n).padStart(w, '0');
  return c;
}

// ---------- the chart of accounts screen ----------
const COA = { sel: null, open: new Set(), mode: 'view', q: '', tab: 'main' };
pageCoA = async function () {
  await accLoad();
  const ed = can.acc();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الدليل المحاسبي', 'Chart of accounts')}</h1><div class="grow"></div>
      <span class="muted" style="font-size:12px">F2 ${L('جديد', 'New')} · F3 ${L('حفظ', 'Save')} · F4 ${L('تعديل', 'Edit')} · F5 ${L('بحث', 'Search')} · F6 ${L('حذف', 'Delete')} · F7 ${L('طباعة', 'Print')} · F8 ${L('خروج', 'Exit')}</span></div>
    <div class="coa">
      <div class="coa-tree"><div class="coa-tools"><input type="search" id="coa-q" placeholder="🔍 ${L('بحث بالكود أو الاسم', 'Search code or name')}" value="${esc(COA.q)}">
        <div class="coa-lv">${[1, 2, 3, 4, 5].map(n => `<button class="btn ghost sm" data-lv="${n}">${n}</button>`).join('')}<button class="btn ghost sm" data-lv="*">*</button></div></div>
        <div id="coa-t" class="coa-list"></div></div>
      <div class="coa-card"><div class="coa-nav"><button class="btn ghost sm" data-nv="first">⏮</button><button class="btn ghost sm" data-nv="prev">◀</button><span id="coa-pos" class="num"></span><button class="btn ghost sm" data-nv="next">▶</button><button class="btn ghost sm" data-nv="last">⏭</button></div>
        <div class="tabs"><a data-ct="main">${L('الدليل المحاسبي', 'Account')}</a><a data-ct="more">${L('معلومات أخرى', 'More')}</a><a data-ct="ops">${L('العمليات', 'Movements')}</a></div>
        <div id="coa-f"></div>
        <div class="coa-btns">${ed ? `<button class="btn green" data-k="F2">📄 ${L('جديد', 'New')} F2</button><button class="btn" data-k="F3">💾 ${L('حفظ', 'Save')} F3</button><button class="btn ghost" data-k="F4">✏ ${L('تعديل', 'Edit')} F4</button>` : ''}
          <button class="btn ghost" data-k="F5">🔍 ${L('بحث', 'Search')} F5</button>${ed ? `<button class="btn ghost" data-k="F6">🗑 ${L('حذف', 'Delete')} F6</button>` : ''}<button class="btn ghost" data-k="F7">🖨 ${L('طباعة', 'Print')} F7</button><button class="btn ghost" data-k="F8">🚪 ${L('خروج', 'Exit')} F8</button></div></div></div>`;
  const list = () => coaReal().sort((a, b) => a.code.localeCompare(b.code));
  if (!COA.sel || !ACC.accs.find(a => a.id === COA.sel)) { COA.sel = list()[0]?.id || null; COA.open = new Set(list().filter(a => a.level === 1).map(a => a.id)); }
  COA.mode = 'view';
  const byId = () => Object.fromEntries(ACC.accs.map(a => [a.id, a]));
  const reveal = id => { const B = byId(); let x = B[id]; while (x && x.parent_id) { COA.open.add(x.parent_id); x = B[x.parent_id]; } };
  function drawTree() {
    const K = coaKids(), q = COA.q.trim().toLowerCase(), all = list(), roots = all.filter(a => !a.parent_id);
    let show = null;
    if (q) { show = new Set(); const B = byId(); all.filter(a => a.code.startsWith(q) || String(a.name_ar || '').toLowerCase().includes(q) || String(a.name || '').toLowerCase().includes(q)).slice(0, 400)
      .forEach(a => { let x = a; while (x) { show.add(x.id); x = B[x.parent_id]; } }); }
    const out = [];
    const walk = (a, d) => { if (show && !show.has(a.id)) return; const kids = (K[a.id] || []).sort((x, y) => x.code.localeCompare(y.code)), op = show ? true : COA.open.has(a.id);
      out.push(`<div class="coa-n ${a.id === COA.sel ? 'sel' : ''} ${a.is_group ? 'grp' : ''} ${a.active === false ? 'off' : ''}" data-id="${a.id}" style="padding-inline-start:${d * 18 + 4}px">
        <span class="tg" data-tg="${a.id}">${kids.length ? (op ? '⊟' : '⊞') : '·'}</span><b class="ltr">${esc(a.code)}</b> ${esc(coaName(a))}</div>`);
      if (op) kids.forEach(k => walk(k, d + 1)); };
    roots.forEach(r => walk(r, 0));
    $('#coa-t').innerHTML = out.join('') || `<div class="empty">${L('مفيش نتايج', 'No results')}</div>`;
    $$('#coa-t .coa-n').forEach(n => { n.onclick = e => { const id = Number(n.dataset.id); if (e.target.dataset.tg) { COA.open.has(id) ? COA.open.delete(id) : COA.open.add(id); drawTree(); return; } if (COA.mode !== 'view' && !confirm(L('فيه تعديل مش متسجل — تسيبه؟', 'Discard unsaved changes?'))) return; COA.sel = id; COA.mode = 'view'; drawTree(); drawCard(); };
      n.ondblclick = () => { const id = Number(n.dataset.id); COA.open.has(id) ? COA.open.delete(id) : COA.open.add(id); drawTree(); }; });
    $('#coa-t .coa-n.sel')?.scrollIntoView({ block: 'nearest' });
  }
  function drawCard(newParent) {
    const B = byId(), all = list(), a = COA.mode === 'new' ? null : B[COA.sel], ro = COA.mode === 'view' ? 'disabled' : '';
    const i = a ? all.findIndex(x => x.id === a.id) : -1; $('#coa-pos').textContent = a ? `${i + 1} ${L('من', 'of')} ${all.length}` : L('حساب جديد', 'New account');
    $$('.coa-card .tabs a').forEach(t => t.classList.toggle('active', t.dataset.ct === COA.tab));
    const par = COA.mode === 'new' ? newParent : (a && B[a.parent_id]), code = COA.mode === 'new' ? coaNextCode(par) : a?.code || '';
    const root = (code || '')[0], closing = ['1', '2'].includes(root) ? L('الميزانية', 'Balance sheet') : L('الأرباح والخسائر', 'Profit & loss');
    const type = a?.type || par?.type || 'expense', grp = COA.mode === 'new' ? false : !!a?.is_group;
    const isCtl = !grp && ['asset_receivable', 'liability_payable'].includes(type), linked = a ? ACC.partners.find(p => p.account_id === a.id) : null;
    const F = $('#coa-f');
    if (!a && COA.mode !== 'new') { F.innerHTML = `<div class="empty">${L('اختار حساب من الشجرة', 'Pick an account from the tree')}</div>`; return; }
    if (COA.tab === 'main') {
      F.innerHTML = `<div class="form-grid coa-form">
        <div class="field"><label>${L('رقم الحساب', 'Account no.')}</label><input id="cf-code" class="ltr" value="${esc(code)}" ${COA.mode === 'new' ? '' : 'disabled'}></div>
        <div class="field"><label>${L('الحساب الرئيسي', 'Parent account')}</label><select id="cf-par" ${COA.mode === 'new' ? '' : ro}><option value="">— ${L('بدون (رئيسي أول)', 'None (top level)')} —</option>${coaReal().filter(x => x.is_group || x.id === par?.id).map(x => `<option value="${x.id}" ${x.id === par?.id ? 'selected' : ''}>${' '.repeat(((x.level || 1) - 1) * 3)}${esc(x.code)} — ${esc(coaName(x))}</option>`).join('')}</select></div>
        <div class="field span2"><label>${L('اسم الحساب', 'Account name')} *</label><input id="cf-ar" value="${esc(a?.name_ar || '')}" ${ro}></div>
        <div class="field span2"><label>${L('الاسم اللاتيني', 'Latin name')}</label><input id="cf-en" class="ltr" value="${esc(a && a.name !== a.name_ar ? a.name : '')}" ${ro}></div>
        <div class="field"><label>${L('نوع الحساب', 'Account kind')}</label><div class="radios"><label class="chk"><input type="radio" name="cf-g" value="1" ${grp ? 'checked' : ''} ${ro}> ${L('رئيسي (تجميع)', 'Group')}</label><label class="chk"><input type="radio" name="cf-g" value="0" ${grp ? '' : 'checked'} ${ro}> ${L('فرعي (عليه قيود)', 'Posting')}</label></div></div>
        <div class="field"><label>${L('فئة الحساب', 'Category')}</label><select id="cf-type" ${ro}>${Object.entries(COA_TYPE_AR).map(([k, v]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>${L('الحساب الختامي', 'Closing account')}</label><input value="${closing}" disabled></div>
        <div class="field"><label>${L('العملة', 'Currency')}</label><select id="cf-cur" ${ro}>${COA_CUR.map(c => `<option ${c === (a?.currency || 'SAR') ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        ${isCtl || COA.mode === 'new' ? `<div class="field span2" id="cf-ptw" ${isCtl ? '' : 'style="display:none"'}><label>${L('مربوط بـ (عميل / مورد)', 'Linked partner')}</label><select id="cf-pt" ${ro}><option value="">—</option>${ACC.partners.map(p => `<option value="${p.id}" ${p.id === linked?.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label class="chk"><input type="checkbox" id="cf-cc" ${a?.cc_required ? 'checked' : ''} ${ro}> ${L('مركز التكلفة (المشروع) إجباري', 'Cost centre (project) required')}</label></div>
        <div class="field"><label class="chk"><input type="checkbox" id="cf-stop" ${a && a.active === false ? 'checked' : ''} ${ro}> ${L('إيقاف الحساب', 'Stop account')}</label></div>
        <div class="field span2"><label>${L('سبب الإيقاف', 'Stop reason')}</label><textarea id="cf-sr" rows="2" ${ro}>${esc(a?.stop_reason || '')}</textarea></div></div>`;
      if (COA.mode === 'new') {
        $('#cf-par').onchange = () => { const p = B[Number($('#cf-par').value)]; $('#cf-code').value = coaNextCode(p); if (p) $('#cf-type').value = p.type; const ctl = ['asset_receivable', 'liability_payable'].includes($('#cf-type').value); if ($('#cf-ptw')) $('#cf-ptw').style.display = ctl ? '' : 'none'; };
        $('#cf-type').onchange = () => { const ctl = ['asset_receivable', 'liability_payable'].includes($('#cf-type').value); if ($('#cf-ptw')) $('#cf-ptw').style.display = ctl ? '' : 'none'; };
        setTimeout(() => $('#cf-ar')?.focus(), 30);
      }
    } else if (COA.tab === 'more') {
      const kids = ACC.accs.filter(x => x.parent_id === a?.id).length;
      F.innerHTML = a ? `<div class="form-grid"><div class="field"><label>${L('المستوى', 'Level')}</label><input value="${a.level || ''}" disabled></div><div class="field"><label>${L('الحسابات اللي تحته مباشرة', 'Direct sub-accounts')}</label><input value="${kids}" disabled></div>
        <div class="field"><label class="chk"><input type="checkbox" id="cf-rec" ${a.reconcile ? 'checked' : ''} ${ro}> ${L('يسمح بالتسوية', 'Allow reconciliation')}</label></div>
        <div class="field"><label>${L('أكواد قديمة بيستخدمها البرنامج', 'System aliases')}</label><input class="ltr" value="${esc((a.legacy || []).join(', '))}" disabled></div>
        <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><textarea id="cf-note" rows="3" ${ro}>${esc(a.note || '')}</textarea></div></div>` : `<div class="empty">—</div>`;
    } else {
      F.innerHTML = `<div id="cf-ops"><div class="empty">${L('بيحمّل…', 'Loading…')}</div></div>`;
      if (a) (async () => { const ids = [...coaSubtree(a.id)]; const ls = (await accLedgerQ(ids, null, null)).rows; let run = 0;
        const rows = ls.map(l => { run += nz(l.debit) - nz(l.credit); return { ...l, run, mv: { id: l.move_id, name: l.doc, ref: l.ref, move_type: l.move_type, state: l.state }, acc: ACC.accs.find(x => x.id === l.account_id) }; });
        if (!$('#cf-ops')) return; $('#cf-ops').innerHTML = `<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><b>${L('الرصيد', 'Balance')}: <span class="num">${money(run)}</span></b><div class="grow"></div><button class="btn ghost sm" id="cf-gl">📒 ${L('افتح في الأستاذ العام', 'Open in general ledger')}</button></div><div id="cf-og"></div>`;
        $('#cf-gl').onclick = () => { S._glAcc = a.id; go('acc_gl'); };
        grid($('#cf-og'), { rows: rows.slice().reverse(), footer: true, pageSize: 100, onRow: r => r.move_id && S.sb.from('acc_moves').select('*').eq('id', r.move_id).single().then(({ data }) => data && editMove(data)), cols: [{ key: 'line_date', label: L('التاريخ', 'Date') }, { key: 'doc', label: L('القيد', 'Entry'), v: r => r.mv?.name || '' },
          ...(a.is_group ? [{ key: 'ac', label: L('الحساب', 'Account'), v: r => `${r.acc?.code || ''} ${coaName(r.acc)}` }] : []), { key: 'label', label: L('البيان', 'Label'), v: r => r.label || r.mv?.ref || '' },
          { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'debit', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'credit', label: L('دائن', 'Credit'), num: true, sum: true }, { key: 'run', label: L('الرصيد', 'Balance'), num: true }], filters: true }); })().catch(fail);
    }
  }
  const pick = id => { if (!id) return; COA.sel = id; COA.mode = 'view'; reveal(id); drawTree(); drawCard(); };
  async function save() {
    if (COA.mode === 'view') return toast(L('دوس تعديل (F4) الأول', 'Press Edit (F4) first'), true);
    if (COA.tab !== 'main') { COA.tab = 'main'; }
    const B = byId(), a = COA.mode === 'new' ? null : B[COA.sel], v = id => $('#' + id)?.value?.trim() ?? '';
    const ar = v('cf-ar'); if (!ar) return toast(L('اكتب اسم الحساب', 'Enter the account name'), true);
    const parId = Number(v('cf-par')) || null, par = B[parId], code = v('cf-code');
    if (!/^\d+$/.test(code)) return toast(L('رقم الحساب أرقام بس', 'Account number: digits only'), true);
    if (par && !code.startsWith(par.code)) return toast(L('رقم الحساب لازم يبدأ برقم الحساب الرئيسي', 'The number must start with the parent number'), true);
    const grp = $('input[name="cf-g"]:checked')?.value === '1', stop = $('#cf-stop')?.checked;
    if (stop && !v('cf-sr')) return toast(L('اكتب سبب الإيقاف', 'Enter the stop reason'), true);
    const row = { name_ar: ar, name: v('cf-en') || ar, type: $('#cf-type').value, is_group: grp, currency: $('#cf-cur').value, cc_required: $('#cf-cc').checked, active: !stop, stop_reason: stop ? v('cf-sr') : null,
      closing: ['1', '2'].includes(code[0]) ? 'bs' : 'pl' };
    if (COA.mode === 'new') Object.assign(row, { code, parent_id: parId, level: par ? (par.level || 1) + 1 : 1, reconcile: ['asset_receivable', 'liability_payable'].includes(row.type) });
    const { data, error } = COA.mode === 'new' ? await S.sb.from('acc_accounts').insert(row).select().single() : await S.sb.from('acc_accounts').update(row).eq('id', a.id).select().single();
    if (error) return fail(error.code === '23505' ? L('رقم الحساب ده موجود', 'This account number exists') : error);
    const pt = Number($('#cf-pt')?.value) || null, ctl = !grp && ['asset_receivable', 'liability_payable'].includes(row.type);
    if ($('#cf-pt')) { await S.sb.from('acc_partners').update({ account_id: null }).eq('account_id', data.id); if (pt && ctl) { const { error: e2 } = await S.sb.from('acc_partners').update({ account_id: data.id }).eq('id', pt); if (e2) fail(e2); } }
    toast(L('اتسجل', 'Saved')); await accLoad(); COA.mode = 'view'; if (par) COA.open.add(par.id); pick(data.id);
  }
  async function saveMore() { const a = byId()[COA.sel]; const { error } = await S.sb.from('acc_accounts').update({ reconcile: $('#cf-rec').checked, note: $('#cf-note').value.trim() || null }).eq('id', a.id); if (error) return fail(error); toast(L('اتسجل', 'Saved')); await accLoad(); COA.mode = 'view'; drawCard(); }
  const act = async k => {
    const a = byId()[COA.sel];
    if (k === 'F2') { if (!ed) return; const par = a ? (a.is_group ? a : byId()[a.parent_id]) : null; COA.mode = 'new'; COA.tab = 'main'; drawCard(par); }
    else if (k === 'F3') { if (!ed) return; if (COA.tab === 'more' && COA.mode === 'edit') return saveMore(); await save(); }
    else if (k === 'F4') { if (!ed || !a) return; COA.mode = 'edit'; if (COA.tab === 'ops') COA.tab = 'main'; drawCard(); setTimeout(() => $('#cf-ar')?.focus(), 30); }
    else if (k === 'F5') { $('#coa-q').focus(); $('#coa-q').select(); }
    else if (k === 'F6') { if (!ed || !a) return; if (ACC.accs.some(x => x.parent_id === a.id)) return toast(L('الحساب تحته حسابات — امسحهم الأول', 'It has sub-accounts — delete them first'), true);
      if ((a.legacy || []).length) return toast(L('ده حساب بيستخدمه البرنامج — ممكن توقفه بس', 'The system uses this account — you can only stop it'), true);
      const { count } = await S.sb.from('acc_lines').select('id', { count: 'exact', head: true }).eq('account_id', a.id); if (count) return toast(L('الحساب عليه قيود — ممكن توقفه بس', 'It has entries — you can only stop it'), true);
      if (!await confirmBox(L(`تمسح الحساب ${a.code} — ${coaName(a)}؟`, `Delete account ${a.code}?`))) return;
      await S.sb.from('acc_partners').update({ account_id: null }).eq('account_id', a.id);
      const { error } = await S.sb.from('acc_accounts').delete().eq('id', a.id); if (error) return fail(error); toast(L('اتمسح', 'Deleted')); const p = a.parent_id; await accLoad(); COA.sel = p; pick(p); }
    else if (k === 'F7') coaPrint();
    else if (k === 'F8') { if (COA.mode !== 'view') { COA.mode = 'view'; drawCard(); return; } go('acc_dash'); }
  };
  $$('.coa-btns [data-k]').forEach(b => b.onclick = () => act(b.dataset.k).catch(fail));
  $$('.coa-card .tabs a').forEach(t => t.onclick = () => { if (COA.mode === 'new') return; COA.tab = t.dataset.ct; drawCard(); });
  $$('[data-nv]').forEach(b => b.onclick = () => { const all = list(), i = all.findIndex(x => x.id === COA.sel); const j = { first: 0, prev: Math.max(0, i - 1), next: Math.min(all.length - 1, i + 1), last: all.length - 1 }[b.dataset.nv]; pick(all[j]?.id); });
  $$('[data-lv]').forEach(b => b.onclick = () => { const lv = b.dataset.lv === '*' ? 99 : Number(b.dataset.lv); COA.q = ''; $('#coa-q').value = ''; COA.open = new Set(list().filter(a => (a.level || 1) < lv).map(a => a.id)); drawTree(); });
  let tq; $('#coa-q').oninput = () => { clearTimeout(tq); tq = setTimeout(() => { COA.q = $('#coa-q').value; drawTree(); }, 200); };
  $('#coa-q').onkeydown = e => { if (e.key === 'Enter') { const f = $('#coa-t .coa-n:not(.grp)') || $('#coa-t .coa-n'); const q = COA.q.trim(); const ex = list().find(a => a.code === q); pick(ex?.id || Number(f?.dataset.id)); } };
  if (!window._coaKeys) { window._coaKeys = true; document.addEventListener('keydown', e => { if (S.page !== 'acc_coa' || !/^F[2-8]$/.test(e.key) || document.querySelector('.modal-bg')) return; e.preventDefault(); $(`.coa-btns [data-k="${e.key}"]`)?.click(); }); }
  reveal(COA.sel); drawTree(); drawCard();
};
function coaPrint() {
  const rows = coaReal().filter(a => a.active !== false).sort((a, b) => a.code.localeCompare(b.code));
  printDoc(`<h2 class="doc-t">CHART OF ACCOUNTS — الدليل المحاسبي</h2><p>${esc(today())} — ${rows.length} ${L('حساب', 'accounts')}</p>
    <table class="qt"><thead><tr><th>Code</th><th>الحساب</th><th>Name</th><th>المستوى</th><th>النوع</th></tr></thead><tbody>
    ${rows.map(a => `<tr><td style="padding-inline-start:${(a.level - 1) * 10 + 4}px">${a.is_group ? '<b>' : ''}${esc(a.code)}${a.is_group ? '</b>' : ''}</td><td style="padding-inline-start:${(a.level - 1) * 10 + 4}px">${a.is_group ? '<b>' : ''}${esc(a.name_ar || '')}${a.is_group ? '</b>' : ''}</td><td>${a.name !== a.name_ar ? esc(a.name) : ''}</td><td>${a.level}</td><td>${a.is_group ? 'رئيسي' : 'فرعي'}</td></tr>`).join('')}</tbody></table>`, `Chart of accounts ${today()}.pdf`);
}

// ---------- general ledger (its own page) ----------
// nothing is shown until an account is searched by its name or number; the columns are the user's choice, kept on his computer
const GL_COLS = () => [['n', L('مسلسل', 'Serial'), 0], ['line_date', L('التاريخ', 'Date'), 1], ['doc', L('رقم القيد', 'Entry no.'), 1], ['typ', L('النوع', 'Type'), 0], ['ac', L('الحساب', 'Account'), 1], ['label', L('البيان', 'Label'), 1], ['ctr', L('الحساب المقابل', 'Counter account'), 0],
  ['cc', L('مركز التكلفة', 'Cost centre'), 1], ['pn', L('الشريك', 'Partner'), 0], ['project_no', L('المشروع', 'Project'), 0], ['debit', L('مدين', 'Debit'), 2], ['credit', L('دائن', 'Credit'), 2], ['run', L('الرصيد', 'Balance'), 2]];   // 2: always there
const glKey = () => 'gl_cols_' + (S.user?.id || '');
const glOn = () => { let v = null; try { v = JSON.parse(localStorage.getItem(glKey()) || 'null'); } catch (e) { /* */ } return new Set(GL_COLS().filter(c => c[2] === 2 || (v ? v.includes(c[0]) : c[2])).map(c => c[0])); };
async function pageGL() {
  await accLoad();
  const pre = ACC.accs.find(a => a.id === Number(S._glAcc)) || null; S._glAcc = null;   // an account sent from another screen opens once
  const cen = await ccCentres().catch(() => []), f0 = S._glF || today().slice(0, 4) + '-01-01', t0 = S._glT || today();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الأستاذ العام', 'General ledger')}</h1><div class="grow"></div><button class="btn ghost" id="gl-cb">☰ ${L('الأعمدة', 'Columns')}</button><button class="btn ghost" id="gl-pdf">🖨 PDF</button></div>
    <div class="card" id="gl-cols" style="display:none">${GL_COLS().filter(c => c[2] !== 2).map(c => `<label style="display:inline-flex;gap:6px;align-items:center;margin-inline-end:16px"><input type="checkbox" style="width:auto" data-gc="${c[0]}" ${glOn().has(c[0]) ? 'checked' : ''}> ${c[1]}</label>`).join('')}</div>
    <div class="filters"><div style="min-width:320px"><label>${L('الحساب: اكتب الاسم أو الرقم (الرئيسي بيجيب كل اللي تحته)', 'Account: type its name or number (a group brings all below it)')}</label><input type="search" id="gl-q" autocomplete="off"><div id="gl-hits"></div></div>
      <div><label>${L('من', 'From')}</label><input type="date" id="gl-f" value="${f0}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="gl-t" value="${t0}"></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="gl-p">${projOptions('')}</select></div>
      <div><label>${L('الشريك', 'Partner')}</label><select id="gl-pt"><option value="">${L('الكل', 'All')}</option>${ACC.partners.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
      <div><label>&nbsp;</label><button class="btn ghost" id="gl-all">${L('كل الحسابات', 'All accounts')}</button></div></div>
    <div class="kpis" id="gl-k"></div><div id="gl-g"></div>`;
  let last = null, pick, seq = 0;   // pick: undefined = nothing searched yet, null = all accounts
  const ccTxt = l => { const c = String(l.cost_center || ''); if (c) { const k = c.replace(/^dept:/, ''), x = cen.find(y => y.code === k); return x ? `${x.code} ${ccName(x)}` : k; } return l.project_no ? `${l.project_no} ${pname(l.project_no) || ''}`.trim() : ''; };
  // the other side of each entry: the accounts on the opposite side of the line
  const counters = async rows => { const ids = [...new Set(rows.map(r => r.move_id))].filter(Boolean), by = {};
    for (let i = 0; i < ids.length; i += 100) (await fetchAll(() => S.sb.from('acc_lines').select('id,move_id,account_id,debit,credit').in('move_id', ids.slice(i, i + 100)).order('id'))).forEach(l => (by[l.move_id] = by[l.move_id] || []).push(l));
    rows.forEach(r => { const o = [...new Set((by[r.move_id] || []).filter(l => l.account_id !== r.account_id && (nz(r.debit) ? nz(l.credit) : nz(l.debit)) > 0).map(l => l.account_id))].map(id => ACC.accs.find(a => a.id === id)).filter(Boolean);
      r.ctr = o.slice(0, 3).map(a => `${a.code} ${coaName(a)}`).join(' + ') + (o.length > 3 ? ` +${o.length - 3}` : ''); }); };
  const cols = acc => { const on = glOn(); return GL_COLS().filter(c => on.has(c[0]) && (c[0] !== 'ac' || !acc || acc.is_group)); };
  const run = async () => {
    S._glF = $('#gl-f').value; S._glT = $('#gl-t').value; const me = ++seq;
    if (pick === undefined) { last = null; $('#gl-k').innerHTML = ''; $('#gl-g').innerHTML = `<div class="empty">🔍 ${L('اكتب اسم الحساب أو رقمه عشان تظهر حركته ورصيده', 'Type an account name or number to see its entries and balance')}</div>`; return; }
    const pj = $('#gl-p').value, pt = Number($('#gl-pt').value) || 0, acc = pick, ids = acc ? coaSubtree(acc.id) : null;
    const G = await accLedgerQ(ids, S._glF, S._glT, pj, pt), open = G.open; let run = open;
    const rows = G.rows.map((l, i) => { run = hal(run + nz(l.debit) - nz(l.credit)); const a = ACC.accs.find(x => x.id === l.account_id);
      return { ...l, n: i + 1, run, label: l.label || l.ref || '', doc: l.doc || '', typ: MT[l.move_type] || '', ac: a ? `${a.code} ${coaName(a)}` : '', cc: ccTxt(l), pn: ACC.partners.find(p => p.id === l.partner_id)?.name || '' }; });
    if (glOn().has('ctr')) await counters(rows);
    if (me !== seq || !$('#gl-g')) return;   // a newer search is on its way
    const d = rows.reduce((a, r) => a + nz(r.debit), 0), c = rows.reduce((a, r) => a + nz(r.credit), 0);
    last = { rows, open, acc, d, c, end: open + d - c };
    $('#gl-k').innerHTML = `<div class="kpi"><div class="v num">${money(open)}</div><div class="l">${L('رصيد أول المدة', 'Opening balance')}</div></div><div class="kpi"><div class="v num">${money(d)}</div><div class="l">${L('مدين', 'Debit')}</div></div>
      <div class="kpi"><div class="v num">${money(c)}</div><div class="l">${L('دائن', 'Credit')}</div></div><div class="kpi"><div class="v num">${money(open + d - c)}</div><div class="l">${L('الرصيد آخر المدة', 'Closing balance')}</div></div>`;
    grid($('#gl-g'), { rows, footer: true, filters: true, onRow: r => r.move_id && S.sb.from('acc_moves').select('*').eq('id', r.move_id).single().then(({ data }) => data && editMove(data)),
      cols: cols(acc).map(([key, label]) => ({ key, label, ...(['debit', 'credit'].includes(key) ? { num: true, sum: true } : ['run', 'n'].includes(key) ? { num: true } : {}) })) });
  };
  const go1 = () => run().catch(fail);
  accSearchBox($('#gl-q'), $('#gl-hits'), a => { pick = a; go1(); });
  $('#gl-all').onclick = () => { pick = null; $('#gl-q').value = ''; $('#gl-hits').innerHTML = ''; go1(); };
  $('#gl-q').addEventListener('input', () => { if (!$('#gl-q').value.trim()) { pick = undefined; go1(); } });
  ['gl-f', 'gl-t', 'gl-p', 'gl-pt'].forEach(id => $('#' + id).onchange = go1);
  $('#gl-cb').onclick = () => { const b = $('#gl-cols'); b.style.display = b.style.display === 'none' ? '' : 'none'; };
  $$('[data-gc]').forEach(x => x.onchange = () => { try { localStorage.setItem(glKey(), JSON.stringify($$('[data-gc]').filter(y => y.checked).map(y => y.dataset.gc))); } catch (e) { /* */ } go1(); });
  $('#gl-pdf').onclick = () => { const x = last; if (!x) return toast(L('اختار الحساب الأول', 'Pick an account first'), true); const C = cols(x.acc), num = k => ['debit', 'credit', 'run'].includes(k), lead = C.length - 3;
    printDoc(`<h2 class="doc-t">GENERAL LEDGER — الأستاذ العام</h2><p><b>${x.acc ? esc(x.acc.code + ' — ' + coaName(x.acc)) : L('كل الحسابات', 'All accounts')}</b> — ${esc(S._glF)} → ${esc(S._glT)}</p>
    <table class="qt"><thead><tr>${C.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>
    <tr><td colspan="${C.length - 1}"><b>${L('رصيد أول المدة', 'Opening balance')}</b></td><td class="r">${money(x.open)}</td></tr>
    ${x.rows.map(r => `<tr>${C.map(([k]) => num(k) ? `<td class="r">${k === 'run' || r[k] ? money(r[k]) : ''}</td>` : `<td>${esc(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr class="tot">${lead ? `<td colspan="${lead}" class="r">TOTAL</td>` : ''}<td class="r">${money(x.d || 0)}</td><td class="r">${money(x.c || 0)}</td><td class="r">${money(x.end || 0)}</td></tr></tfoot></table>`, `General ledger ${x.acc ? x.acc.code : 'all'} ${S._glF}_${S._glT}.pdf`); };
  if (pre) { $('#gl-q').value = `${pre.code} — ${coaName(pre)}`; pick = pre; }
  go1();
}

// account ledger from anywhere now opens the general ledger on that account
accLedger = async function (accId) { S._glAcc = accId; go('acc_gl'); };

PAGES.acc_gl = { t: 'الأستاذ العام', ico: '📒', r: () => pageGL(), g: 'acc' };
PAGES.acc_coa.t = 'الدليل المحاسبي';
Object.assign(EN, { 'الأستاذ العام': 'General ledger', 'الدليل المحاسبي': 'Chart of accounts' });
{ const e = Object.entries(PAGES), gl = e.find(([k]) => k === 'acc_gl'); const rest = e.filter(([k]) => k !== 'acc_gl'); for (const k of Object.keys(PAGES)) delete PAGES[k];
  rest.forEach(([k, v]) => { if (k === 'acc_coa') PAGES.acc_gl = gl[1]; PAGES[k] = v; }); }

// ── 2.22: accounting lock date (review item 4) — only the CEO sets it; entries on or before it are closed for everyone but the CEO, and his changes are logged ──
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    const { data } = await S.sb.from('app_settings').select('value').eq('key', 'acc_lock_date').maybeSingle(); const v = typeof data?.value === 'string' ? data.value : '';
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🔒 ${L('تاريخ إقفال الحسابات', 'Accounting lock date')}</h3>
      <p class="muted">${L('أي قيد بتاريخ لحد اليوم ده بيتقفل: محدش يسجل أو يعدّل أو يمسح فيه غير المدير، وأي تعديل من المدير بيتسجل في سجل التعديلات.', 'Entries dated on or before this day are closed: only the CEO can add, change or delete them, and his changes are logged.')}</p>
      <div style="display:flex;gap:8px;align-items:center"><input type="date" id="ld-d" value="${esc(v)}"><button class="btn green" id="ld-ok">${L('حفظ', 'Save')}</button><button class="btn ghost" id="ld-x">${L('شيل القفل', 'Remove')}</button></div></div>`);
    const save = async val => { const { error } = await S.sb.from('app_settings').upsert({ key: 'acc_lock_date', value: val || '' }); if (error) return fail(error); toast(val ? L('الفترة اتقفلت لحد ', 'Closed up to ') + val : L('القفل اتشال', 'Lock removed')); };
    $('#ld-ok').onclick = () => { const d = $('#ld-d').value; if (!d) return toast(L('اختار التاريخ', 'Pick the date'), true); save(d); };
    $('#ld-x').onclick = async () => { if (await confirmBox(L('تشيل قفل الفترة؟', 'Remove the period lock?'))) { $('#ld-d').value = ''; save(''); } }; }; }
