/* RAFCO ERP — the company's design rules under a STAAD result: each rule, and how far the station met it (station 0.9.0 and later).
   Shown for a design made by STAAD, for the last check of that design, and for a new model. Information only: nothing here changes a result, an approval or what blocks it.
   The data is result.design.rules or result.build.rules; a result without it shows nothing. Loaded after design_build_start.js. */
'use strict';
// the station writes the rules in Arabic; these are the English words for the ones that are known
const SR_EN = { anchor_grade: 'Anchor bolts are grade 8.8', splice_end_plate: 'End plates of splices are at least 12 mm thick', web_width: 'The strip that every two webs are cut from is a multiple of 250 mm wide, when it costs little extra steel', flange_width: 'Flange widths are multiples of 25 mm', piece_length: 'Flanges and webs come in multiples of 3 m', fill_plates: 'Plates of 1.5 and 2 m by 6 m are filled, also with different sections on one plate', same_frames: 'Frames are made the same where the difference is small' };
const srList = x => (Array.isArray(x) ? x : []), srNum = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '—'), srBdi = t => `<bdi dir="ltr">${esc(t)}</bdi>`;
const srPill = (cls, t) => `<span class="pill ${cls}">${t}</span>`;
const srItem = x => (x && typeof x === 'object' ? Object.values(x).flat().filter(v => v != null && typeof v !== 'object').join(' · ') : String(x ?? ''));
const srFrames = p => srList(p?.frames).map(k => ST_KIND[k] || k).map(esc).join(L(' و', ' and '));

/** what the station said about one rule. A rule it says nothing about is never shown as met */
function srSays(r) {
  if (r.by === 'passed_on') return srPill('gray', L('محطة STAAD مش بتفحصها', 'Not checked by the STAAD station'));
  if (typeof r.met_percent === 'number') return srPill(r.met_percent >= 100 ? 'in' : 'ret', `${L('اتحققت', 'Met')} ${srBdi(srNum(r.met_percent) + '%')}`);
  if (Array.isArray(r.not_met)) return !r.not_met.length ? srPill('in', L('مفيش مخالفات', 'No exceptions')) : `${srPill('ret', `${L('ما اتحققتش في', 'Not met in')} ${r.not_met.length}`)}<div class="muted" dir="auto">${r.not_met.slice(0, 6).map(x => esc(srItem(x))).join('<br>')}${r.not_met.length > 6 ? `<br>+${r.not_met.length - 6}` : ''}</div>`;
  if (r.estimate && typeof r.estimate === 'object') { const e = r.estimate, p = srList(e.plates);
    return `${srPill('gray', `${L('الهالك التقديري', 'Estimated waste')} ${srBdi(srNum(e.waste_percent, 1) + '%')}`)}<div class="muted">${L('الحديد', 'Steel')} ${srBdi(srNum(e.net_kg) + ' kg')}${L('، من ألواح وزنها ', ', from plates of ')}${srBdi(srNum(e.plates_kg) + ' kg')}</div>${p.length ? `<div class="muted">${p.map(x => srBdi(`${srNum(x.count)} × ${srNum(x.t, 1)} mm × ${srNum(x.width_mm / 1000, 2)} m (${srNum(x.filled_percent)}%)`)).join('<br>')}</div>` : ''}`; }
  if (Array.isArray(r.pairs)) return r.pairs.length ? r.pairs.map(p => `${srPill(p?.same === true ? 'in' : 'gray', p?.same === true ? L('زي بعض', 'The same') : L('مختلفين', 'Different'))} ${srFrames(p)}`).join('<br>') : srPill('gray', L('مفيش فريمات اتقارنت', 'No frames were compared'));
  return srPill('gray', L('المحطة ما قالتش', 'The station did not say'));
}

function srHtml(o) {
  const R = srList(o?.rules).filter(r => r && typeof r === 'object'); if (!R.length) return '';
  const a = o.lightest_kg, b = o.chosen_kg, extra = typeof a === 'number' && typeof b === 'number' && a > 0 ? b - a : null;
  return `<h4 style="margin:0 0 6px">${L('قواعد التصميم بتاعتنا', 'Our design rules')} (${R.length})</h4>
    <div class="tbl-wrap"><table class="erows" style="direction:inherit"><thead><tr><th style="text-align:start">${L('القاعدة', 'Rule')}</th><th style="text-align:start">${L('اللي حصل', 'What came out')}</th></tr></thead><tbody>${R.map(r => `<tr data-sr="${esc(r.id || '')}"><td style="vertical-align:top"><span dir="auto">${esc(LANG === 'en' && SR_EN[r.id] ? SR_EN[r.id] : r.text || SR_EN[r.id] || r.id || '')}</span></td><td>${srSays(r)}</td></tr>`).join('')}</tbody></table></div>
    ${extra == null ? '' : `<div class="muted" data-sr-kg style="margin-top:4px">${L('الوزن المختار', 'Chosen weight')} ${srBdi(srNum(b) + ' kg')}${L('، وأخف وزن ', ', lightest ')}${srBdi(srNum(a) + ' kg')}${L('. القواعد زوّدت ', '. The rules added ')}${srBdi(`${srNum(extra)} kg (${srNum(extra / a * 100, 1)}%)`)}</div>`}
    ${typeof o.extra_steel_percent === 'number' ? `<div class="muted" style="margin-top:4px">${L('المسموح تزيده القواعد في وزن الحديد', 'Extra steel the rules may cost')}: ${srBdi(srNum(o.extra_steel_percent, 1) + '%')}${/default/i.test(o.extra_steel_is || '') ? L(' (رقم المحطة الافتراضي، لسه محدش حدده)', ' (the station’s default, not decided by anyone yet)') : ''}</div>` : ''}
    <div class="muted" style="margin-top:4px">${L('معلومات بس، ومش بتأثر على نتيجة الفحص أو الاعتماد.', 'Information only: it does not change the result or the approval.')}</div>`;
}

{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || $('#sr-box', box)) return;
  try {
    const row = await stLast(ctx); if (row?.status !== 'done') return;
    const D = row.kind === 'design' ? ([row.rf_job, row.rf_applied_job].some(x => x && String(x) === String(j?.id)) ? row : null) : $('#sf-from', box) ? SF_FROM.get(row.id) : null, h = $('.panel', box), html = srHtml(D?.result?.design?.rules); if (!html || !h || !box.isConnected || $('#sr-box', box)) return;
    const x = document.createElement('div'); x.id = 'sr-box'; x.style.marginTop = '12px'; x.innerHTML = html;
    const at = $('#sy-cmp', h); if (at) at.after(x); else h.append(x);
  } catch (e) { console.warn('design rules', e); }
}; }
{ const base = bdResultHtml; bdResultHtml = function (row) { const html = srHtml(row?.result?.build?.rules); return base(row) + (html ? `<div id="sr-new" style="margin-top:12px">${html}</div>` : ''); }; }
