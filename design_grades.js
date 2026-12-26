/* RAFCO ERP — the steel grade goes with every section that is sent back to RAFCO-Frame
   RAFCO-Frame's result.sections has no fy / fu, and in an editor "check" a group sent without them is checked at Fy 345 (Rafco Frame, 26 Dec 2026, run on 1.0.11.9):
   a hot rolled A36 rafter read 0.773 instead of 0.946. So each group gets fy and fu (MPa) from the building's own grade fields, hr_grade or bu_grade.
   A grade that is not in the table stops the send, rather than being guessed. Loaded after design_staad.js and design_by_staad.js; no table and no SQL. */
'use strict';
const SG_FIELD = { hr_grade: 'A36', bu_grade: 'A572 Gr.50' };              // RAFCO-Frame's own defaults when the field is empty
const SG_STEEL = { A36: [250, 400], A572: [345, 450], A572GR42: [290, 415], A572GR50: [345, 450], A572GR55: [380, 485], A572GR60: [415, 520], A572GR65: [450, 550], A992: [345, 450],
  S235: [235, 360], S275: [275, 410], S355: [355, 470], SS400: [235, 400], Q235: [235, 370], Q345: [345, 470], Q355: [355, 470] };
const SG_HOT = new WeakSet();                                              // the groups that came back from RAFCO-Frame as hot rolled profiles
function sgSteel(fields, key) {
  const text = String(fields?.[key] ?? '').trim() || SG_FIELD[key], k = text.toUpperCase().replace(/ASTM|GRADE/g, m => m === 'GRADE' ? 'GR' : '').replace(/[\s.\-_]/g, '').replace(/^(S235|S275|S355)(JR|J0|J2|K2)?$/, '$1').replace(/^A572(50|42|55|60|65)$/, 'A572GR$1');
  const v = Object.hasOwn(SG_STEEL, k) ? SG_STEEL[k] : null;
  if (!v) throw new Error(L(`رتبة الحديد "${text}" مش معروفة للبرنامج، فما اتبعتش حاجة لـ RAFCO-Frame. اكتبها زي A36 أو A572 Gr.50 أو S275 أو S355.`, `The steel grade "${text}" is not known to the program, so nothing was sent to RAFCO-Frame. Write it like A36, A572 Gr.50, S275 or S355.`));
  return { fy: v[0], fu: v[1] };
}
/** the body of a job with fy and fu beside every group's segs; a group that already has them keeps them. The given body is not changed */
function sgBody(path, body) {
  const ed = body?.options?.editor; if (path !== '/jobs' || !ed?.frames) return body;
  const hotBuilding = /^hot/i.test(String(body.fields?.member_type ?? '').trim()), frames = {};
  for (const [kind, groups] of Object.entries(ed.frames)) { frames[kind] = {};
    for (const [name, g] of Object.entries(groups || {})) frames[kind][name] = g?.fy && g?.fu ? g : { ...g, ...sgSteel(body.fields, hotBuilding || SG_HOT.has(g) ? 'hr_grade' : 'bu_grade') }; }
  return { ...body, options: { ...body.options, editor: { ...ed, frames } } };
}
const sgMark = (out, sections) => { for (const [kind, groups] of Object.entries(out?.frames || {})) for (const [name, g] of Object.entries(groups || {})) if (sections?.frames?.[kind]?.[name]?.hot_rolled) SG_HOT.add(g); return out; };
{ const full = stFull; stFull = function (sections, ap) { return sgMark(full(sections, ap), sections); };
  const editor = syEditor; syEditor = function (sections, groups, check) { return sgMark(editor(sections, groups, check), sections); };
  const post = rfPost; rfPost = async function (path, body) { return post(path, sgBody(path, body)); }; }
