// ======================================================================
//  r21.js — round 24 (2.26), nesting ↔ store ↔ production
//  N30 the detailing nesting uses RAFCO remnants first, then free stock (full sheets / bars), then new material;
//      the used ones are reserved for the project; the PR asks only for what is still missing.
//  N23 a saved nesting shows as it was saved (not recomputed) when the project is chosen; delete it (warning when
//      a PR is linked) or make a new one.
//  N28 cutting from the approved nesting (sheet / bar → its parts are cut), nesting remnants come back through a
//      return (production confirms the sizes, the store receives) instead of entering the stock at nesting time;
//      returns of extra material; a material request above the planned quantity needs a reason and the approval
//      of the production manager and the project manager.
// ======================================================================
const NZ_USE = { rem: true, stk: true, ex: new Set() };
const nzKey = (type, size, thk) => `${type} ${size}${thk ? ' t' + thk : ''}`;
async function nzCandidates(pno) {
  const [rems, stk, runs] = await Promise.all([fetchAll(() => S.sb.from('remnants').select('*').eq('status', 'in_stock')).catch(() => []),
    fetchAll(() => S.sb.from('v_stock').select('*')).catch(() => []), fetchAll(() => S.sb.from('nest_runs').select('id,project_no,result')).catch(() => [])]);
  // stock already reserved by other saved nestings (not yet issued)
  const res = {}; runs.filter(r => r.project_no !== pno && !r.result?.res_done).forEach(r => (r.result?.stock_res || []).forEach(x => { res[x.code] = (res[x.code] || 0) + nz(x.qty); }));
  const free = stk.map(s => ({ ...s, free: Math.floor(nz(s.rafco_balance) - nz(res[s.code])) })).filter(s => s.free > 0 && s.code);
  const plates = rems.filter(r => r.kind === 'plate').map(r => ({ src: 'rem', code: r.code, grade: r.grade || '', thk: Number(r.thk), width_mm: Number(r.width_mm), length_mm: Number(r.length_mm), label: `${r.code} — t${r.thk} ${fmt(r.width_mm)}×${fmt(r.length_mm)}` }))
    .concat(free.filter(s => /plate|sheet/i.test(`${s.type || ''} ${s.descr || ''}`) && nz(s.thk) > 0 && nz(s.size) > 0 && nz(s.length) > 0).flatMap(s => Array.from({ length: Math.min(s.free, 40) }, (_, i) => ({ src: 'stk', code: s.code, grade: s.grade || '', n: i, thk: Number(s.thk), width_mm: nz(s.size) * (nz(s.size) < 20 ? 1000 : 1), length_mm: nz(s.length) * (nz(s.length) < 50 ? 1000 : 1), label: `${s.code} — ${L('ستوك', 'stock')} t${s.thk} ${s.size}×${s.length}` }))));
  const bars = rems.filter(r => r.kind === 'bar').map(r => ({ src: 'rem', code: r.code, key: r.profile_key, length_mm: Number(r.length_mm), label: `${r.code} — ${r.profile_key} L${fmt(r.length_mm)}` }))
    .concat(free.filter(s => s.type && !/plate|sheet/i.test(s.type) && nz(s.length) > 0).flatMap(s => { const pr = profParse(`${s.type}${s.size || ''}`) || profParse(String(s.descr || '').split(' ')[0]);
      return pr ? Array.from({ length: Math.min(s.free, 40) }, (_, i) => ({ src: 'stk', code: s.code, n: i, key: pr.key, length_mm: nz(s.length) * (nz(s.length) < 50 ? 1000 : 1), label: `${s.code} — ${L('ستوك', 'stock')} ${pr.key} L${s.length}` })) : []; }));
  return { plates, bars };
}
// the options + the list on the nesting form
{ const base = nestZipUI; nestZipUI = async function (el) { await base(el);
    const sel = $('#nz-p', el), go = $('#nz-go', el); if (!sel || !go) return;
    go.insertAdjacentHTML('beforebegin', `<div class="card" id="nz-use"><b>♻ ${L('قبل الشراء', 'Before buying')}</b>
      <label class="chk"><input type="checkbox" id="nz-urem" ${NZ_USE.rem ? 'checked' : ''}> ${L('استخدم بواقي المشاريع التانية', 'Use remnants of other projects')}</label>
      <label class="chk"><input type="checkbox" id="nz-ustk" ${NZ_USE.stk ? 'checked' : ''}> ${L('استخدم المخزون الموجود في الستوك', 'Use the stock on hand')}</label>
      <span class="link" id="nz-ulist">${L('اختار القطع', 'Choose pieces')}</span> <span class="muted" id="nz-uinfo"></span></div><div id="nz-saved"></div>`);
    $('#nz-urem', el).onchange = e => { NZ_USE.rem = e.target.checked; };
    $('#nz-ustk', el).onchange = e => { NZ_USE.stk = e.target.checked; };
    let cand = null; const info = async () => { cand = await nzCandidates(sel.value); $('#nz-uinfo', el).textContent = `${L('متاح', 'available')}: ${cand.plates.filter(x => x.src === 'rem').length + cand.bars.filter(x => x.src === 'rem').length} ${L('بواقي', 'remnants')} — ${cand.plates.filter(x => x.src === 'stk').length + cand.bars.filter(x => x.src === 'stk').length} ${L('من الستوك', 'from stock')}`; };
    $('#nz-ulist', el).onclick = async () => { if (!cand) await info(); const all = cand.plates.concat(cand.bars), id = x => x.code + '#' + (x.n || 0);
      const m = modal({ wide: true, title: '♻ ' + L('البواقي والمخزون المتاح للنستنج', 'Remnants and stock for the nesting'), body: `<label class="chk"><input type="checkbox" id="nu-all" checked> ${L('تحديد الكل', 'Select all')}</label><div class="tbl-wrap" style="max-height:420px"><table class="grid"><tbody>
        ${all.map((x, i) => `<tr><td><input type="checkbox" data-u="${i}" ${NZ_USE.ex.has(id(x)) ? '' : 'checked'}></td><td>${x.src === 'rem' ? '♻' : '📦'}</td><td class="ltr">${esc(x.label)}</td></tr>`).join('') || `<tr><td class="muted">${L('مفيش', 'None')}</td></tr>`}</tbody></table></div>`, foot: `<button class="btn green" id="nu-ok">✔</button>` });
      $('#nu-all', m.el).onchange = e => $$('[data-u]', m.el).forEach(c => { c.checked = e.target.checked; });
      $('#nu-ok', m.el).onclick = () => { NZ_USE.ex = new Set($$('[data-u]', m.el).filter(c => !c.checked).map(c => id(all[Number(c.dataset.u)]))); m.close(); }; };
    // the pieces are handed to the nesting right before it runs
    go.addEventListener('click', async () => { if (!sel.value) return; try { if (!cand) await info(); const ok = x => (x.src === 'rem' ? NZ_USE.rem : NZ_USE.stk) && !NZ_USE.ex.has(x.code + '#' + (x.n || 0));
        NZ._prem = cand.plates.filter(ok).map(x => ({ code: x.code, src: x.src, grade: x.grade || '', thk: x.thk, width_mm: x.width_mm, length_mm: x.length_mm })); NZ._brem = cand.bars.filter(ok); } catch (e) { NZ._prem = []; NZ._brem = []; } }, true);
    const showSaved = async () => { const box = $('#nz-saved', el); box.innerHTML = ''; const pno = sel.value; if (!pno) return; cand = null; info().catch(() => {});
      const runs = await fetchAll(() => S.sb.from('nest_runs').select('*').eq('project_no', pno).order('id', { ascending: false })).catch(() => []); if (!runs.length) return;
      const prs = runs.filter(r => r.pr_id).length ? await fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,status').in('id', runs.filter(r => r.pr_id).map(r => r.pr_id))).catch(() => []) : [];
      box.innerHTML = `<div class="card"><b>📐 ${L('النستنج المحفوظ للمشروع', 'Saved nesting of the project')}</b><table class="grid"><thead><tr><th>#</th><th>${L('النوع', 'Kind')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('عمله', 'By')}</th><th>${L('الوزن', 'Weight')}</th><th>PR</th><th></th></tr></thead><tbody>
        ${runs.map(r => { const pr = prs.find(x => x.id === r.pr_id); return `<tr><td class="num">${r.id}</td><td>${r.kind === 'plates' ? '▭ ' + L('بلتات', 'Plates') : '⌶ ' + L('هوت رولد', 'Hot rolled')}</td><td class="num">${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</td><td>${esc(r.created_by_name || '')}</td>
          <td class="num">${fmt(nz(r.total_weight) / 1000, 2)} t</td><td class="ltr">${pr ? esc(pr.pr_no) : '—'}</td><td style="white-space:nowrap">${r.result?.layout_path ? `<button class="btn sm" data-nso="${r.id}">👁 ${L('افتح', 'Open')}</button>` : `<span class="muted">${L('ملخص بس', 'summary only')}</span>`}
          <button class="btn red sm" data-nsd="${r.id}">🗑 ${L('امسح', 'Delete')}</button></td></tr>`; }).join('')}</tbody></table>
        <p class="muted">➕ ${L('لنستنج جديد: كمّل من الفورم تحت واضغط "اقرا الملفات واعمل النستنج".', 'For a new nesting: use the form below.')}</p></div>`;
      $$('[data-nso]', box).forEach(b => b.onclick = () => nestOpenSaved(runs.find(r => r.id === Number(b.dataset.nso)), $('#nz-r', el)));
      $$('[data-nsd]', box).forEach(b => b.onclick = async () => { const r = runs.find(x => x.id === Number(b.dataset.nsd)), pr = prs.find(x => x.id === r.pr_id);
        if (!(await confirmBox(pr ? `⚠ ${L('فيه طلب شراء مربوط بالنستنج ده', 'A purchase request is linked to this nesting')}: ${pr.pr_no} (${pr.status}). ${L('متأكد إنك عايز تمسح النستنج؟', 'Delete the nesting anyway?')}` : L('تمسح النستنج ده؟', 'Delete this nesting?')))) return;
        try { await S.sb.from('remnants').update({ status: 'in_stock', used_project: null, used_nest_id: null, used_at: null }).eq('used_nest_id', r.id).eq('status', 'reserved');
          await S.sb.from('remnants').delete().eq('source_nest_id', r.id).eq('status', 'pending_return');
          if (r.pr_id) await S.sb.from('purchase_requests').update({ nest_id: null }).eq('id', r.pr_id);
          const { error } = await S.sb.from('nest_runs').delete().eq('id', r.id); if (error) throw error;
          await logEvent({ pcode: pno }, 'note', `🗑 ${L('اتمسح النستنج', 'nesting deleted')} #${r.id}${pr ? ' (PR ' + pr.pr_no + ')' : ''} (${myName()})`); toast('✔'); showSaved(); } catch (e) { fail(e); } }); };
    sel.addEventListener('change', showSaved); showSaved(); }; }
// open a saved nesting exactly as saved (from its layout file), read-only
async function nestOpenSaved(r, R) {
  try { R.innerHTML = `<div class="muted">${L('بفتح النستنج المحفوظ…', 'Opening the saved nesting…')}</div>`;
    const j = JSON.parse(await (await fileBlob({ path: r.result.layout_path })).text());
    R.innerHTML = `<div class="msg in">📐 ${L('نستنج محفوظ', 'Saved nesting')} #${r.id} — ${esc(String(r.created_at).slice(0, 10))} — ${esc(r.created_by_name || '')}</div><div id="nso-b"></div>`;
    const B = $('#nso-b', R); if (r.kind === 'plates') showPlateRes(r.project_no, B, j.pres || [], r.settings || NZ.plates); else showBarRes(r.project_no, B, j.bres || [], r.settings || NZ.bars);
    $$('#nr-pr, [data-act="pr"]', B).forEach(x => x.remove());
  } catch (e) { R.innerHTML = ''; fail(e); }
}
// hand the remnants / stock pieces to the nesting itself
{ const base = nestPlates; nestPlates = function (parts, stock, gap, margin, rems) { return base(parts, stock, gap, margin, rems && rems.length ? rems : (NZ._prem || []).map(x => ({ ...x, code: x.src === 'stk' ? x.code + '#' + (x.n || 0) : x.code }))); }; }
{ const base = nestBars; nestBars = function (pieces, stocks, o) { if (!(o.rems && o.rems.length) && NZ._brem?.length) { const key = pieces[0]?.key || o.key; o = { ...o, rems: NZ._brem.filter(x => !key || x.key === key || !x.key).map(x => ({ length_mm: x.length_mm, code: x.src === 'stk' ? x.code + '#' + (x.n || 0) : x.code })) }; } return base(pieces, stocks, o); }; }
// bar groups carry their key so the remnants of the same profile are offered
{ const base = nestFromFiles; nestFromFiles = async function (...a) { const res = await base(...a); S._nzLast = { pno: a[0], res }; return res; }; }

// saving: the layout file, reservations, expected remnants
{ const base = nestDraftPR; nestDraftPR = async function (pno, cat, run, lines) {
    try { const L0 = S._nzLast?.pno === pno ? S._nzLast.res : null; if (L0) await nestAfterSave(pno, cat === 'plates' ? 'plates' : 'profiles', run, L0); } catch (e) { console.warn('nest save', e); }
    return base(pno, cat, run, lines); }; }
async function nestAfterSave(pno, kind, run, res) {
  const lay = kind === 'plates' ? { pres: res.pres } : { bres: res.bres };
  const f = new File([JSON.stringify(lay)], `NEST_${pno}_${run.id}_${kind}.json`, { type: 'application/json' });
  const [path] = await attachFiles(pno, 'detailing', [f], { kind: 'nest' }).catch(() => [null]);
  const usedRem = [], stockRes = {}, fresh = [], cut = [];
  if (kind === 'plates') res.pres.forEach(g => g.sheets.forEach((s, i) => { const c = s.size.rem; if (c) { if (String(c).includes('#')) { const k = c.split('#')[0]; stockRes[k] = (stockRes[k] || 0) + 1; } else usedRem.push(c); }
    const far = Math.max(0, ...s.parts.map(x => x.y + (x.r ? x.p.w : x.p.h))) + nz(NZ.plates.gap), rest = s.size.l - far;
    if (rest > 300) fresh.push({ kind: 'plate', thk: g.t, grade: NZ.plates.grade, width_mm: s.size.w, length_mm: Math.round(rest), weight_kg: Math.round(s.size.w * rest * g.t * 7.85e-6 * 100) / 100, type: 'Plate / Sheet' });
    cut.push({ id: `${g.t}-${i}`, t: g.t, size: `${s.size.w}×${s.size.l}`, rem: c || null, marks: s.parts.map(x => x.p.mark) }); }));
  else res.bres.forEach(r => r.bars.concat(r.rems || []).forEach((b, i) => { const c = b.rem; if (c) { if (String(c).includes('#')) { const k = c.split('#')[0]; stockRes[k] = (stockRes[k] || 0) + 1; } else usedRem.push(c); }
    const rest = Math.round(b.stock - b.used); if (rest > 300) fresh.push({ kind: 'bar', profile_key: r.k, type: r.g.type, size: r.g.size == null ? null : String(r.g.size), thk: r.g.thk ?? null, grade: NZ.bars.grade, length_mm: rest, weight_kg: Math.round(rest / 1000 * nz(r.g.kgm) * 100) / 100 });
    cut.push({ id: `${r.k}-${i}`, k: r.k, size: `L${fmt(b.stock)}`, rem: c || null, marks: b.cuts.map(x => x.mark) }); }));
  const at = new Date().toISOString();
  for (const c of usedRem) await S.sb.from('remnants').update({ status: 'reserved', used_project: pno, used_nest_id: run.id, used_at: at }).eq('code', c).eq('status', 'in_stock');
  // the remnants this nesting leaves: expected back from production after cutting (not in the stock yet)
  if (fresh.length) await S.sb.from('remnants').insert(fresh.map(x => ({ ...x, status: 'pending_return', source_project: pno, source_nest_id: run.id, created_by_name: myName() })));
  await S.sb.from('nest_runs').update({ result: { ...(run.result && !Array.isArray(run.result) ? run.result : { bars: run.result }), layout_path: path, stock_res: Object.entries(stockRes).map(([code, qty]) => ({ code, qty })), rem_used: usedRem, sheets: cut, cut_done: [] } }).eq('id', run.id);
  if (usedRem.length || Object.keys(stockRes).length) toast(`♻ ${usedRem.length} ${L('بواقي', 'remnants')} + ${Object.values(stockRes).reduce((a, x) => a + x, 0)} ${L('من الستوك اتحجزوا للمشروع — طلب الشراء بالناقص بس', 'from stock reserved — the PR has only what is missing')}`);
}

// ---------- N28 A: cutting from the approved nesting ----------
{ const base = fabProject; fabProject = async function (pno, el, kind = 'assembly', ...a) { await base(pno, el, kind, ...a); if (kind !== 'part') return;
    const runs = (await fetchAll(() => S.sb.from('nest_runs').select('*').eq('project_no', pno).order('id')).catch(() => [])).filter(r => r.result?.sheets?.length);
    const B = $('#fw-b', el); if (!B || !runs.length) return;
    const nested = new Set(runs.flatMap(r => r.result.sheets.flatMap(s => s.marks)).map(m => String(m).toLowerCase()));
    B.insertAdjacentHTML('afterbegin', `<div class="card"><b>📐 ${L('اقطع من النستنج المعتمد', 'Cut from the approved nesting')}</b> <label class="chk"><input type="checkbox" id="nzc-hide" checked> ${L('اخفي من السنجل بارت القطع اللي في النستنج', 'Hide the nested parts from the single-part list')}</label>
      ${runs.map(r => `<details ${r === runs[runs.length - 1] ? 'open' : ''}><summary>${r.kind === 'plates' ? '▭ ' + L('بلتات', 'Plates') : '⌶ ' + L('هوت رولد', 'Hot rolled')} #${r.id} — ${(r.result.cut_done || []).length} / ${r.result.sheets.length} ${L('اتقطع', 'cut')}</summary>
        <table class="grid"><thead><tr><th></th><th>${r.kind === 'plates' ? L('اللوح', 'Sheet') : L('العود', 'Bar')}</th><th>${L('المقاس', 'Size')}</th><th>${L('القطع', 'Parts')}</th><th></th></tr></thead><tbody>
        ${r.result.sheets.map(s => { const done = (r.result.cut_done || []).includes(s.id); return `<tr class="${done ? 'done-row' : ''}"><td>${done ? '✔' : `<input type="checkbox" data-nzc="${r.id}|${esc(s.id)}">`}</td><td class="ltr">${esc(s.t ? 't' + s.t : s.k || '')}${s.rem ? ` <span class="pill ret">♻ ${esc(String(s.rem).split('#')[0])}</span>` : ''}</td><td class="ltr">${esc(s.size)}</td>
          <td class="ltr" style="max-width:520px">${esc([...new Set(s.marks)].map(mk => mk + (s.marks.filter(x => x === mk).length > 1 ? '×' + s.marks.filter(x => x === mk).length : '')).join(', '))}</td><td>${done ? `<span class="pill in">${L('اتقطع', 'Cut')}</span>` : ''}</td></tr>`; }).join('')}</tbody></table></details>`).join('')}
      <button class="btn green sm" id="nzc-ok">✔ ${L('اتقطع (اللي متعلّم) — مين قطع', 'Cut (ticked) — who cut')}</button></div>`);
    const hide = () => { const on = $('#nzc-hide', B).checked; $$('tr[data-iid]', B).forEach(tr => { const m = String(tr.dataset.m || '').toLowerCase(); if (nested.has(m)) tr.style.display = on ? 'none' : ''; }); };
    $('#nzc-hide', B).onchange = hide; hide();
    $('#nzc-ok', B).onclick = async () => { const ticks = $$('[data-nzc]:checked', B).map(c => c.dataset.nzc.split('|')); if (!ticks.length) return toast(L('علّم الألواح / العيدان اللي اتقطعت', 'Tick the cut sheets / bars'), true);
      const marks = new Set(); ticks.forEach(([rid, sid]) => runs.find(r => r.id === Number(rid))?.result.sheets.find(s => s.id === sid)?.marks.forEach(m => marks.add(String(m).toLowerCase())));
      // the parts: tick their rows in the part list and use the normal "cut — who and how long" step
      let n = 0; $$('tr[data-iid]', B).forEach(tr => { const c = $('input[data-id]', tr); if (c && marks.has(String(tr.dataset.m || '').toLowerCase())) { c.checked = true; n++; } });
      for (const r of runs) { const mine = ticks.filter(([rid]) => Number(rid) === r.id).map(x => x[1]); if (!mine.length) continue;
        await S.sb.from('nest_runs').update({ result: { ...r.result, cut_done: [...new Set((r.result.cut_done || []).concat(mine))] } }).eq('id', r.id); }
      const bk = $('[data-bk="1"]', B); if (n && bk) bk.click(); else toast(L('اتسجل القطع على النستنج ✔', 'Cut recorded on the nesting ✔')); }; }; }

// ---------- N28 B/C: returns through the store (nesting remnants + leftovers) ----------
async function nestRemReturn(pno) {
  // 2.27: option 1 = the remnants exactly as the nesting left them (one click); option 2 = edit the sizes / scrap (more was wasted)
  const m = modal({ wide: true, title: `♻ ${L('مرتجع بواقي النستنج', 'Return the nesting remnants')}`, body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')}</label>${projSel('rr-p')}</div></div><div id="rr-b"></div>`,
    foot: `<button class="btn green" id="rr-ok" disabled>✔ ${L('رجّعهم بمقاسات النستنج', 'Return them as the nesting sized them')}</button><button class="btn ghost" id="rr-ed" disabled>✏ ${L('هدرنا أكتر — عدّل المقاسات', 'More was wasted — edit the sizes')}</button>` });
  let rs = [], edit = false;
  const draw = async () => { const p = $('#rr-p', m.el).value; rs = p ? await fetchAll(() => S.sb.from('remnants').select('*').eq('source_project', p).eq('status', 'pending_return')).catch(() => []) : [];
    $('#rr-ok', m.el).disabled = $('#rr-ed', m.el).disabled = !rs.length;
    $('#rr-b', m.el).innerHTML = !p ? '' : !rs.length ? `<div class="empty">${L('مفيش بواقي نستنج مستنية رجوع للمشروع ده', 'No nesting remnants waiting for this project')}</div>` : `<p class="muted">${edit ? L('عدّل المقاس الفعلي، أو علّم سكراب. المخزن بيستلم ويوقّع.', 'Edit the real size or mark scrap. The store receives and signs.') : L('دي البواقي اللي النستنج طلّعها بمقاساتها. لو اتقطعت زي النستنج اضغط "رجّعهم بمقاسات النستنج".', 'These are the remnants the nesting left, with their sizes. If the cutting matched the nesting, press the first button.')}</p>
      <table class="grid"><thead><tr><th>${L('النوع', 'Kind')}</th><th>${L('العرض mm', 'Width mm')}</th><th>${L('الطول mm', 'Length mm')}</th>${edit ? `<th>${L('سكراب', 'Scrap')}</th>` : ''}</tr></thead><tbody>
      ${rs.map((r, i) => `<tr><td class="ltr">${r.kind === 'plate' ? 't' + r.thk + ' ' + esc(r.grade || '') : esc(r.profile_key || '')}</td>
        <td>${r.kind === 'plate' ? (edit ? `<input type="number" data-w="${i}" value="${r.width_mm}" style="width:90px">` : `<span class="num">${fmt(r.width_mm)}</span>`) : '—'}</td>
        <td>${edit ? `<input type="number" data-l="${i}" value="${r.length_mm}" style="width:90px">` : `<span class="num">${fmt(r.length_mm)}</span>`}</td>${edit ? `<td><input type="checkbox" data-x="${i}"></td>` : ''}</tr>`).join('')}</tbody></table>`;
    if (edit) { $('#rr-ok', m.el).textContent = '↩ ' + L('ابعت للمخزن بالمقاسات دي', 'Send to the store with these sizes'); $('#rr-ed', m.el).style.display = 'none'; } };
  const sel = $('#rr-p', m.el); if (pno || S._curProj) sel.value = pno || S._curProj; sel.onchange = draw; draw();
  $('#rr-ed', m.el).onclick = () => { edit = true; draw(); };
  $('#rr-ok', m.el).onclick = async () => { if (!rs.length) return; const p = sel.value, sign = await mySign(); if (!sign) return;
    const lines = rs.map((r, i) => { const w = r.kind === 'plate' ? (edit ? nz($(`[data-w="${i}"]`, m.el).value) : nz(r.width_mm)) : null, l = edit ? nz($(`[data-l="${i}"]`, m.el).value) : nz(r.length_mm), scrap = edit && $(`[data-x="${i}"]`, m.el).checked;
      return { rem_id: r.id, kind: r.kind, code: r.code, txt: r.kind === 'plate' ? `Plate t${r.thk} ${r.grade || ''}` : r.profile_key, w, l, scrap, size: scrap ? 'SCRAP' : (w ? `${w}×${l}` : `L${l}`), qty: 1, unit: 'PC', note: edit && (w !== nz(r.width_mm) || l !== nz(r.length_mm)) ? L('اتعدل عن النستنج', 'changed from the nesting') + ` (${r.kind === 'plate' ? fmt(r.width_mm) + '×' : 'L'}${fmt(r.length_mm)})` : '' }; });
    try { const doc_no = await sdNo('ret');
      await S.sb.from('store_docs').insert({ doc_no, kind: 'ret', project_no: p, status: 'wait_store', created_by_name: myName(), s1_by: S.user.id, s1_name: myName(), s1_at: new Date().toISOString(), s1_role: 'prod', data: { sub: 'nest_rem', edited: edit, lines } });
      await notify(['storekeeper'], `♻ ${doc_no} — ${p}: ${L('بواقي نستنج راجعة من الإنتاج — استلمها ووقّع', 'nesting remnants back from production — receive and sign')} (${lines.length})${edit ? ' — ' + L('المقاسات اتعدلت', 'sizes edited') : ''}`, { project_no: p, kind: 'sdoc' });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); refreshInbox(); } catch (e) { fail(e); } };
}
// leftovers: the old direct return becomes a return note the store receives
returnLeftover = async function (r, l, after) {
  const m = modal({ title: `↩ ${L('مرتجع للمخزن', 'Return to the store')} — ${l.code || ''}`, body: `<p class="ltr">${esc(lineTxt(l))}</p><div class="form-grid"><div class="field"><label>${L('العدد', 'Qty')}</label><input type="number" id="rl-q" value="1"></div>
      <div class="field"><label>${L('الطول الجديد m (لو اتقص)', 'New length m (if cut)')}</label><input type="number" step="0.001" id="rl-l" placeholder="${esc(l.length ?? '')}"></div>
      <div class="field span2"><label>${L('السبب / ملاحظات', 'Reason / notes')}</label><input id="rl-n"></div></div>`, foot: `<button class="btn green" id="rl-ok">↩ ${L('ابعت للمخزن', 'Send to the store')}</button>` });
  $('#rl-ok', m.el).onclick = async () => { const q = Number($('#rl-q', m.el).value), nl = Number($('#rl-l', m.el).value) || null; if (!(q > 0)) return; const sign = await mySign(); if (!sign) return;
    const changed = nl && Math.abs(nl - nz(l.length)) > 1e-6, code = changed ? `${l.code || 'MT'}-L${Math.round(nl * 1000)}` : l.code;
    const mv = { mv_date: today(), voucher: 'ارتجاع', project_no: r.project_no, code, descr: (l.descr || '') + (changed ? ` (L=${nl} m)` : ''), type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: changed ? nl : l.length,
      unit_wt: changed && l.unit_wt && l.length ? nz(l.unit_wt) / nz(l.length) * nl : l.unit_wt, qty_in: 0, qty_out: 0, qty_ret: q, store: 'RAFCO ALJUBAIL', note: `${r.mr_no} — ${L('مرتجع من التصنيع', 'returned by fabrication')} ${$('#rl-n', m.el).value.trim()}`.trim() };
    try { const doc_no = await sdNo('ret');
      await S.sb.from('store_docs').insert({ doc_no, kind: 'ret', project_no: r.project_no, ref_table: 'mat_requests', ref_id: r.id, status: 'wait_store', created_by_name: myName(), s1_by: S.user.id, s1_name: myName(), s1_at: new Date().toISOString(), s1_role: 'prod',
        data: { sub: 'leftover', mr_no: r.mr_no, mv, lines: [{ code, txt: lineTxt(l), size: changed ? `L${nl} m` : '', qty: q, unit: l.unit, note: $('#rl-n', m.el).value.trim() }] } });
      await notify(['storekeeper'], `↩ ${doc_no} — ${r.project_no}: ${L('مرتجع من التصنيع — استلمه ووقّع', 'return from fabrication — receive and sign')} ${fmt(q)} × ${code}`, { project_no: r.project_no, kind: 'sdoc' });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); after(); } catch (e) { fail(e); } };
};
async function retReceive(d) {
  if (!d || d.status !== 'wait_store' || !isStore()) return; const sign = await mySign(); if (!sign) return;
  try { const D = d.data || {};
    if (D.sub === 'leftover' && D.mv) { const { error } = await S.sb.from('movements').insert({ ...D.mv, note: (D.mv.note || '') + ' — ' + d.doc_no }); if (error) throw error; }
    if (D.sub === 'nest_rem') for (const x of D.lines || []) await S.sb.from('remnants').update(x.scrap ? { status: 'scrap' } : { status: 'in_stock', length_mm: x.l, ...(x.w ? { width_mm: x.w } : {}) }).eq('id', x.rem_id);
    const done = { status: 'done', s2_by: S.user.id, s2_name: myName(), s2_at: new Date().toISOString(), s2_role: 'store' };
    const { error } = await S.sb.from('store_docs').update(done).eq('id', d.id); if (error) throw error;
    await logEvent({ pcode: d.project_no }, 'note', `↩ ${d.doc_no}: ${L('المخزن استلم المرتجع', 'the store received the return')} (${myName()})`); storeDocArchive({ ...d, ...done });
    toast(L('اتستلم — دخل الستوك ✔', 'Received — in stock ✔')); refreshInbox(); } catch (e) { fail(e); }
}
{ const base = storeDocOpen; storeDocOpen = async function (x) { await base(x); const md = $$('.modal-bg').pop(); const d = typeof x === 'object' ? x : (await S.sb.from('store_docs').select('*').eq('id', x).maybeSingle()).data;
    if (d?.kind === 'ret' && d.status === 'wait_store' && isStore() && md) { const f = $('.modal-f', md) || md; f.insertAdjacentHTML('beforeend', `<button class="btn" id="sd-ret">✔ ${L('استلمت — وقّع', 'Received — sign')}</button>`); $('#sd-ret', md).onclick = async () => { md.remove(); await retReceive(d); }; } }; }
if (typeof NOTICE_GO !== 'undefined') NOTICE_GO.sdoc = 'store_docs'; if (typeof NOTICE_MOD !== 'undefined') NOTICE_MOD.sdoc = 'store';
// the production button for the nesting remnants (fabrication material requests page)
{ const base = pageMatReqs; pageMatReqs = async function (side) { await base(side); const h = $('#page .page-head');
    if (side === 'fab' && isFab() && h && !$('#nrr-btn')) { h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="nrr-btn">♻ ${L('مرتجع بواقي النستنج', 'Return nesting remnants')}</button>`);
      $('#nrr-btn').onclick = () => nestRemReturn(); } }; }

// ---------- N28 D: no issue above the plan without approval ----------
{ const base = newMatReq; newMatReq = async function () { await base(); const md = $$('.modal-bg').pop(); const ok = md && $('#nq-ok', md); if (!ok) return;
    ok.addEventListener('click', async ev => { if (ok.dataset.extra === '1') return;
      const over = $$('[data-c]:checked', md).filter(x => { const q = Number($(`[data-qq="${x.dataset.c}"]`, md).value), def = Number($(`[data-qq="${x.dataset.c}"]`, md).defaultValue); return q > def + 1e-9; });
      if (!over.length) return; ev.stopImmediatePropagation(); ev.preventDefault();
      const why = await prompt2(`⚠ ${over.length} ${L('بند الكمية أكبر من المخطط (النستنج / ليستة الديتيلنج). اكتب السبب — الطلب هيروح لمدير الإنتاج ومدير المشروع يوافقوا', 'lines are above the plan (nesting / detailing list). Write the reason — the request goes to the production manager and the PM for approval')}`, ''); if (!why) return;
      S._mqExtra = why; ok.dataset.extra = '1'; ok.click(); delete ok.dataset.extra; }, true); }; }
// a request created with an extra reason waits for the two approvals before the store can decide it
{ const base = notify; notify = async function (target, msg, o = {}) {
    if (S._mqExtra && o.kind === 'matreq_s' && o.ref) { const why = S._mqExtra; S._mqExtra = null;
      await S.sb.from('mat_requests').update({ note: `⚠ ${L('صرف إضافي', 'Extra issue')}: ${why}`, extra: true, extra_ok_prod: null, extra_ok_pm: null }).eq('id', o.ref);
      return base(['dept:fabrication', 'pm'], `⚠ ${msg} — ${L('صرف إضافي فوق المخطط', 'extra issue above the plan')}: ${why} — ${L('محتاج موافقة مدير الإنتاج ومدير المشروع', 'needs the production manager and PM approval')}`, { ...o, kind: 'matreq_f' }); }
    return base(target, msg, o); }; }
{ const base = openMatReq; openMatReq = async function (id, side) { const { data: r } = await S.sb.from('mat_requests').select('*').eq('id', id).maybeSingle();
    await base(id, side); if (!r?.extra || (r.extra_ok_prod && r.extra_ok_pm)) return; const md = $$('.modal-bg').pop(); if (!md) return;
    const canP = isAdm() || isHead?.('fabrication'), canM = isAdm() || pmRole();
    $('.modal-b', md)?.insertAdjacentHTML('afterbegin', `<div class="msg wait">⚠ ${L('صرف إضافي فوق المخطط', 'Extra issue above the plan')} — ${esc(r.note || '')}<br>${L('مدير الإنتاج', 'Production manager')}: ${r.extra_ok_prod ? '✔ ' + esc(r.extra_ok_prod) : '—'} · ${L('مدير المشروع', 'Project manager')}: ${r.extra_ok_pm ? '✔ ' + esc(r.extra_ok_pm) : '—'}
      ${!r.extra_ok_prod && canP ? `<button class="btn green sm" data-xo="prod">✔ ${L('موافقة مدير الإنتاج', 'Approve (production)')}</button>` : ''}${!r.extra_ok_pm && canM ? `<button class="btn green sm" data-xo="pm">✔ ${L('موافقة مدير المشروع', 'Approve (PM)')}</button>` : ''}</div>`);
    $$('#mq-ap, #mq-miv, #mq-rj, [data-tf]', md).forEach(b => { b.disabled = true; b.title = L('مستني الموافقتين', 'Waiting for the two approvals'); });
    $$('[data-xo]', md).forEach(b => b.onclick = async () => { const k = b.dataset.xo === 'prod' ? 'extra_ok_prod' : 'extra_ok_pm'; const { error } = await S.sb.from('mat_requests').update({ [k]: myName() }).eq('id', id); if (error) return fail(error);
      await notify(['storekeeper'], `✔ ${r.mr_no}: ${b.dataset.xo === 'prod' ? L('مدير الإنتاج وافق على الصرف الإضافي', 'production approved the extra issue') : L('مدير المشروع وافق على الصرف الإضافي', 'the PM approved the extra issue')}`, { project_no: r.project_no, kind: 'matreq_s', ref: id });
      md.remove(); openMatReq(id, side); }); }; }
