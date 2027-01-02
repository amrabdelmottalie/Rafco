/* RAFCO ERP 2.34 — RAFCO-Frame Office Engine 0.9.13 → 1.0 (N75, docs/ERP_PROMPT_ALL_engine_0.9.13-1.0.md)
   Every part switches on only when GET /health reports the release that added it (rfHas).
   Rates sent to the engine = OUR prices from the estimation pricing sheet (editable here before the run).
   Fabrication outputs (shop drawings, NC, erection drawings, shop lists) stay internal at Estimation. */
'use strict';

// ---------- A1: the new fields (added to the engine's /fields when it does not list them itself) ----------
const RF75_SEC = {
  sys: { ar: 'النظام الإنشائي', en: 'Structural system' },
  add: { ar: 'الإضافات والميزانين', en: 'Attachments & mezzanine' },
  fdn: { ar: 'الأساسات', en: 'Foundations' },
  mem: { ar: 'نوع القطاعات', en: 'Member type' } };
const RF75_F = [
  { key: 'int_col_top', v: '0.9.13', after: 'int_cols', ar: 'رأس العمود الداخلي', en: 'Interior column top', kind: 'l:End plate,Cap plate', default: 'End plate', hint: 'End plate = rigid · Cap plate = rafter continuous, column pinned' },
  { key: 'jack_cols', v: '0.9.17', after: 'int_col_top', ar: 'شيل عمود داخلي (Jack) عند', en: 'Remove interior column (Jack) at', kind: 't', default: '', hint: '4 · 4/C · 4/C, 7/C' },
  { key: 'jack_type', v: '0.9.17', after: 'jack_cols', ar: 'الحامل بدل العمود', en: 'Carrier instead of the column', kind: 'l:Jack beam,Jack truss', default: 'Jack beam' },
  { key: 'crane_support', v: '0.9.14', after: 'crane*', ar: 'سيستم ارتكاز الكرين', en: 'Crane support system', kind: 'l:AUTO,Bracket,Stepped column,Separate crane column,Bracket + knee brace', default: 'AUTO', hint: 'AUTO = the engine designs every system and keeps the lightest' },
  { key: 'cr_class', v: '0.9.14', after: 'crane_support', ar: 'كلاس تشغيل الكرين (CMAA)', en: 'Crane service class (CMAA)', kind: 'l:A,B,C,D,E,F', default: 'C' },
  { key: 'endwall', v: '0.9.13', sec: 'sys', ar: 'نوع الإند وول', en: 'End wall type', kind: 'l:Rigid frame,Post and beam,Expandable', default: 'Rigid frame' },
  { key: 'wall_bracing', v: '0.9.15', sec: 'sys', ar: 'تربيط الحيطة الجانبية', en: 'Side wall bracing', kind: 'l:X-bracing,Portal frame,Portal frame + knee brace', default: 'X-bracing' },
  { key: 'portal_walls', v: '0.9.15', sec: 'sys', ar: 'البورتال في أنهي حيطة', en: 'Portal on which wall', kind: 'l:Both,First grid line,Last grid line', default: 'Both' },
  { key: 'portal_bays', v: '0.9.15', sec: 'sys', ar: 'باكيات البورتال', en: 'Portal bays', kind: 't', default: 'AUTO', hint: 'AUTO أو 2, 6' },
  { key: 'portal_h', v: '0.9.15', sec: 'sys', ar: 'ارتفاع كمرة البورتال', en: 'Portal beam height', unit: 'm', kind: 't', default: 'AUTO', hint: 'AUTO أو 5.5' },
  { key: 'attachments', v: '0.9.18', sec: 'add', ar: 'الإضافات على الحيطان (Attachments)', en: 'Attachments on the walls', kind: 't', default: '', hint: 'canopy L 2-5 w3 h4.5 s1:20; parapet R 1-9 h1.2' },
  { key: 'mezzanine', v: '0.9.19', sec: 'add', ar: 'الميزانين جوه المبنى', en: 'Mezzanine inside the building', kind: 't', default: '', hint: 'mezz +4.5 x0-12 2-5 across deck DL1.0 LL5 frame stair 2-3' },
  { key: 'fdn', v: '0.9.21', sec: 'fdn', ar: 'صمم الأساسات؟', en: 'Design the foundations?', kind: 'l:Yes,No', default: 'Yes' },
  { key: 'fdn_qa', v: '0.9.21', sec: 'fdn', ar: 'قدرة تحمل التربة المسموحة', en: 'Allowable soil bearing', unit: 'kN/m²', kind: 'n', default: 150 },
  { key: 'fdn_depth', v: '0.9.21', sec: 'fdn', ar: 'عمق التأسيس من ±0.00 لأسفل القاعدة', en: 'Founding depth (±0.00 to bottom)', unit: 'm', kind: 'n', default: 1.5 },
  { key: 'fdn_fc', v: '0.9.21', sec: 'fdn', ar: "مقاومة الخرسانة fc'", en: "Concrete strength fc'", unit: 'MPa', kind: 'n', default: 25 },
  { key: 'fdn_fy', v: '0.9.21', sec: 'fdn', ar: 'إجهاد خضوع الحديد fy', en: 'Rebar yield fy', unit: 'MPa', kind: 'n', default: 420 },
  { key: 'fdn_cover', v: '0.9.21', sec: 'fdn', ar: 'الغطاء الخرساني', en: 'Concrete cover', unit: 'mm', kind: 'n', default: 75 },
  { key: 'fdn_ties', v: '0.9.21', sec: 'fdn', ar: 'شدادات بين القواعد', en: 'Tie beams between footings', kind: 'l:Yes,No', default: 'Yes' },
  { key: 'fdn_types', v: '0.9.21', sec: 'fdn', ar: 'توحيد القواعد: عدد النماذج', en: 'Footing types (unify)', kind: 'l:AUTO,1,2,3,4,5', default: 'AUTO' },
  { key: 'member_type', v: '0.9.22', sec: 'mem', ar: 'نوع القطاعات', en: 'Member type', kind: 'l:AUTO,Hot rolled,Built-up', default: 'AUTO', hint: 'AUTO = hot rolled when ≤ 7% heavier than built-up' },
  { key: 'hr_grade', v: '0.9.22', sec: 'mem', ar: 'رتبة حديد الهوت رولد', en: 'Hot rolled steel grade', kind: 't', default: 'A36' },
  { key: 'bu_grade', v: '0.9.22', sec: 'mem', ar: 'رتبة حديد البلت أب', en: 'Built-up steel grade', kind: 't', default: 'A572 Gr.50' }];
const RF75_LBL = {
  'int_col_top|End plate': L('إند بليت (جاسئ)', 'End plate (rigid)'), 'int_col_top|Cap plate': L('كاب بليت (الرافتر مستمر)', 'Cap plate (rafter continuous)'),
  'endwall|Rigid frame': L('فريم جاسئ', 'Rigid frame'), 'endwall|Post and beam': L('بوست آند بيم + تربيط X', 'Post and beam + X-bracing'), 'endwall|Expandable': L('قابل للتوسعة', 'Expandable'),
  'wall_bracing|X-bracing': L('تربيط X (رودز)', 'X-bracing (rods)'), 'wall_bracing|Portal frame': L('بورتال فريم', 'Portal frame'), 'wall_bracing|Portal frame + knee brace': L('بورتال + ني بريس', 'Portal frame + knee brace'),
  'portal_walls|Both': L('الحيطتين', 'Both walls'), 'portal_walls|First grid line': L('أول حيطة (A)', 'First wall (A)'), 'portal_walls|Last grid line': L('آخر حيطة', 'Last wall'),
  'jack_type|Jack beam': L('جاك بيم', 'Jack beam'), 'jack_type|Jack truss': L('جاك ترس', 'Jack truss'),
  'crane_support|AUTO': L('أوتوماتيك (الأخف)', 'AUTO (lightest)'), 'crane_support|Bracket': L('براكيت', 'Bracket'), 'crane_support|Stepped column': L('عمود مدرّج', 'Stepped column'), 'crane_support|Separate crane column': L('عمود كرين منفصل', 'Separate crane column'), 'crane_support|Bracket + knee brace': L('براكيت + ني بريس', 'Bracket + knee brace'),
  'fdn|Yes': L('أيوه', 'Yes'), 'fdn|No': L('لأ', 'No'), 'fdn_ties|Yes': L('أيوه', 'Yes'), 'fdn_ties|No': L('لأ', 'No'), 'fdn_types|AUTO': L('أوتوماتيك (لحد 6)', 'AUTO (up to 6)'),
  'member_type|AUTO': L('أوتوماتيك (الأوفر)', 'AUTO (most economical)'), 'member_type|Hot rolled': L('هوت رولد IPE/HEA/HEB', 'Hot rolled IPE/HEA/HEB'), 'member_type|Built-up': L('بلت أب', 'Built-up') };
Object.assign(RF_OPT_LBL, RF75_LBL);
// keys that belong to each building (sent in options.buildings too) and are geometry for the free model
['int_col_top', 'jack_cols', 'jack_type', 'crane_support', 'endwall', 'wall_bracing', 'portal_walls', 'portal_bays', 'portal_h', 'attachments', 'mezzanine', 'member_type']
  .forEach(k => { if (!RF_BKEYS.includes(k)) RF_BKEYS.push(k); if (k !== 'member_type') RF_GEO.add(k); });

function rf75Inject() {
  if (!Array.isArray(RF_FIELDS)) return;
  RF_FIELDS = RF_FIELDS.filter(f => f.key !== 'rates');   // the price list is ours (panel below), never a text box
  const has = k => RF_FIELDS.some(f => f.key === k);
  for (const d of RF75_F) {
    if (!rfHas(d.v) || has(d.key)) continue;
    const f = { key: d.key, ar: d.ar, en: d.en, kind: d.kind, default: d.default, ...(d.unit ? { unit: d.unit } : {}), ...(d.hint ? { hint: d.hint } : {}), _n75: 1 };
    let at = -1;
    if (d.after === 'crane*') { RF_FIELDS.forEach((x, i) => { if (x.key && rfIsCrane(x.key)) at = i; }); }
    else if (d.after) at = RF_FIELDS.findIndex(x => x.key === d.after);
    if (at >= 0) { RF_FIELDS.splice(at + 1, 0, f); continue; }
    const sec = RF75_SEC[d.sec || 'sys'], tag = d.sec || 'sys';
    let si = RF_FIELDS.findIndex(x => x.section && x._n75 === tag);
    if (si < 0) { RF_FIELDS.push({ section: 1, ar: sec.ar, en: sec.en, _n75: tag }); si = RF_FIELDS.length - 1; }
    let end = si + 1; while (end < RF_FIELDS.length && !RF_FIELDS[end].section) end++;
    RF_FIELDS.splice(end, 0, f);
  }
}

// ---------- visibility of the new fields ----------
{ const base = rfVis; rfVis = function (scope, get) {
    base(scope, get);
    const on = k => String(get(k) || '').trim(), yes = k => /^y/i.test(on(k)), mode = scope.closest?.('.rf')?.dataset.mode;
    $$('.ef[data-k]', scope).forEach(d => { if (d.style.display === 'none') return; const k = d.dataset.k; let show = true;
      if (k === 'int_col_top' || k === 'jack_cols' || k === 'jack_type') show = !!on('int_cols');
      if (k === 'crane_support') show = yes('crane');
      if (/^portal_/.test(k)) show = !!on('wall_bracing') && !/^x/i.test(on('wall_bracing'));
      if (/^fdn_/.test(k)) show = !/^n/i.test(on('fdn'));
      if (k === 'hr_grade') show = !/^built/i.test(on('member_type'));
      if (k === 'bu_grade') show = !/^hot/i.test(on('member_type'));
      if (mode === 'mezz' && !d.closest('.rf-bld') && ((RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k) || /^fdn/.test(k))) show = false;
      if (!show) d.style.display = 'none'; });
    rf75Lists(scope);
  }; }

// ---------- attachments / mezzanine tables (the text stays editable by hand; the table writes a JSON list) ----------
const RF75_TBL = {
  attachments: { title: L('الإضافات على الحيطان', 'Attachments on the walls'), cols: [
    ['type', L('النوع', 'Type'), 'l:canopy,parapet,fascia,leanto', 'canopy'], ['wall', L('الحيطة', 'Wall'), 'l:L,R', 'L'], ['from', L('من خط', 'From line'), 'n', 1], ['to', L('لخط', 'To line'), 'n', ''],
    ['width', L('العرض م', 'Width m'), 't', 'AUTO'], ['height', L('الارتفاع م', 'Height m'), 't', 'AUTO'], ['slope', L('الميل', 'Slope'), 't', 'AUTO']],
    note: L('L = أول حيطة جانبية (خط A) · R = آخر حيطة. العرض: بروز الكانوبي / بعد الفاشيا / عرض اللين تو. الإند وول مش بتاخد إضافات في النسخة دي.', 'L = first side wall (grid A) · R = last side wall. Width: canopy projection / fascia offset / lean-to width. End walls take no attachments in this version.') },
  mezzanine: { title: L('الميزانين جوه المبنى', 'Mezzanine inside the building'), cols: [
    ['level', L('المنسوب م', 'Level m'), 't', '4.0'], ['x_from', L('من م (عرضي)', 'x from m'), 't', '0'], ['x_to', L('لـ م (عرضي)', 'x to m'), 't', 'AUTO'], ['from', L('من خط', 'From line'), 'n', 1], ['to', L('لخط', 'To line'), 'n', ''],
    ['main_dir', L('الكمرات الرئيسية', 'Main beams'), 'l:across,along', 'across'], ['sec_sp', L('مسافة الثانوية م', 'Secondary sp. m'), 't', 'AUTO'], ['col_grid', L('خطوط الأعمدة', 'Column lines'), 't', 'AUTO'],
    ['floor', L('الأرضية', 'Floor'), 'l:deck,grating,chequered', 'deck'], ['DL', 'DL kN/m²', 'n', 1.0], ['LL', 'LL kN/m²', 'n', 5.0], ['support', L('الارتكاز', 'Support'), 'l:AUTO,frame,independent', 'AUTO'], ['stair', L('السلم (خطوط)', 'Stair (lines)'), 't', 'AUTO']],
    note: L('المسافات العرضية من خط الحيطة الجانبية الأولى (A). السلم: خطوط الباكية زي 3-4 أو none.', 'Cross distances from the first side wall (grid A). Stair: the bay lines like 3-4, or none.') } };
const rf75Parse = t => { const s = String(t || '').trim(); if (!s.startsWith('[')) return null; try { const a = JSON.parse(s); return Array.isArray(a) ? a : null; } catch (e) { return null; } };
function rf75Lists(scope) {
  $$('.ef[data-k="attachments"],.ef[data-k="mezzanine"]', scope).forEach(d => {
    const i = $('input', d); if (!i) return;
    let b = $('.rf75-tb', d); if (!b) { d.insertAdjacentHTML('beforeend', `<div class="rf75-row"><span class="link rf75-tb">▦ ${L('جدول', 'Table')}</span> <span class="muted rf75-n"></span></div>`); b = $('.rf75-tb', d);
      b.onclick = () => rf75Table(d.dataset.k, i); i.addEventListener('change', () => rf75Count(d)); }
    rf75Count(d); });
}
function rf75Count(d) { const i = $('input', d), n = $('.rf75-n', d); if (!i || !n) return; const a = rf75Parse(i.value); const t = i.value.trim();
  n.textContent = a ? `${a.length} ${L('صف', 'rows')}` : t ? `${t.split(';').filter(x => x.trim()).length} ${L('صف (نص)', 'rows (text)')}` : L('مفيش', 'none'); }
function rf75TextRows(k, t) {   // the engine's text form → rows (best effort, so the table opens on what the preview sent)
  return String(t || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const w = x.split(/\s+/), r = {};
    if (k === 'attachments') { r.type = w[0]; r.wall = w[1]; const m = (w[2] || '').match(/^(\d+)-(\d+)$/); if (m) { r.from = +m[1]; r.to = +m[2]; }
      w.slice(3).forEach(p => { const q = p.match(/^([whs])(.+)$/i); if (q) r[{ w: 'width', h: 'height', s: 'slope' }[q[1].toLowerCase()]] = q[2]; }); }
    else { w.slice(1).forEach(p => { let q;
      if ((q = p.match(/^\+([\d.]+)$/))) r.level = q[1]; else if ((q = p.match(/^x([\d.]+)-([\d.]+)$/i))) { r.x_from = q[1]; r.x_to = q[2]; }
      else if ((q = p.match(/^(\d+)-(\d+)$/)) && r.from == null) { r.from = +q[1]; r.to = +q[2]; } else if (/^(across|along)$/i.test(p)) r.main_dir = p.toLowerCase();
      else if (/^(deck|grating|chequered)$/i.test(p)) r.floor = p.toLowerCase(); else if ((q = p.match(/^DL([\d.]+)$/i))) r.DL = +q[1]; else if ((q = p.match(/^LL([\d.]+)$/i))) r.LL = +q[1];
      else if (/^(frame|independent|auto)$/i.test(p)) r.support = /auto/i.test(p) ? 'AUTO' : p.toLowerCase(); });
      const st = x.match(/stair\s+(\S+)/i); if (st) r.stair = st[1]; }
    return r; });
}
// A floor length or a stair place that was set freely in the 3D preview (RAFCO-Frame 1.0.11.3). The length wins
// over the lines, and the place of the stair counts only while "stair" is AUTO or empty. 0 and false are values
const RF75_FREE = { from: ['y_from', 'y_to'], to: ['y_from', 'y_to'], stair: ['stair_x', 'stair_y', 'stair_rot', 'stair_mirror'] }, rf75Set = v => String(v ?? '').trim() !== '', rf75Auto = r => /^(auto)?$/i.test(String(r.stair ?? '').trim());
const rf75Free = rows => rows.map((r, i) => { const m = v => `<bdi dir="ltr">${rf75Set(v) ? esc(v) : '—'}</bdi>`, l = RF75_FREE.from.some(c => rf75Set(r[c])), s = rf75Auto(r) && ['stair_x', 'stair_y'].some(c => rf75Set(r[c]));
  return l || s ? `<div>${L('صف', 'Row')} ${i + 1}: ${[l ? `${L('الطول من', 'the length is from')} ${m(r.y_from)} ${L('لـ', 'to')} ${m(r.y_to)} ${L('م، زي ما اتحدد في المعاينة 3D، مش من الخطوط. لو غيّرت "من خط" أو "لخط" هيرجع على الخطوط', 'm, as set in the 3D preview, not by the lines. Changing "From line" or "To line" puts it back on the lines')}` : '', s ? `${L('السلم مكانه من المعاينة 3D', 'the stair stands where the 3D preview put it')} (x ${m(r.stair_x)}، y ${m(r.stair_y)}). ${L('لو غيّرت خانة السلم هيرجع مكانه أوتوماتيك', 'Changing the stair box takes that place away')}` : ''].filter(Boolean).join('. ')}.</div>` : ''; }).join('');
// RAFCO-Frame before 1.0.11.3 passes over all of these without a word: the floor goes back to the lines and the stair to its automatic place
const RF75_FREE_MIN = '1.0.11.3', rf75Old = (v, min = RF75_FREE_MIN) => { const n = x => { const p = String(x || '0').split('.').map(y => parseInt(y, 10) || 0); return [0, 1, 2, 3].map(i => p[i] || 0); }, a = n(v), b = n(min), i = [0, 1, 2, 3].find(k => a[k] !== b[k]); return i !== undefined && a[i] < b[i]; };
const rf75IsFree = r => !!r && typeof r === 'object' && (RF75_FREE.from.some(c => rf75Set(r[c])) || (!/^(none|no|0)$/i.test(String(r.stair ?? '').trim()) && (/^side$/i.test(String(r.stair_type ?? '').trim()) || ['stair_riser', 'stair_going'].some(c => rf75Set(r[c])) || (rf75Auto(r) && (['stair_x', 'stair_y', 'stair_rot'].some(c => rf75Set(r[c])) || /^(true|yes|1)$/i.test(String(r.stair_mirror ?? '').trim()))))));
const rf75HasFree = (fields, buildings) => [fields, ...(Array.isArray(buildings) ? buildings : [])].some(b => (Array.isArray(b?.mezzanine) ? b.mezzanine : rf75Parse(b?.mezzanine) || []).some(rf75IsFree));
const rf75OldText = v => L(`المبنى ده فيه ميزانين أو سلم متحدد بحرية في المعاينة 3D، ونسخة RAFCO-Frame ${v || 'دي'} ما بتقراش ده وبترجّعه لمكانه الأوتوماتيك. حدّث RAFCO-Frame لنسخة ${RF75_FREE_MIN} أو أحدث وصمّم تاني.`, `This building has a mezzanine or a stair that was set freely in the 3D preview. RAFCO-Frame ${v || 'of this PC'} does not read that and puts it back in its automatic place. Update RAFCO-Frame to ${RF75_FREE_MIN} or later and design again.`);
function rf75Table(k, input) {
  const T = RF75_TBL[k]; let rows = rf75Parse(input.value) || rf75TextRows(k, input.value);
  const ro = input.disabled;
  const cell = (c, v, ri) => { const [key, , kind] = c; const val = v ?? '';
    if (kind.startsWith('l:')) { const o = kind.slice(2).split(','); return `<select data-c="${key}" data-r="${ri}" ${ro ? 'disabled' : ''}>${o.concat(val !== '' && !o.includes(String(val)) ? [String(val)] : []).map(x => `<option ${String(x) === String(val) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`; }
    return `<input data-c="${key}" data-r="${ri}" class="${kind === 'n' ? 'num' : 'ltr'}" style="width:74px" value="${esc(val)}" ${ro ? 'disabled' : ''}>`; };
  const m = modal({ wide: true, title: `▦ ${T.title}`, body: `<div class="muted">${T.note}</div><div class="tbl-wrap" style="margin-top:6px"><table class="erows" id="rf75-t"></table></div><div class="msg info" id="rf75-free" style="display:none"></div>
      ${ro ? '' : `<button class="btn ghost sm" id="rf75-add" style="margin-top:6px">➕ ${L('صف', 'Row')}</button>`}`,
    foot: ro ? '' : `<button class="btn" data-ok>${L('تمام', 'OK')}</button><button class="btn ghost" data-no>${L('إلغاء', 'Cancel')}</button>` });
  const free = () => { const h = k === 'mezzanine' ? rf75Free(rows) : '', b = $('#rf75-free', m.el); b.innerHTML = h; b.style.display = h ? '' : 'none'; };
  const draw = () => { free(); $('#rf75-t', m.el).innerHTML = `<thead><tr><th>#</th>${T.cols.map(c => `<th>${esc(c[1])}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map((r, ri) => `<tr><td>${ri + 1}</td>${T.cols.map(c => `<td>${cell(c, r[c[0]], ri)}</td>`).join('')}<td>${ro ? '' : `<span class="link neg" data-x="${ri}">✕</span>`}</td></tr>`).join('') || `<tr><td colspan="${T.cols.length + 2}" class="muted">${L('مفيش صفوف', 'No rows')}</td></tr>`}</tbody>`;
    $$('[data-c]', m.el).forEach(x => x.onchange = () => { const v = x.value.trim(); rows[+x.dataset.r][x.dataset.c] = x.classList.contains('num') && v !== '' && isFinite(+v) ? +v : v; if (k === 'mezzanine' && RF75_FREE[x.dataset.c]) { for (const c of RF75_FREE[x.dataset.c]) delete rows[+x.dataset.r][c]; free(); } });
    $$('[data-x]', m.el).forEach(x => x.onclick = () => { rows.splice(+x.dataset.x, 1); draw(); }); };
  draw();
  if (ro) return;
  $('#rf75-add', m.el).onclick = () => { rows.push(Object.fromEntries(T.cols.map(c => [c[0], c[3]]).filter(([, v]) => v !== ''))); draw(); };
  $('[data-no]', m.el).onclick = () => m.close();
  $('[data-ok]', m.el).onclick = () => { const clean = rows.map(r => Object.fromEntries(Object.entries(r).filter(([, v]) => String(v ?? '').trim() !== '')));
    input.value = clean.length ? JSON.stringify(clean) : ''; input.dispatchEvent(new Event('change', { bubbles: true })); m.close(); };
}
// JSON lists typed into the boxes go to the engine as real lists (main building and every extra building)
const rf75Lists2Arr = o => { if (!o || typeof o !== 'object') return o; for (const k of ['attachments', 'mezzanine']) { const a = rf75Parse(o[k]); if (a) o[k] = a; } return o; };
{ const base = rfPostRaw; rfPostRaw = function (p, body) {
    if (body && (p === '/jobs' || p === '/preview')) { rf75Lists2Arr(body.fields); (body.options?.buildings || []).forEach(rf75Lists2Arr); }
    return base(p, body); }; }

// ---------- rates: our prices from the estimation pricing sheet ----------
const RF75_RK = [['bu', L('بلت أب (توريد + تصنيع + برايمر)', 'Built-up (supply + fab + primer)'), 'SAR/t'], ['hr', L('هوت رولد', 'Hot rolled'), 'SAR/t'], ['cf', L('بيرلين وجيرت', 'Purlins & girts'), 'SAR/t'],
  ['rod', L('رودز وزوايا وصغيرة', 'Rods, angles, small items'), 'SAR/t'], ['conn', L('الوصلات (بليتات ومسامير)', 'Connections (plates, bolts)'), 'SAR/t'], ['erect', L('التركيب (0 = على العميل)', 'Erection (0 = by client)'), 'SAR/t'],
  ['trans', L('النقل (0 = داخل السعر)', 'Transport (0 = included)'), 'SAR/t'], ['sandwich', L('ساندويتش بانل', 'Sandwich panel'), 'SAR/m²'], ['single', L('صاج سنجل', 'Single skin'), 'SAR/m²'], ['deck', L('ميتال ديك', 'Metal deck'), 'SAR/m²'],
  ['conc', L('خرسانة الأساسات', 'Foundation concrete'), 'SAR/m³'], ['rebar', L('حديد التسليح', 'Reinforcement'), 'SAR/t'], ['markup', L('هامش زيادة', 'Markup'), '%'], ['vat', L('الضريبة', 'VAT'), '%']];
function rf75SheetRates(eng) {
  if (!eng) return {};
  const g = a => { const v = Number(eng.get('PRICING', a)); return isFinite(v) ? v : 0; }, r0 = v => Math.round(v);
  const k = (1 + g('Q22')) * (1 + g('Q23') * 1.25) * (1 + g('D59')), sc = g('B12');
  const unit = r => k * (g('B' + r) * (1 + sc) + g('F' + r) * g('G37') + g('I' + r));
  const priced = g('D51') > 0, out = {};
  // priced estimation: the sheet's own selling rates (paint, transport, overhead, profit, commission inside); else the item prices of the sheet
  out.bu = r0(priced ? g('D51') : unit(38)); out.hr = r0(priced ? g('D51') : unit(37)); out.rod = r0(priced ? g('D51') : unit(37));
  out.cf = r0(priced ? g('D51') : unit(42)); out.conn = r0(priced ? g('D51') : k * g('B39') * 1.03);
  const er = String(eng.get('PRICING', 'B6') ?? '').trim();
  out.erect = /^n/i.test(er) ? 0 : r0(priced && g('D54') > 0 ? g('D54') : k * (/not/i.test(String(eng.get('PRICING', 'V36') || '')) ? g('I9') : g('I8')));
  out.trans = 0;
  const clad = g('D53') || g('D52'), cladU = g('B46') || g('B45');
  if (clad > 0) out.sandwich = r0(clad); else if (cladU > 0) out.sandwich = r0(cladU * k);
  if (g('D55') > 0) out.deck = r0(g('D55')); else if (g('B47') > 0) out.deck = r0(g('B47') * k);
  out.markup = 0; out.vat = 15;
  Object.keys(out).forEach(x => { if (!isFinite(out[x])) delete out[x]; });
  return out;
}
function rf75Rates(ctx) { const R = ctx?.est?.().inputs?._rframe || {}; return { ...rf75SheetRates(ctx?.eng), ...(R.rates_over || {}) }; }
{ const base = rfFields; rfFields = function (box) {
    const out = base(box);
    if (rfHas('0.9.26')) { const ctx = box?.closest?.('.rf')?._ctx; if (ctx) { const r = rf75Rates(ctx); if (Object.keys(r).length) out.rates = r; } }
    return out; }; }
function rf75RatesPanel(box, ctx, ro) {
  const R = () => ctx.est().inputs?._rframe || {}, sheet = rf75SheetRates(ctx.eng);
  const draw = () => { const ov = R().rates_over || {}, cur = { ...sheet, ...ov };
    return `<div class="panel wide rf75-rates"><h4>💰 ${L('أسعارنا اللي هتتبعت للمحرك (BOQ والتسعير)', 'Our rates sent to the engine (BOQ & pricing)')}</h4>
      <div class="muted">${L('من شيت التسعير بتاع الاستيميشن دي (لو اتسعّرت: نفس سعر الطن والمتر اللي في النتيجة، شامل الدهان والنقل والمصاريف والربح والعمولة؛ لو لسه: أسعار البنود في الشيت). تقدر تعدّل أي رقم للتشغيلة دي، و ↺ يرجّعه لرقم الشيت. اللي فاضي المحرك بيحط رقمه الافتراضي.', 'From this estimation\'s pricing sheet (priced: the same per-ton / per-m² prices as the result, incl. painting, transport, overhead, profit and commission; not yet: the sheet item prices). Edit any figure for this run; ↺ returns the sheet figure. Empty = the engine default.')}</div>
      <div class="efs">${RF75_RK.map(([kk, lab, u]) => `<div class="ef"><label>${esc(lab)} <span class="muted ltr">${u}</span></label><input class="num ${ov[kk] != null ? 'ed' : ''}" data-rt="${kk}" value="${esc(cur[kk] ?? '')}" ${ro ? 'disabled' : ''}>${ov[kk] != null && !ro ? ` <span class="link" data-rtx="${kk}" title="${esc(L('رجّع رقم الشيت', 'Back to the sheet figure'))}">↺</span>` : ''}</div>`).join('')}</div></div>`; };
  const host = document.createElement('div'); host.className = 'rf75-rhost'; host.innerHTML = draw();
  const wire = () => { $$('[data-rt]', host).forEach(i => i.onchange = () => { const cur = ctx.est(), R0 = cur.inputs?._rframe || {}, ov = { ...(R0.rates_over || {}) }, v = i.value.trim();
      if (v === '' || Number(v) === sheet[i.dataset.rt]) delete ov[i.dataset.rt]; else if (isFinite(+v)) ov[i.dataset.rt] = +v; else return toast(L('رقم بس', 'Numbers only'), true);
      cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R0, rates_over: ov } }; if (cur.status !== 'approved') ctx.markDirty(); host.innerHTML = draw(); wire(); });
    $$('[data-rtx]', host).forEach(x => x.onclick = () => { const cur = ctx.est(), R0 = cur.inputs?._rframe || {}, ov = { ...(R0.rates_over || {}) }; delete ov[x.dataset.rtx];
      cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R0, rates_over: ov } }; if (cur.status !== 'approved') ctx.markDirty(); host.innerHTML = draw(); wire(); }); };
  wire(); return host;
}

// ---------- A2: request options ----------
let RF75_ONCE = null;
{ const base = rfExtraOpt; rfExtraOpt = function (box) {
    const o = base(box), root = box?.closest?.('.rf'), ctx = root?._ctx, R = ctx?.est?.().inputs?._rframe || {};
    if (rfHas('0.9.16') && Array.isArray(R.openings) && R.openings.length) o.openings = R.openings;
    if (rfHas('0.9.26')) o.pricing = true;
    if (rfHas('0.9.27')) o.ifc = !!$('#rf-ifc', box)?.checked;
    if (rfHas('1.0')) o.shop = !!$('#rf-shop', box)?.checked;
    if (RF75_ONCE) { Object.assign(o, RF75_ONCE); RF75_ONCE = null; }
    return o; }; }
const rf75Save = (ctx, patch) => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), ...patch } }; if (cur.status !== 'approved') ctx.markDirty(); };

// ---------- the form: fields, checkboxes, buttons, mezzanine type, rates ----------
const RF75_MZ = [['level', L('منسوب ظهر الحديد', 'Top of steel level'), 'm', 'n', 4.5], ['x', L('المحاور بالعرض', 'Grid across'), 'm', 't', '3@6'], ['y', L('المحاور بالطول', 'Grid along'), 'm', 't', '4@6'],
  ['floor', L('الأرضية', 'Floor'), '', 'l:deck,grating,chequered', 'deck'], ['main_dir', L('اتجاه الكمرات الرئيسية', 'Main beams direction'), '', 'l:across,along', 'across'], ['sec_sp', L('مسافة الكمرات الثانوية', 'Secondary beam spacing'), 'm', 't', 'AUTO'],
  ['DL', L('أحمال ميتة إضافية', 'Extra dead load'), 'kN/m²', 'n', 1.0], ['LL', L('حمل حي', 'Live load'), 'kN/m²', 'n', 5.0], ['stair', L('باكية السلم (بالطول) أو none', 'Stair bay (along) or none'), '', 't', 1], ['where', L('المكان', 'Where'), '', 'l:inside,outside', 'inside']];
const RF75_MZL = { 'floor|deck': L('ديك + خرسانة', 'Deck + concrete'), 'floor|grating': L('جريتنج', 'Grating'), 'floor|chequered': L('شيكر بليت', 'Chequered plate'), 'main_dir|across': L('بالعرض', 'Across'), 'main_dir|along': L('بالطول', 'Along'), 'where|inside': L('جوه مبنى موجود', 'Inside an existing building'), 'where|outside': L('برة لوحده', 'Standalone outside') };
function rf75MezzPanel(R, ro) {
  const M = { ...Object.fromEntries(RF75_MZ.map(x => [x[0], x[4]])), ...(R.mezz || {}) };
  return `<div class="panel wide" id="rf75-mz"><h4>🪜 ${L('ميزانين (مبنى لوحده)', 'Mezzanine (own building)')}</h4>
    <div class="muted">${L('بلاتفورم حديد جوه مبنى موجود (مش مربوط بيه) أو لوحده برة. أبعاد المبنى مش مطلوبة — المحاور زي 3@6 أو 6,6,7.5 (مسافات 1.5–15 م).', 'A steel platform inside an existing building (not tied to it) or standalone outside. No building dimensions — grids like 3@6 or 6,6,7.5 (spacings 1.5–15 m).')}</div>
    <div class="efs">${RF75_MZ.map(([k, lab, u, kind]) => { const v = M[k] ?? '';
      const ctl = kind.startsWith('l:') ? `<select data-mz="${k}" ${ro ? 'disabled' : ''}>${kind.slice(2).split(',').map(o => `<option value="${o}" ${String(o) === String(v) ? 'selected' : ''}>${esc(RF75_MZL[k + '|' + o] || o)}</option>`).join('')}</select>` : `<input data-mz="${k}" class="${kind === 'n' ? 'num' : 'ltr'}" value="${esc(v)}" ${ro ? 'disabled' : ''}>`;
      return `<div class="ef"><label>${esc(lab)}${u ? ` <span class="muted ltr">${u}</span>` : ''}</label>${ctl}</div>`; }).join('')}</div></div>`;
}
const rf75MezzVals = box => { const o = {}; $$('[data-mz]', box).forEach(i => { const v = i.value.trim(); if (v === '') return; o[i.dataset.mz] = i.classList.contains('num') && isFinite(+v) ? +v : v; }); return o; };
function rf75Mode(box) {
  const root = box.closest('.rf'), mz = root.dataset.mode === 'mezz';
  $$('.rf-mode [data-md]', box).forEach(c => c.classList.toggle('on', c.dataset.md === root.dataset.mode || (c.dataset.md === 'frame' && !['free', 'mezz'].includes(root.dataset.mode))));
  const p = $('#rf75-mz', box); if (p) p.style.display = mz ? '' : 'none';
  $$('#rf-blds,#rf-free', box).forEach(x => { x.style.display = mz ? 'none' : ''; });
  $$('.panels > .panel', box).forEach(pn => { if (!mz) { if (pn.dataset.mzh) { pn.style.display = ''; delete pn.dataset.mzh; } return; }
    const ks = $$('[data-rf]', pn).map(i => i.dataset.rf); if (ks.length && ks.every(k => (RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k) || /^fdn/.test(k))) { pn.style.display = 'none'; pn.dataset.mzh = 1; } });
  $$('#rf75-opt,#rf75-alt', box).forEach(b => { b.disabled = mz || root.dataset.mode === 'free'; });
  const g = k => $(`[data-rf="${k}"]`, box)?.value; rfVis(box, g);
}
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    if (RF_NEW) rf75Inject();
    base(box, ctx, R, ro);
    if (!RF_NEW) return;
    const root = box.closest('.rf'); if (root) root._ctx = ctx;
    // option captions for injected lists
    $$('select[data-rf],select[data-rfb]', box).forEach(s => { const k = s.dataset.rf || s.dataset.rfb; [...s.options].forEach(o => { const t = RF75_LBL[k + '|' + o.value]; if (t) { if (!o.hasAttribute('value')) o.setAttribute('value', o.value); o.textContent = t; } }); });
    // mezzanine building type (0.9.25)
    if (rfHas('0.9.25')) {
      const fc = $('.rf-mode [data-md="free"]', box);
      if (fc) fc.insertAdjacentHTML('afterend', `<span class="chip" data-md="mezz">🪜 ${L('ميزانين (مبنى لوحده)', 'Mezzanine (own building)')}</span>`);
      const pan = $('.panels', box); if (pan) pan.insertAdjacentHTML('beforebegin', rf75MezzPanel(R, ro));
      $$('[data-mz]', box).forEach(i => i.addEventListener('change', () => { rf75Save(ctx, { mezz: rf75MezzVals(box) }); }));
      $$('.rf-mode [data-md]', box).forEach(c => c.addEventListener('click', () => { root.dataset.mode = c.dataset.md; R.mode = c.dataset.md; if (c.dataset.md === 'mezz') rf75Save(ctx, { mode: 'mezz', mezz: rf75MezzVals(box) }); rf75Mode(box); }));
    }
    // checkboxes IFC / fabrication
    const cn = $('#rf-std', box)?.closest('label') || $('#rf-m3', box)?.closest('label') || $('#rf-cn', box)?.closest('label'); const O = R.opts || {};
    let h = '';
    if (rfHas('0.9.27')) h += `<label><input type="checkbox" id="rf-ifc" ${O.ifc ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${L('موديل IFC (BIM)', 'IFC model (BIM)')}</label>`;
    if (rfHas('1.0')) h += `<label title="${esc(L('ورش درو + ملفات NC (DSTV) + لوحات التركيب + قوايم القص — داخلي عند الاستيميشن', 'Shop drawings + NC (DSTV) + erection drawings + shop lists — internal at Estimation'))}"><input type="checkbox" id="rf-shop" ${O.shop ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${L('ورش درو + NC + لوحات تركيب (تصنيع)', 'Shop drawings + NC + erection (fabrication)')}</label>`;
    if (cn && h) cn.insertAdjacentHTML('afterend', h);
    $$('#rf-ifc,#rf-shop', box).forEach(c => c.addEventListener('change', () => { const R0 = ctx.est().inputs?._rframe || {}; rf75Save(ctx, { opts: { ...(R0.opts || {}), ifc: !!$('#rf-ifc', box)?.checked, shop: !!$('#rf-shop', box)?.checked } }); }));
    // buttons: optimise (0.9.20) and alternatives (0.9.26)
    const go = $('#rf-go', box);
    if (go && !ro) {
      let bh = '';
      if (rfHas('0.9.20')) bh += `<button class="btn ghost" id="rf75-opt" title="${esc(L('بيصمم كذا بديل (مسافات وبحور) ويرتبهم بالوزن — بياخد كام دقيقة', 'Designs several alternatives (spacings, spans) and ranks them by weight — takes a few minutes'))}">🔎 ${L('دوّر على أوفر حل', 'Find the most economical')}</button>`;
      if (rfHas('0.9.26')) bh += `<button class="btn ghost" id="rf75-alt" title="${esc(L('بيصمم كل بديل حقيقي ويسعّره بنفس أسعارنا — حوالي 30 ثانية للبديل', 'Designs and prices every real alternative with our rates — about 30 s each'))}">⚖ ${L('قارن البدائل بالسعر', 'Compare alternatives by price')}</button>`;
      if (bh) go.insertAdjacentHTML('beforebegin', bh);
      const one = () => !$$('.rf-bld', box).length && !['free', 'mezz'].includes(root.dataset.mode);
      const sp = $('#rf75-opt', box); if (sp) sp.onclick = () => { if (!one()) return toast(L('البحث عن أوفر حل لمبنى واحد بس', 'The search works on one building only'), true); RF75_ONCE = { optimize: true, drawings: false, calcnote: false }; $('#rf-go', box).click(); };
      const al = $('#rf75-alt', box); if (al) al.onclick = () => { if (!one()) return toast(L('مقارنة البدائل لمبنى واحد بس', 'Alternatives work on one building only'), true); RF75_ONCE = { alternatives: true }; $('#rf-go', box).click(); };
    }
    // rates panel
    if (rfHas('0.9.26')) { const pan = $('.panels', box); if (pan) pan.after(rf75RatesPanel(box, ctx, ro)); }
    // the mezzanine type has its own request (no building, no /preview check)
    if (go && !ro) go.addEventListener('click', async e => {
      if (root.dataset.mode !== 'mezz') return;
      e.stopImmediatePropagation(); e.preventDefault(); RF75_ONCE = null;
      const fields = rfFields(box); Object.keys(fields).forEach(k => { if ((RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k) || /^fdn/.test(k)) delete fields[k]; });
      const mezz = rf75MezzVals(box), msg = $('#rf-run', root);
      const opt = { mezz, drawings: $('#rf-dw', box)?.checked !== false, calcnote: $('#rf-cn', box)?.checked !== false, ...(typeof rfExtraOpt === 'function' ? rfExtraOpt(box) : {}) };
      delete opt.openings; delete opt.buildings;
      const b = e.currentTarget; b.disabled = true; const res = await rfPostRaw('/jobs', { fields, options: opt }).catch(x => ({ ok: false, j: { error: x.message } })); b.disabled = false;
      if (!res.ok || !res.j.id) { msg.innerHTML = `<div class="ai-box neg">⚠ ${esc(res.j.error || L('المحرك رجّع خطأ', 'The engine returned an error'))}</div>`; return; }
      rf75Save(ctx, { fields, mode: 'mezz', mezz, job: res.j.id, at: new Date().toISOString() });
      rfPoll(root, ctx, res.j.id);
    }, true);
    rf75Mode(box);
  }; }

// ---------- openings: kept from the 3D preview and sent with every design job ----------
function rfOpeningsKeep(d) { const ctx = $('.rf')?._ctx; if (ctx?.ed) rf75Save(ctx, { openings: d.openings.map(x => ({ ...x, open: x.type === 'open' ? true : !!x.open })) }); }
window.addEventListener('message', ev => { const d = ev.data || {}; if (d.type !== 'rafco-frame-fields' || !Array.isArray(d.openings) || $$('#rf-pv').some(f => f.contentWindow === ev.source)) return;      // the 3D preview hands over its own (rfPreviewOpen)
  let o = ''; try { o = new URL(RF_URL()).origin; } catch (e) { /* */ } if (o && ev.origin !== o) return;
  rfOpeningsKeep(d); });
{ const base = rfPreviewOpen; rfPreviewOpen = function (buildings, openings, on, x) {
    if (!openings && !x?.ai) { const R = $('.rf')?._ctx?.est?.().inputs?._rframe; if (Array.isArray(R?.openings) && R.openings.length) openings = R.openings; }
    return base(buildings, openings, on, x); }; }

// ---------- A4: file kinds ----------
Object.assign(RF_KIND, {
  calcnote_client: L('الكالكوليشن نوت — نسخة العميل (للكوتيشن)', 'Calculation note — client copy (quotation)'),
  fdn_drawings: L('رسومات الأساسات', 'Foundation drawings'), fdn_calcnote: L('كالكوليشن نوت الأساسات', 'Foundation calculation note'),
  boq: L('جدول الكميات والتسعير (BOQ)', 'BOQ and pricing'), ifc: L('موديل IFC (BIM)', 'IFC model (BIM)'),
  shop_drawings: L('ورش درو (تصنيع — داخلي)', 'Shop drawings (fabrication — internal)'), erection_drawings: L('لوحات التركيب (داخلي)', 'Erection drawings (internal)'),
  nc: L('ملفات NC (DSTV) — داخلي', 'NC files (DSTV) — internal'), shop_lists: L('قوايم التصنيع والقص — داخلي', 'Shop lists — internal') });
const RF75_CLIENT = new Set(['drawings_client', 'calcnote_client']);
// files from the engine open in the ERP viewers (IFC → 3D, DXF → CAD)
{ const base = viewerBytes; viewerBytes = async function (row, onProg) { if (row && row._bytes) return row._bytes; return base(row, onProg); }; }
async function rf75Open(jobId, f, pcode) {
  try { const b = await rfBlob(jobId, f.name); const u8 = new Uint8Array(await b.arrayBuffer()); const row = { name: f.name, _bytes: u8, pcode };
    if (/\.ifc$/i.test(f.name)) await ifcView(row, { pno: pcode }); else await cadView(row, { pno: pcode }); } catch (e) { fail(e); }
}

// ---------- A3: result cards ----------
// the lines are only those that the floor touches; its real length is "extent", or the first and last of y, in m from the first line
const rf75Extent = i => { const y = Array.isArray(i.y) && i.y.length > 1 && i.y.every(v => typeof v === 'number') ? i.y : null, t = i.extent || (i.lines && y ? `${y[0].toFixed(2)} TO ${y[y.length - 1].toFixed(2)} m FROM GL 1` : ''); return typeof t === 'string' && t ? `<div class="muted">${esc(t)}</div>` : ''; };
const rf75T = (h, rows) => `<div class="tbl-wrap"><table class="erows"><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${h.length}" class="muted">—</td></tr>`}</tbody></table></div>`;
const rf75W = ws => (ws || []).length ? `<ul class="rf75-warn">${ws.map(w => `<li>⚠ ${esc(w)}</li>`).join('')}</ul>` : '';
const rf75Ur = u => `<span style="${nz(u) > 1 ? 'color:#c00;font-weight:bold' : ''}">${u == null ? '' : fmt(u, 3)}</span>`;
const rf75Card = (ico, t, inner) => `<div class="panel wide rf75-card"><h4>${ico} ${t}</h4>${inner}</div>`;
function rf75Cards(res, R) {
  const s = res.summary || {}, out = [];
  const cs = s.crane_support; if (cs && (cs.cmp || []).length) out.push(rf75Card('🏗', L('سيستم ارتكاز الكرين', 'Crane support system') + ` — <b>${esc(cs.name || cs.system || '')}</b>${cs.auto ? ` <span class="pill">AUTO</span>` : ''}`,
    `<div class="rf75-tiles">${cs.cmp.map(c => `<div class="rf75-tile ${c.chosen ? 'on' : ''}"><b>${esc(c.name || c.system)}</b>${c.chosen ? ` <span class="pill in">${L('المختار', 'Chosen')}</span>` : ''}<div>${L('الفريم', 'Frame')}: ${fmt(c.frame_kg)} kg</div><div>${L('الركائز', 'Supports')}: ${fmt(c.sup_kg)} kg</div><div><b>${L('الإجمالي للفريم', 'Total per frame')}: ${fmt(c.total)} kg</b></div></div>`).join('')}</div>
     ${cs.desc ? `<div class="muted ltr">${esc(cs.desc)}</div>` : ''}<div class="muted">${L('تقدر تختار سيستم تاني من خانة "سيستم ارتكاز الكرين" وتصمّم تاني.', 'Pick another system in "Crane support system" and design again.')}</div>`));
  const wb = s.wall_bracing; if (wb && wb.system && wb.system !== 'x') out.push(rf75Card('🧱', L('تربيط الحيطة الجانبية', 'Side wall bracing') + ` — ${esc(wb.name || '')}`,
    rf75T([L('الحيطان', 'Walls'), L('الباكيات', 'Bays'), L('الارتفاع م', 'Height m'), L('القطاع', 'Section'), L('ني بريس', 'Knee'), 'UR', 'kg'], [`<tr><td>${[wb.walls?.first ? L('الأولى', 'first') : '', wb.walls?.last ? L('الأخيرة', 'last') : ''].filter(Boolean).join(' + ')}</td><td class="ltr">${esc((wb.bays || []).join(', '))}</td><td class="num">${fmt(wb.h, 2)}</td><td class="ltr">${esc(wb.section || '')}</td><td class="ltr">${esc(wb.knee || '—')}</td><td class="num">${rf75Ur(wb.ur)}</td><td class="num">${fmt(wb.kg)}</td></tr>`])));
  const op = s.openings; if (op) out.push(rf75Card('🚪', L('الفتحات والإغلاق', 'Openings & enclosure'),
    `<div>${L('الإغلاق', 'Enclosure')}: <b>${esc(op.enclosure === 'partially' ? L('مقفول جزئياً (Partially enclosed)', 'Partially enclosed') : L('مقفول (Enclosed)', 'Enclosed'))}</b> · GCpi = <b class="ltr">${esc(op.GCpi ?? '')}</b>${op.windward_wall ? ` · ${L('حيطة الرياح', 'Windward wall')}: ${esc(op.windward_wall)}` : ''} · ${L('وزن الفريمنج', 'Framing weight')}: <b>${fmt(op.kg)} kg</b></div>
     ${op.auto ? `<div class="msg wait">${L('اتغيّر لـ Partially enclosed أوتوماتيك بسبب الفتحات', 'Changed to Partially enclosed automatically because of the openings')}</div>` : ''}
     ${rf75T([L('الرمز', 'Tag'), L('الحيطة', 'Wall'), L('النوع', 'Type'), L('عرض × ارتفاع', 'W × H'), 'Jamb', 'Header', 'Sill', 'UR'], (op.items || []).map(i => `<tr><td>${esc(i.tag)}</td><td>${esc(i.wall)}</td><td>${esc({ door: L('باب صاج', 'Sheet door'), rollup: L('رول أب', 'Roll-up'), win: L('شباك / لوفر', 'Window / louvre'), open: L('فتحة من غير باب', 'Open') }[i.type] || i.type)}</td><td class="ltr">${fmt(i.w, 2)} × ${fmt(i.h, 2)}</td><td class="ltr">${esc(i.jamb || '')}</td><td class="ltr">${esc(i.header || '')}</td><td class="ltr">${esc(i.sill || '')}</td><td class="num">${rf75Ur(i.ur)}</td></tr>`))}${rf75W(op.warnings)}`));
  const jk = s.jack; if (jk) out.push(rf75Card('⇆', L('الجاك', 'Jack beams') + ` — ${jk.type === 'truss' ? 'Jack truss' : 'Jack beam'}`,
    rf75T([L('الرمز', 'Tag'), L('على خط', 'On grid'), L('بين الخطوط', 'Between lines'), L('الأعمدة المشالة', 'Columns removed'), L('البحر م', 'Span m'), L('القطاع', 'Section'), 'UR', 'kg', 'Pmax'], (jk.beams || []).map(b => `<tr><td>${esc(b.tag)}</td><td>${esc(b.grid)}</td><td class="ltr">${esc(Array.isArray(b.lines) ? b.lines.join('–') : b.lines || '')}</td><td class="ltr">${esc((b.removed || []).join(', '))}</td><td class="num">${fmt(b.L, 2)}</td><td class="ltr">${esc(b.section || '')}</td><td class="num">${rf75Ur(b.ur)}</td><td class="num">${fmt(b.kg)}</td><td class="num">${fmt(b.Pmax, 1)}</td></tr>`)) + rf75W(jk.warnings)));
  const at = s.attachments; if (at) out.push(rf75Card('🏠', L('الإضافات', 'Attachments'),
    rf75T([L('الرمز', 'Tag'), L('النوع', 'Type'), L('الحيطة', 'Wall'), L('الخطوط', 'Lines'), L('المقاس', 'Size'), L('القطاع', 'Section'), 'UR', 'kg'], (at.items || []).map(i => `<tr><td>${esc(i.tag)}</td><td>${esc(i.type)}</td><td>${esc(i.wall)}</td><td class="ltr">${esc(Array.isArray(i.lines) ? i.lines.join('–') : i.lines || '')}</td><td class="ltr">${i.width != null ? fmt(i.width, 2) : '—'} × ${fmt(i.height, 2)}${i.slope ? ` · ${esc(i.slope)}` : ''}</td><td class="ltr">${esc(i.section || '')}</td><td class="num">${rf75Ur(i.ur)}</td><td class="num">${fmt(i.kg)}</td></tr>`)) + rf75W(at.warnings)));
  const mz = s.mezzanine; const mzi = mz ? (Array.isArray(mz.items) ? mz.items : [mz]) : [];
  if (mz) out.push(rf75Card('🪜', L('الميزانين', 'Mezzanine') + (res.mezz ? ` — ${esc(mz.where === 'outside' ? L('برة لوحده', 'standalone outside') : L('جوه مبنى موجود', 'inside an existing building'))}` : ''),
    rf75T([L('الرمز', 'Tag'), L('المنسوب', 'Level'), L('الخطوط / المحاور', 'Lines / grid'), 'm²', L('الأرضية', 'Floor'), L('الرئيسية', 'Main'), L('الثانوية', 'Secondary'), L('العمود', 'Column'), 'UR', 'kg', 'Hz'],
      mzi.map(i => `<tr><td>${esc(i.tag || 'MZ1')}</td><td class="num">${fmt(i.level, 2)}</td><td class="ltr">${esc(Array.isArray(i.lines) ? i.lines.join('–') : i.lines || [i.x, i.y].filter(Boolean).join(' / '))}${rf75Extent(i)}</td><td class="num">${fmt(i.area, 1)}</td><td>${esc(i.floor || '')}</td><td class="ltr">${esc(i.main || '')}</td><td class="ltr">${esc(i.secondary || '')}</td><td class="ltr">${esc(i.column || '')}</td><td class="num">${rf75Ur(i.ur)}</td><td class="num">${fmt(i.kg)}</td><td class="num">${i.fn == null ? '—' : fmt(i.fn, 1)}</td></tr>`))
    + ((mz.connections || []).length ? rf75T([L('الوصلة', 'Connection'), 'UR'], mz.connections.map(c => `<tr><td class="ltr">${esc(c.name)}</td><td class="num">${rf75Ur(c.ur)}</td></tr>`)) : '') + rf75W(mz.warnings)));
  const fd = (res.buildings || []).some(b => b.foundations) ? res.buildings.filter(b => b.foundations).map((b, i) => ({ name: b.name || b.zone || `${L('مبنى', 'Building')} ${i + 1}`, f: b.foundations })) : s.foundations ? [{ name: '', f: s.foundations }] : [];
  fd.forEach(({ name, f }) => { const q = f.quantities || {};
    out.push(rf75Card('🧱', L('الأساسات', 'Foundations') + (name ? ` — ${esc(name)}` : '') + ` <span class="muted ltr">qa ${fmt(f.qa)} kN/m² · ${fmt(f.depth, 2)} m · fc' ${fmt(f.fc)} · fy ${fmt(f.fy)}</span>`,
      rf75T([L('النموذج', 'Type'), L('العدد', 'No.'), 'L × B × h', L('تحت X', 'Bottom X'), L('تحت Y', 'Bottom Y'), L('فوق', 'Top'), L('الرقبة', 'Pedestal'), 'UR soil', 'UR conc.', 'm³'],
        (f.types || []).map(t => `<tr><td>${esc(t.mark)}</td><td class="num">${fmt(t.count)}</td><td class="ltr">${fmt(t.L, 2)} × ${fmt(t.B, 2)} × ${fmt(t.h, 2)}</td><td class="ltr">${esc(t.bottom_x || '')}</td><td class="ltr">${esc(t.bottom_y || '')}</td><td class="ltr">${esc(t.top || '—')}</td><td class="ltr">${esc(t.pedestal || '')}</td><td class="num">${rf75Ur(t.ur_soil)}</td><td class="num">${rf75Ur(t.ur_concrete)}</td><td class="num">${fmt(t.concrete_m3, 2)}</td></tr>`))
      + ((f.tie_beams || []).length ? rf75T([L('الشداد', 'Tie beam'), L('الاتجاه', 'Direction'), L('القطاع', 'Section'), L('الحديد', 'Bars'), L('الكانات', 'Links'), L('العدد', 'No.')], f.tie_beams.map(t => `<tr><td>${esc(t.mark)}</td><td>${esc(t.kind === 'along' ? L('بالطول', 'Along') : L('بالعرض', 'Across'))}</td><td class="ltr">${esc(t.section)}</td><td class="ltr">${esc(t.bars)}</td><td class="ltr">${esc(t.links)}</td><td class="num">${fmt(t.count)}</td></tr>`)) : '')
      + `<div class="rf75-qs"><span>${L('خرسانة', 'Concrete')}: <b>${fmt(q.concrete_m3, 1)} m³</b></span><span>${L('حديد صافي', 'Rebar net')}: <b>${fmt(q.rebar_kg)} kg</b></span><span>${L('حديد للطلب', 'Rebar to order')}: <b>${fmt(q.rebar_order_kg)} kg</b></span><span>${L('نظافة', 'Blinding')}: ${fmt(q.blinding_m3, 1)} m³</span><span>${L('حفر', 'Excavation')}: ${fmt(q.excavation_m3, 1)} m³</span></div>`
      + ((f.cutting_list || []).length ? `<details><summary>${L('قايمة قص السيخ 12 م', '12 m bar cutting list')}</summary>${rf75T(['Ø', L('قطع', 'Pieces'), L('أسياخ 12 م', '12 m bars'), L('هالك', 'Waste'), 'kg'], f.cutting_list.map(c => `<tr><td>T${esc(c.dia)}</td><td class="num">${fmt(c.pieces)}</td><td class="num">${fmt(c.bars_12m)}</td><td class="num">${fmt(c.waste_pct, 1)}%</td><td class="num">${fmt(c.kg)}</td></tr>`))}</details>` : '') + rf75W(f.warnings))); });
  if (s.member_type && (s.member_choice || []).length) out.push(rf75Card('🔧', L('نوع القطاعات', 'Member type') + ` — ${esc({ auto: L('أوتوماتيك', 'AUTO'), hot: L('هوت رولد', 'Hot rolled'), built: L('بلت أب', 'Built-up') }[s.member_type] || s.member_type)}`,
    rf75T([L('العضو', 'Member'), L('المجموعة', 'Group'), L('المختار', 'Chosen'), L('هوت رولد kg', 'Hot rolled kg'), L('بلت أب kg', 'Built-up kg')], s.member_choice.map(c => `<tr><td>${esc(c.kind)}</td><td>${esc(c.group)}</td><td><b>${esc(c.type)}</b></td><td class="num">${fmt(c.kg_hot)}</td><td class="num">${fmt(c.kg_built)}</td></tr>`))));
  const pr = res.pricing; if (pr) { const groups = {}; (pr.lines || []).forEach(l => { (groups[l.group] = groups[l.group] || []).push(l); });
    out.push(rf75Card('💰', L('التسعير (BOQ) من المحرك', 'Pricing (BOQ) from the engine'),
      `${!(pr.rates_given || []).length ? `<div class="msg neg">⚠ ${L('المحرك سعّر بأسعاره الافتراضية — مفيش أسعار اتبعتت', 'The engine priced with its default rates — no rates were sent')}</div>` : (pr.rates_given.length < RF75_RK.length ? `<div class="muted">${L('أسعار افتراضية للبنود دي', 'Default rates for')}: ${esc(RF75_RK.map(x => x[0]).filter(k => !pr.rates_given.includes(k)).join(', '))}</div>` : '')}
       <div class="rf75-qs"><span>${L('الإجمالي بدون الضريبة', 'Total excl. VAT')}: <b>${fmt(pr.total_excl_vat)} ${esc(pr.currency || 'SAR')}</b></span><span>${L('سعر المتر', 'Price per m²')}: <b>${fmt(pr.price_per_m2, 1)}</b></span><span>${L('طن الحديد', 'Steel t')}: <b>${fmt(pr.steel_t, 2)}</b></span><span>${L('شامل الضريبة', 'Incl. VAT')}: ${fmt(pr.total)}</span></div>
       <details ${Object.keys(groups).length <= 3 ? 'open' : ''}><summary>${L('جدول الكميات', 'BOQ')} — ${(pr.lines || []).length} ${L('بند', 'lines')}</summary>
       ${rf75T([L('المجموعة', 'Group'), L('البند', 'Item'), L('القطاع', 'Section'), L('الكمية', 'Qty'), L('الوحدة', 'Unit'), L('السعر', 'Rate'), L('المبلغ', 'Amount')], (pr.lines || []).map(l => `<tr><td>${esc(l.group)}</td><td class="ltr">${esc(l.item)}</td><td class="ltr">${esc(l.section || '')}</td><td class="num">${fmt(l.qty, 2)}</td><td>${esc(l.unit || '')}</td><td class="num">${fmt(l.rate)}${(pr.rates_given || []).includes(l.rate_key) ? '' : ' <span class="muted">default</span>'}</td><td class="num">${fmt(l.amount)}</td></tr>`)
         .concat([`<tr><td colspan="6">${L('الإجمالي الفرعي', 'Subtotal')}</td><td class="num">${fmt(pr.subtotal)}</td></tr>`, `<tr><td colspan="6">${L('هامش', 'Markup')}</td><td class="num">${fmt(pr.markup)}</td></tr>`, `<tr><td colspan="6"><b>${L('بدون الضريبة', 'Excl. VAT')}</b></td><td class="num"><b>${fmt(pr.total_excl_vat)}</b></td></tr>`, `<tr><td colspan="6">VAT</td><td class="num">${fmt(pr.vat)}</td></tr>`, `<tr><td colspan="6"><b>${L('الإجمالي', 'Total')}</b></td><td class="num"><b>${fmt(pr.total)}</b></td></tr>`]))}</details>
       ${pr.note ? `<div class="muted ltr">${esc(pr.note)}</div>` : ''}<div class="muted">${L('ده تسعير المحرك للمراجعة والمقارنة — سعر الكوتيشن بيفضل من تاب التسعير بعد "حط الأوزان في التسعير".', 'This is the engine\'s pricing for review and comparison — the quotation price still comes from the Pricing tab after "Apply to pricing".')}</div>`)); }
  const al = res.alternatives; if (al && (al.rows || []).length) out.push(rf75Card('⚖', L('البدائل بالسعر', 'Alternatives by price') + (al.seconds ? ` <span class="muted">${fmt(al.seconds)} s</span>` : ''),
    (al.rows.some(r => r.field === 'bays') && rf75CraneOld(res, R) ? rf75CraneWarn(false) : '') + rf75T([L('البديل', 'Alternative'), 'kg', L('طن', 't'), L('السعر', 'Price'), L('الفرق', 'Difference'), 'UR', ''], (al.current ? [`<tr class="rf75-cur"><td><b>${L('الحالي', 'Current')}</b></td><td class="num">${fmt(al.current.total_kg)}</td><td class="num">${fmt(al.current.steel_t, 2)}</td><td class="num">${fmt(al.current.price)}</td><td></td><td class="num">${rf75Ur(al.current.ur)}</td><td></td></tr>`] : [])
      .concat(al.rows.map((r, i) => `<tr class="${r.best ? 'rf75-best' : ''}"><td class="ltr">${esc(r.label)}${r.best ? ` <span class="pill in">${L('الأوفر', 'Best')}</span>` : ''}${r.ok === false ? ` <span class="pill">${L('راجع', 'Review')}</span>` : ''}</td><td class="num">${fmt(r.total_kg)}</td><td class="num">${fmt(r.steel_t, 2)}</td><td class="num">${fmt(r.price)}</td><td class="num" style="color:${nz(r.diff_price) < 0 ? '#16a34a' : '#c00'}">${fmt(r.diff_price)} (${fmt(r.diff_pct, 1)}%)</td><td class="num">${rf75Ur(r.ur)}</td><td>${r.current ? '' : `<button class="btn sm" data-alt="${i}">${L('طبّق', 'Apply')}</button>`}</td></tr>`)))
    + (al.note ? `<div class="muted ltr">${esc(al.note)}</div>` : '')));
  const ot = res.optimisation; if (ot && (ot.variants || []).length) { const mx = Math.max(...ot.variants.map(v => nz(v.total_kg)), 1);
    out.push(rf75Card('🔎', L('أوفر حل — البدائل بالوزن', 'Most economical — alternatives by weight') + (ot.seconds ? ` <span class="muted">${fmt(ot.seconds)} s</span>` : ''),
      (rf75CraneOld(res, R) ? rf75CraneWarn(true) : '') + `<div class="rf75-bars">${ot.variants.map(v => `<div class="rf75-bar ${v.current ? 'cur' : ''} ${v.best ? 'best' : ''}"><span class="ltr">${esc(v.label)}</span><i style="width:${Math.max(2, nz(v.total_kg) / mx * 100)}%"></i><b>${fmt(v.total_kg)} kg</b></div>`).join('')}</div>`
      + rf75T([L('البديل', 'Alternative'), L('المسافات', 'Spacing'), L('البحور', 'Spans'), 'kg', 'kg/m²', L('الفرق', 'Difference'), L('الحالة', 'Status'), ''], ot.variants.map((v, i) => `<tr class="${v.current ? 'rf75-cur' : v.best ? 'rf75-best' : ''}"><td class="ltr">${esc(v.label)}${v.current ? ` <span class="pill">${L('الحالي', 'Current')}</span>` : ''}${v.best ? ` <span class="pill in">${L('الأوفر', 'Best')}</span>` : ''}</td><td class="ltr">${esc(v.spacing ?? (v.bays || []).join(', '))}</td><td class="num">${esc(v.spans ?? '')}</td><td class="num">${fmt(v.total_kg)}</td><td class="num">${fmt(v.kg_m2, 1)}</td><td class="num">${v.current ? '' : `${fmt(v.diff_kg)} (${fmt(v.diff_pct, 1)}%)`}</td><td>${v.ok === false ? `<span class="pill">${L('راجع', 'Review')}</span>` : '✔'}</td><td>${v.current ? '' : `<button class="btn sm" data-opt="${i}">${L('طبّق', 'Apply')}</button>`}</td></tr>`))
      + ((ot.notes || []).length ? `<ul class="muted ltr">${ot.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '') + `<div class="muted">${L('البدائل اللي فيها أعمدة داخلية بتغيّر استخدام المبنى والأساسات — القرار ليك.', 'Alternatives with interior columns change the use of the building and the foundations — your call.')}</div>`)); }
  const sh = res.shop; if (sh) out.push(rf75Card('🏭', L('التصنيع (داخلي عند الاستيميشن)', 'Fabrication (internal at Estimation)') + (sh.seconds ? ` <span class="muted">${fmt(sh.seconds)} s</span>` : ''),
    `<div class="rf75-qs"><span>${L('أسمبليز', 'Assemblies')}: <b>${fmt((sh.assemblies || []).length)}</b></span><span>${L('بارتس', 'Parts')}: <b>${fmt(Array.isArray(sh.parts) ? sh.parts.length : sh.parts)}</b></span><span>${L('بليتات', 'Plates')}: <b>${fmt(sh.plates_kg)} kg</b></span><span>${L('مسامير', 'Bolts')}: <b>${fmt((sh.bolts || []).reduce((a, b) => a + nz(b.qty), 0))}</b></span></div>
     <details><summary>${L('الأسمبليز', 'Assemblies')}</summary>${rf75T([L('المارك', 'Mark'), L('النوع', 'Type'), L('العدد', 'Qty'), 'kg', L('الطول mm', 'Length mm')], (sh.assemblies || []).map(a => `<tr><td class="ltr"><b>${esc(a.mark)}</b></td><td>${esc(a.type)}</td><td class="num">${fmt(a.qty)}</td><td class="num">${fmt(a.kg)}</td><td class="num">${fmt(a.length_mm)}</td></tr>`))}</details>
     <div class="msg wait">⚠ ${L('راجع قبل القص: خروم كليتات البيرلين / الجيرت وخروم الفلانج بريس مش موجودة في ملفات NC.', 'Check before cutting: purlin / girt cleat holes and flange brace holes are not in the NC files.')}</div>`));
  return out;
}
// before 1.0.11.7 a comparison used the crane loads of the entered spacing for every other spacing, so their weights are wrong. A design run with the chosen spacing is right
const RF75_CRANE_MIN = '1.0.11.7', rf75CraneOld = (res, R) => (!!res.summary?.crane_support || [R?.fields, ...(R?.buildings || [])].some(crHas)) && rf75Old(res.version, RF75_CRANE_MIN);
const rf75CraneWarn = sure => `<div class="msg err" data-crane-old>⚠ ${sure ? L('المبنى فيه كرين، فأوزان المسافات التانية في الجدول ده غلط: RAFCO-Frame حسبها بأحمال كرين المسافة الأصلية.', 'This building has a crane, so the weights of the other spacings in this table are wrong: RAFCO-Frame used the crane loads of the entered spacing.') : L('المبنى فيه كرين، فأوزان وأسعار المسافات التانية في الجدول ده ممكن تكون غلط.', 'This building has a crane, so the weights and prices of other spacings in this table may be wrong.')} ${L(`ما تختارش المسافة على أساسه. "طبّق" بيصمم المسافة من جديد، ونتيجة التصميم ده هي اللي تعتمد عليها. بيتصلح مع RAFCO-Frame ${RF75_CRANE_MIN}.`, `Do not choose a spacing by it. "Apply" designs that spacing again, and that design's result is the one to use. RAFCO-Frame ${RF75_CRANE_MIN} is to correct it.`)}</div>`;
function rf75Apply(root, ctx, vals) {
  const box = $('#rf-form', root); let n = 0;
  Object.entries(vals).forEach(([k, v]) => { const i = $(`[data-rf="${k}"]`, box); const sv = rfTxt(v);
    if (!i) return; if (i.tagName === 'SELECT' && ![...i.options].some(o => o.value === sv)) i.insertAdjacentHTML('beforeend', `<option>${esc(sv)}</option>`);
    i.value = sv; i.dispatchEvent(new Event('change', { bubbles: true })); n++; });
  if (!n) return toast(L('الخانة دي مش موجودة في الفورم', 'That field is not in the form'), true);
  RF75_ONCE = null; const g = $('#rf-go', root); if (g) { g.disabled = false; g.click(); }
}
{ const base = rfResult; rfResult = function (root, ctx, j) {
    base(root, ctx, j); if (!RF_NEW) return;
    const res = j.result || {}, out = $('#rf-out', root); if (!out) return;
    const R = ctx.est().inputs?._rframe || {};
    const cards = rf75Cards(res, R);
    // editor (0.9.24): button + hand-edited mark
    const ed = res.editor;
    const head = `${ed?.url && ctx.ed ? `<button class="btn ghost" id="rf75-ed">✏️ ${L('تعديل التصميم', 'Edit design')}</button>` : ''}${ed?.edited || R.edited ? ` <span class="pill">✋ ${L('اتعدّل يدوي في المحرر', 'Edited by hand in the editor')}</span>` : ''}`;
    if (head || cards.length) { const first = $('.ai-box', out); const html = (head ? `<div class="rf75-head">${head}</div>` : '') + cards.join('');
      if (first) first.insertAdjacentHTML('afterend', html); else out.insertAdjacentHTML('afterbegin', html); }
    const eb = $('#rf75-ed', out); if (eb) eb.onclick = () => rf75Editor(root, ctx, ed);
    $$('[data-alt]', out).forEach(b => b.onclick = () => { const r = res.alternatives.rows[+b.dataset.alt]; rf75Apply(root, ctx, { [r.field]: r.value }); });
    $$('[data-opt]', out).forEach(b => b.onclick = () => { const v = res.optimisation.variants[+b.dataset.opt], f = v.fields || {}; const vals = {}; ['length', 'bays', 'int_cols'].forEach(k => { if (f[k] != null) vals[k] = f[k]; }); if (f.int_cols == null) vals.int_cols = ''; rf75Apply(root, ctx, vals); });
    // files: client copy / internal tags, open IFC / DXF in the ERP viewers
    const files = (res.files || []).filter(f => f.kind !== 'results').concat((res.files || []).filter(f => f.kind === 'results'));
    $$('[data-rfd]', out).forEach(a => { const f = files[+a.dataset.rfd]; if (!f) return; const td = a.closest('td');
      const tag = RF75_CLIENT.has(f.kind) ? `<span class="pill in">${L('للعميل', 'Client')}</span>` : /^(shop_drawings|erection_drawings|nc|shop_lists)$/.test(f.kind) ? `<span class="pill">${L('تصنيع — داخلي', 'Fabrication — internal')}</span>` : f.kind === 'tekla_data' ? `<span class="pill ret">${L('داخلي للتيكلا، مش للعميل', 'Internal for Tekla, not for the client')}</span>` : '';
      if (tag) a.closest('tr').children[a.closest('tr').children.length - 2]?.insertAdjacentHTML('beforeend', ' ' + tag);
      if (/\.(ifc|dxf)$/i.test(f.name) && typeof ifcView === 'function') { td.insertAdjacentHTML('beforeend', ` · <a class="link" data-rf75v>${/\.ifc$/i.test(f.name) ? '🧊' : '👁'} ${L('افتح', 'Open')}</a>`); $('[data-rf75v]', td).onclick = () => rf75Open(j.id, f, ctx.r?.pcode || ''); } });
    if (ctx.ed) { const R2 = ctx.est().inputs?._rframe; if (R2) { if (res.pricing) R2.pricing = { total_excl_vat: res.pricing.total_excl_vat, price_per_m2: res.pricing.price_per_m2, steel_t: res.pricing.steel_t, at: new Date().toISOString() }; if (ed) R2.edited = !!ed.edited; } }
  }; }

// ---------- design editor (0.9.24) ----------
function rf75Editor(root, ctx, ed) {
  let origin = ''; try { origin = new URL(RF_URL()).origin; } catch (e) { /* */ }
  const m = modal({ wide: true, title: `✏️ ${L('تعديل التصميم — RAFCO-Frame', 'Edit design — RAFCO-Frame')}`, body: `<iframe class="rf-pv" id="rf75-edf" src="${esc(RF_URL() + ed.url)}" allow="clipboard-write; fullscreen"></iframe>
    <div class="muted" style="margin-top:4px">${L('غيّر القطاعات، وبعدين "Issue outputs with edits" — النسخة الجديدة بترجع هنا لوحدها كتصميم جديد للاستيميشن.', 'Change the sections, then "Issue outputs with edits" — the new version comes back here by itself as a new design of this estimation.')}</div>` });
  m.el.classList.add('rf-pv-modal');
  const f = $('#rf75-edf', m.el);
  const lis = async ev => { if (ev.source !== f.contentWindow || (origin && ev.origin !== origin)) return; const d = ev.data || {}; if (d.type !== 'rafco-frame-editor') return;
    if (d.status === 'error') return toast((d.result && d.result.error) || d.error || L('المحرر رجّع خطأ', 'The editor returned an error'), true);
    if (d.status !== 'done' || !d.job) return;
    rf75Save(ctx, { job: d.job, edited: true, edited_from: d.source || '', at: new Date().toISOString() });
    let j = null; try { j = await rfGet('/jobs/' + d.job); } catch (e) { j = { id: d.job, status: 'done', result: d.result || {} }; }
    if (!j.result && d.result) j.result = d.result; j.id = j.id || d.job;
    if (j.result && j.result.editor) j.result.editor.edited = true; else if (j.result) j.result.editor = { ...(ed || {}), edited: true };
    toast(L('اتعمل تصميم جديد من المحرر — راجعه واحفظ ملفاته', 'A new design came from the editor — review it and save its files'));
    m.close(); rfResult(root, ctx, j); };
  window.addEventListener('message', lis);
  const obs = new MutationObserver(() => { if (!document.body.contains(f)) { window.removeEventListener('message', lis); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
}
