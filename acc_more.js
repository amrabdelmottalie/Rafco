/* RAFCO ERP 2.22 — accounting additions (review item 8):
   🏦 bank reconciliation against the bank statement, 🏭 fixed-asset register with the monthly depreciation entry (made as a DRAFT —
   depreciation entries stay manual, the accountant reviews and posts), ⏰ overdue-invoice reminders (server, daily) open the invoice. */
Object.assign(NOTICE_MOD, { acc_overdue: 'acc' });
NOTICE_OPEN.acc_overdue = async n => { const { data } = await S.sb.from('acc_moves').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) { await go('acc_inv'); editMove(data); } };

// ---------- 🏦 bank reconciliation ----------
const BK_HDR = { date: /date|تاريخ/i, descr: /desc|details|narr|بيان|تفاصيل|وصف/i, ref: /ref|مرجع|cheque|شيك/i, debit: /debit|withdraw|مدين|سحب|مسحوب/i, credit: /credit|deposit|دائن|إيداع|ايداع|مودع/i, amount: /amount|مبلغ|القيمة/i };
function bkParse(aoa) {
  const hi = aoa.findIndex(r => r.some(c => BK_HDR.date.test(String(c))) && r.some(c => BK_HDR.debit.test(String(c)) || BK_HDR.credit.test(String(c)) || BK_HDR.amount.test(String(c))));
  if (hi < 0) throw new Error(L('مالقيتش صف العناوين (التاريخ / مدين / دائن أو المبلغ)', 'Header row not found (date / debit / credit or amount)'));
  const H = aoa[hi].map(String), col = k => H.findIndex(h => BK_HDR[k].test(h));
  const c = { date: col('date'), descr: col('descr'), ref: col('ref'), debit: col('debit'), credit: col('credit'), amount: col('amount') };
  const num = v => { const n = Number(String(v ?? '').replace(/[,\s]/g, '').replace(/^\((.*)\)$/, '-$1')); return isFinite(n) ? n : 0; };
  const dt = v => { if (v instanceof Date) return v.toYMD ? v.toYMD() : v.toISOString().slice(0, 10); if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const s = String(v || '').trim(), m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : null; };
  return aoa.slice(hi + 1).map(r => ({ stmt_date: dt(r[c.date]), descr: c.descr >= 0 ? String(r[c.descr] || '').trim() || null : null, ref: c.ref >= 0 ? String(r[c.ref] || '').trim() || null : null,
    amount: c.debit >= 0 || c.credit >= 0 ? Math.round(((c.credit >= 0 ? num(r[c.credit]) : 0) - (c.debit >= 0 ? num(r[c.debit]) : 0)) * 100) / 100 : num(r[c.amount]) }))
    .filter(x => x.stmt_date && x.amount);
}
async function pageBankRec() {
  await accLoad();
  const banks = ACC.accs.filter(a => a.type === 'asset_cash' && !a.is_group && a.active !== false);
  const m0 = today().slice(0, 7) + '-01';
  $('#page').innerHTML = `<div class="page-head"><h1>🏦 ${L('التسوية البنكية', 'Bank reconciliation')}</h1><div class="grow"></div>
      <label class="btn ghost">📥 ${L('استيراد كشف البنك (Excel / CSV)', 'Import bank statement (Excel / CSV)')}<input type="file" id="br-f" accept=".xlsx,.xls,.csv" hidden></label>
      <button class="btn green" id="br-auto">⚡ ${L('مطابقة تلقائية', 'Auto-match')}</button></div>
    <div class="filters"><div style="min-width:280px"><label>${L('حساب البنك', 'Bank account')}</label><select id="br-a">${banks.map(a => `<option value="${a.id}" ${a.id === S._brAcc ? 'selected' : ''}>${esc(a.code)} ${esc(coaName(a))}</option>`).join('')}</select></div>
      <div><label>${L('من', 'From')}</label><input type="date" id="br-fd" value="${S._brF || m0}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="br-td" value="${S._brT || today()}"></div></div>
    <div class="kpis" id="br-k"></div>
    <div class="grid2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div class="card"><h3 class="sec" style="margin-top:0">📄 ${L('كشف البنك', 'Bank statement')}</h3><div id="br-s"></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">📒 ${L('دفاترنا', 'Our books')}</h3><div id="br-l"></div></div></div>`;
  if (!banks.length) return $('#br-k').innerHTML = `<div class="empty">${L('مفيش حساب بنك في الدليل', 'No bank account in the chart')}</div>`;
  let st = [], ls = [], pick = null;
  const load = async () => {
    S._brAcc = Number($('#br-a').value); S._brF = $('#br-fd').value; S._brT = $('#br-td').value;
    const [sl, G, all] = await Promise.all([fetchAll(() => S.sb.from('bank_stmt_lines').select('*').eq('account_id', S._brAcc).gte('stmt_date', S._brF).lte('stmt_date', S._brT).order('stmt_date').order('id')),
      accLedgerQ([S._brAcc], S._brF, S._brT), accBalances(null, S._brT)]);
    st = sl; ls = G.rows; const used = new Set(st.filter(x => x.line_id).map(x => x.line_id));
    // lines matched to statement lines outside the period count as matched too
    const ids = ls.map(l => l.id); if (ids.length) { const o = await fetchAll(() => S.sb.from('bank_stmt_lines').select('line_id').in('line_id', ids)); o.forEach(x => used.add(x.line_id)); }
    ls.forEach(l => { l.amt = Math.round((nz(l.debit) - nz(l.credit)) * 100) / 100; l.matched = used.has(l.id); });
    const b = all[S._brAcc] || { open: 0, d: 0, c: 0 }, book = b.open + b.d - b.c;
    const sIn = st.reduce((a, x) => a + nz(x.amount), 0), uS = st.filter(x => !x.line_id), uL = ls.filter(l => !l.matched);
    $('#br-k').innerHTML = `<div class="kpi"><div class="v num">${money(book)}</div><div class="l">${L('رصيد الدفاتر في', 'Book balance at')} ${esc(S._brT)}</div></div>
      <div class="kpi"><div class="v num">${money(sIn)}</div><div class="l">${L('صافي حركة الكشف في الفترة', 'Statement net movement')}</div></div>
      <div class="kpi"><div class="v num ${uS.length ? 'neg' : ''}">${uS.length} — ${money(uS.reduce((a, x) => a + nz(x.amount), 0))}</div><div class="l">${L('في الكشف ومش في الدفاتر', 'In the statement, not in the books')}</div></div>
      <div class="kpi"><div class="v num ${uL.length ? 'neg' : ''}">${uL.length} — ${money(uL.reduce((a, l) => a + l.amt, 0))}</div><div class="l">${L('في الدفاتر ومش في الكشف', 'In the books, not in the statement')}</div></div>`;
    draw();
  };
  const draw = () => {
    $('#br-s').innerHTML = `<p class="muted" style="margin:0 0 6px">${pick ? '👉 ' + L('دلوقتي دوس على السطر المقابل في دفاترنا', 'Now click the matching line in our books') : L('دوس على سطر مش متطابق عشان تطابقه يدوي', 'Click an unmatched line to match it by hand')}</p>
      <table class="grid"><thead><tr><th>${L('التاريخ', 'Date')}</th><th>${L('البيان', 'Details')}</th><th>${L('المبلغ', 'Amount')}</th><th></th></tr></thead><tbody>
      ${st.map(x => `<tr data-st="${x.id}" style="cursor:pointer;${pick === x.id ? 'background:#fef3c7' : ''}"><td class="num">${esc(x.stmt_date)}</td><td>${esc(x.descr || '')}${x.ref ? ` <span class="muted ltr">${esc(x.ref)}</span>` : ''}</td>
        <td class="num ${x.amount < 0 ? 'neg' : ''}">${money(x.amount)}</td><td>${x.line_id ? `<span class="pill in">✔</span> <span class="link" data-un="${x.id}">✕</span>` : `<span class="pill out">—</span> <span class="link" data-dl="${x.id}" title="${L('مسح السطر', 'Delete the line')}">🗑</span>`}</td></tr>`).join('') || `<tr><td colspan="4" class="empty">${L('استورد كشف البنك', 'Import the bank statement')}</td></tr>`}</tbody></table>`;
    $('#br-l').innerHTML = `<table class="grid"><thead><tr><th>${L('التاريخ', 'Date')}</th><th>${L('القيد', 'Entry')}</th><th>${L('المبلغ', 'Amount')}</th><th></th></tr></thead><tbody>
      ${ls.map(l => `<tr data-ln="${l.id}" style="cursor:pointer"><td class="num">${esc(l.line_date)}</td><td><span class="ltr">${esc(l.doc || '')}</span> ${esc(l.label || l.ref || '')}</td><td class="num ${l.amt < 0 ? 'neg' : ''}">${money(l.amt)}</td>
        <td>${l.matched ? '<span class="pill in">✔</span>' : '<span class="pill out">—</span>'}</td></tr>`).join('') || `<tr><td colspan="4" class="empty">${L('مفيش حركة', 'No movement')}</td></tr>`}</tbody></table>`;
    $$('[data-st]').forEach(r => r.onclick = e => { if (e.target.closest('[data-un],[data-dl]')) return; const x = st.find(y => y.id === Number(r.dataset.st)); if (x.line_id) return; pick = pick === x.id ? null : x.id; draw(); });
    $$('[data-ln]').forEach(r => r.onclick = async () => { const l = ls.find(y => y.id === Number(r.dataset.ln)); if (!pick || l.matched) return; const x = st.find(y => y.id === pick);
      if (Math.abs(x.amount - l.amt) > 0.01 && !(await confirmBox(`${L('المبلغين مختلفين', 'The amounts differ')}: ${money(x.amount)} ≠ ${money(l.amt)} — ${L('تطابقهم برضه؟', 'match anyway?')}`))) return;
      const { error } = await S.sb.from('bank_stmt_lines').update({ line_id: l.id, matched_by_name: myName(), matched_at: new Date().toISOString() }).eq('id', x.id); if (error) return fail(error); pick = null; load(); });
    $$('[data-un]').forEach(a => a.onclick = async () => { await S.sb.from('bank_stmt_lines').update({ line_id: null, matched_by_name: null, matched_at: null }).eq('id', Number(a.dataset.un)); load(); });
    $$('[data-dl]').forEach(a => a.onclick = async () => { if (!(await confirmBox(L('تمسح السطر ده من الكشف؟', 'Delete this statement line?')))) return; await S.sb.from('bank_stmt_lines').delete().eq('id', Number(a.dataset.dl)); load(); });
  };
  ['br-a', 'br-fd', 'br-td'].forEach(id => $('#' + id).onchange = () => load().catch(fail));
  $('#br-f').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { await needXlsx(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true }); const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      const rows = bkParse(aoa); if (!rows.length) throw new Error(L('مفيش سطور', 'No lines'));
      const old = await fetchAll(() => S.sb.from('bank_stmt_lines').select('stmt_date,amount,ref,descr').eq('account_id', S._brAcc));
      const key = x => `${x.stmt_date}|${Number(x.amount).toFixed(2)}|${x.ref || ''}|${x.descr || ''}`, have = new Set(old.map(key)), fresh = rows.filter(x => !have.has(key(x)));
      if (!(await confirmBox(`${L('سطور في الملف', 'Lines in the file')}: ${rows.length}\n${L('جديدة', 'New')}: ${fresh.length} (${L('المتكرر بيتشال', 'duplicates skipped')})\n${L('من', 'From')} ${rows[0].stmt_date} ${L('لـ', 'to')} ${rows[rows.length - 1].stmt_date}`))) return;
      for (let i = 0; i < fresh.length; i += 300) { const { error } = await S.sb.from('bank_stmt_lines').insert(fresh.slice(i, i + 300).map(x => ({ ...x, account_id: S._brAcc, file_name: f.name, created_by_name: myName() }))); if (error) throw error; }
      const ds = rows.map(x => x.stmt_date).sort(); $('#br-fd').value = ds[0]; $('#br-td').value = ds[ds.length - 1]; toast('✔ ' + fresh.length); await load(); } catch (er) { fail(er); } };
  $('#br-auto').onclick = async () => { let n = 0; const free = ls.filter(l => !l.matched);
    for (const x of st.filter(y => !y.line_id)) { const d0 = new Date(x.stmt_date);
      const c = free.filter(l => !l._t && Math.abs(l.amt - nz(x.amount)) < 0.01 && Math.abs(new Date(l.line_date) - d0) <= 5 * 864e5).sort((a, b) => Math.abs(new Date(a.line_date) - d0) - Math.abs(new Date(b.line_date) - d0))[0];
      if (!c) continue; c._t = 1; const { error } = await S.sb.from('bank_stmt_lines').update({ line_id: c.id, matched_by_name: myName() + ' (auto)', matched_at: new Date().toISOString() }).eq('id', x.id); if (!error) n++; }
    toast(`⚡ ${L('اتطابق', 'Matched')} ${n}`); load(); };
  load().catch(fail);
}

// ---------- 🏭 fixed-asset register ----------
const faMonths = (a, upto) => { const s = new Date(a.acq_date), e = new Date(a.disposed_at && a.disposed_at < upto ? a.disposed_at : upto); return Math.max(0, (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth()); };
const faMonthly = a => a.life_months > 0 ? Math.round((nz(a.cost) - nz(a.salvage)) / a.life_months * 100) / 100 : 0;
const faAccum = (a, upto) => Math.min(nz(a.cost) - nz(a.salvage), faMonthly(a) * Math.min(a.life_months, faMonths(a, upto)));
async function pageAssets() {
  await accLoad(); const ccs = (await ccCentres().catch(() => [])).filter(c => c.status === 'active');
  const as = await fetchAll(() => S.sb.from('fixed_assets').select('*').order('code'));
  $('#page').innerHTML = `<div class="page-head"><h1>🏭 ${L('سجل الأصول الثابتة', 'Fixed-asset register')}</h1><div class="grow"></div>
      <button class="btn ghost" id="fa-dep">📉 ${L('قيد إهلاك شهر (مسودة)', 'Monthly depreciation entry (draft)')}</button><button class="btn green" id="fa-new">+ ${L('أصل', 'Asset')}</button></div>
    <p class="muted">${L('الإهلاك قسط ثابت. قيد الشهر بيطلع مسودة يدوي — المحاسب يراجعه ويرحّله.', 'Straight-line. The month entry comes out as a manual draft — the accountant reviews and posts it.')}</p><div id="fa-g"></div>`;
  const now = today();
  grid($('#fa-g'), { rows: as, footer: true, filters: true, onRow: a => faEdit(a, ccs), cols: [{ key: 'code', label: L('الكود', 'Code'), f: a => `<b class="ltr">${esc(a.code || '')}</b>` }, { key: 'name', label: L('الأصل', 'Asset') },
    { key: 'category', label: L('الفئة', 'Category') }, { key: 'acq_date', label: L('تاريخ الشراء', 'Acquired') }, { key: 'cost', label: L('التكلفة', 'Cost'), num: true, sum: true },
    { key: 'life_months', label: L('العمر (شهر)', 'Life (months)'), num: true }, { key: 'm', label: L('إهلاك شهري', 'Monthly'), num: true, sum: true, v: a => a.disposed_at ? 0 : faMonthly(a) },
    { key: 'acc', label: L('مجمع الإهلاك', 'Accumulated'), num: true, sum: true, v: a => faAccum(a, now) }, { key: 'nbv', label: L('القيمة الدفترية', 'Book value'), num: true, sum: true, v: a => nz(a.cost) - faAccum(a, now) },
    { key: 'last_dep_month', label: L('آخر إهلاك', 'Last dep.') }, { key: 'st', label: L('الحالة', 'Status'), f: a => a.disposed_at ? `<span class="pill gray">${L('مستبعد', 'Disposed')} ${esc(a.disposed_at)}</span>` : `<span class="pill in">${L('شغال', 'In use')}</span>` }] });
  $('#fa-new').onclick = () => faEdit(null, ccs);
  $('#fa-dep').onclick = async () => { const mo = await prompt2(L('الشهر (YYYY-MM)', 'Month (YYYY-MM)'), now.slice(0, 7)); if (!mo || !/^\d{4}-\d{2}$/.test(mo)) return;
    const end = new Date(Number(mo.slice(0, 4)), Number(mo.slice(5, 7)), 0).toYMD(), list = as.filter(a => !a.disposed_at && a.acq_date <= end && faMonths(a, end) <= a.life_months && faMonthly(a) > 0 && (a.last_dep_month || '') < mo && a.dep_account_id && a.accum_account_id);
    if (!list.length) return toast(L('مفيش أصول عليها إهلاك للشهر ده (أو ناقص حسابات الإهلاك في الأصل)', 'No assets to depreciate this month (or the asset lacks its depreciation accounts)'), true);
    const lines = []; list.forEach(a => { const v = faMonthly(a); lines.push({ account_id: a.dep_account_id, label: `${L('إهلاك', 'Depreciation')} ${mo} — ${a.code || ''} ${a.name}`, debit: v, credit: 0, cost_center: a.cost_center || null });
      lines.push({ account_id: a.accum_account_id, label: `${L('مجمع إهلاك', 'Accumulated dep.')} ${mo} — ${a.code || ''} ${a.name}`, debit: 0, credit: v }); });
    await S.sb.from('fixed_assets').update({ last_dep_month: mo }).in('id', list.map(a => a.id));
    editMove({ move_type: 'entry', state: 'draft', manual: true, move_date: end, ref: `${L('إهلاك الأصول الثابتة', 'Fixed-asset depreciation')} ${mo}`, lines }, 'entry'); };
}
function faEdit(a, ccs) {
  const accSel = (id, k, pred) => `<select id="fa-${k}"><option value=""></option>${coaReal().filter(x => !x.is_group && x.active !== false && pred(x)).map(x => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(x.code)} ${esc(coaName(x))}</option>`).join('')}</select>`;
  const f = (k, lb, t = 'text', v) => `<div class="field"><label>${lb}</label><input id="fa-${k}" type="${t}" ${t === 'number' ? 'step="0.01"' : ''} value="${esc(v ?? a?.[k] ?? '')}"></div>`;
  const m = modal({ wide: true, title: a ? `${a.code || ''} ${a.name}` : L('أصل جديد', 'New asset'), body: `<div class="form-grid">${f('code', L('الكود', 'Code'))}${f('name', L('اسم الأصل', 'Asset name') + ' *')}${f('category', L('الفئة (معدات، سيارات، أجهزة…)', 'Category (machines, vehicles, IT…)'))}${f('serial', L('رقم السيريال / اللوحة', 'Serial / plate'))}
      ${f('acq_date', L('تاريخ الشراء', 'Acquired') + ' *', 'date', a?.acq_date || today())}${f('cost', L('التكلفة', 'Cost') + ' *', 'number')}${f('salvage', L('القيمة التخريدية', 'Salvage value'), 'number', a?.salvage ?? 0)}${f('life_months', L('العمر الإنتاجي (شهر)', 'Useful life (months)'), 'number', a?.life_months ?? 60)}
      <div class="field"><label>${L('حساب الأصل', 'Asset account')}</label>${accSel(a?.account_id, 'account_id', x => String(x.type).startsWith('asset'))}</div>
      <div class="field"><label>${L('حساب مصروف الإهلاك', 'Depreciation expense account')}</label>${accSel(a?.dep_account_id, 'dep_account_id', x => isExpense(x.type))}</div>
      <div class="field"><label>${L('حساب مجمع الإهلاك', 'Accumulated depreciation account')}</label>${accSel(a?.accum_account_id, 'accum_account_id', x => String(x.type).startsWith('asset'))}</div>
      <div class="field"><label>${L('مركز التكلفة', 'Cost centre')}</label><select id="fa-cc"><option value=""></option>${ccs.map(c => `<option value="dept:${esc(c.code)}" ${a?.cost_center === 'dept:' + c.code ? 'selected' : ''}>${esc(c.code)} ${esc(ccName(c))}</option>`).join('')}</select></div>
      ${f('location', L('المكان', 'Location'))}${f('disposed_at', L('تاريخ الاستبعاد (لو اتباع / اتخرّد)', 'Disposed on (sold / scrapped)'), 'date')}<div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="fa-note" value="${esc(a?.note || '')}"></div></div>`,
    foot: `${a ? `<button class="btn red" id="fa-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="fa-ok">${L('حفظ', 'Save')}</button>` });
  $('#fa-ok', m.el).onclick = async () => { const v = k => $('#fa-' + k, m.el).value.trim();
    const row = { code: v('code') || null, name: v('name'), category: v('category') || null, serial: v('serial') || null, acq_date: v('acq_date'), cost: Number(v('cost')) || 0, salvage: Number(v('salvage')) || 0, life_months: Math.max(1, Number(v('life_months')) || 60),
      account_id: Number(v('account_id')) || null, dep_account_id: Number(v('dep_account_id')) || null, accum_account_id: Number(v('accum_account_id')) || null, cost_center: v('cc') || null, location: v('location') || null, disposed_at: v('disposed_at') || null, note: v('note') || null };
    if (!row.name || !row.acq_date || !(row.cost > 0)) return toast(L('الاسم والتاريخ والتكلفة مطلوبين', 'Name, date and cost are required'), true);
    const { error } = a ? await S.sb.from('fixed_assets').update(row).eq('id', a.id) : await S.sb.from('fixed_assets').insert({ ...row, created_by_name: myName() }); if (error) return fail(error); m.close(); pageAssets(); };
  $('#fa-del', m.el)?.addEventListener('click', async () => { if (!(await confirmBox(L('تمسح الأصل من السجل؟ (القيود اللي اتعملت مش هتتمسح)', 'Delete the asset from the register? (posted entries stay)')))) return; await S.sb.from('fixed_assets').delete().eq('id', a.id); m.close(); pageAssets(); });
}

PAGES.acc_bank = { t: 'التسوية البنكية', ico: '🏦', r: () => pageBankRec(), g: 'acc' };
PAGES.acc_assets = { t: 'الأصول الثابتة', ico: '🏭', r: () => pageAssets(), g: 'acc' };
Object.assign(EN, { 'التسوية البنكية': 'Bank reconciliation', 'الأصول الثابتة': 'Fixed assets' });
