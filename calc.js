// Ports of the Store_Metal.xlsx formulas: material code, unit weight, description.
// Kept identical to the Excel logic (except the weight of rectangular box tubes) so codes from old and new records match.
(function (root) {
  const PREFIX = {
    'Plate / Sheet': 'PLT', 'Angle (L)': 'AL', 'SHS / Box Tube': 'SHS', 'Pipe / CHS': 'CHS',
    'Coil / Strip': 'C', 'RHS / Rect Tube': 'RHS', 'Flat Bar': 'FB', 'Grating': 'GTG',
    'UPN': 'UPN', 'UC': 'UC', 'HEA': 'HEA', 'HEB': 'HEB', 'IPE': 'IPE', 'Round Bar / Rod': 'RB'
  };
  const ROLLED = ['IPE', 'HEA', 'HEB', 'UC', 'UPN'];
  const TYPES = ['Plate / Sheet', 'Chaquer Plate', 'SHS / Box Tube', 'RHS / Rect Tube', 'Angle (L)',
    'Pipe / CHS', 'IPE', 'HEA', 'HEB', 'UC', 'UPN', 'Round Bar / Rod', 'Flat Bar', 'Coil / Strip',
    'Grating', 'ELBOW', 'W BEAM', 'U BEAM', 'CORRUGATED SHEET', 'CHQ PL'];
  const GRADES = ['S235', 'S275', 'S355', 'S355JR', 'S420', 'S460', 'A36', 'G50', 'G90', 'G30',
    'GALV.', 'HDG', 'GI-20', 'GI-40', 'GI-60', 'GI-90', '8.8', '10.9'];

  const isNum = v => typeof v === 'number' && isFinite(v);
  const blank = v => v === null || v === undefined || v === '';
  // Excel's number formats "0" and "0.##"
  const f0 = x => String(Math.round(x));
  const f2 = x => { const r = Math.round(x * 100) / 100; return String(r); };
  const fmt = x => (x === Math.trunc(x) ? String(Math.trunc(x)) : f2(x));
  // Excel VALUE(): text -> number, throws like #VALUE!
  function VALUE(v) {
    if (isNum(v)) return v;
    const s = String(v ?? '').trim();
    if (s === '' || isNaN(Number(s))) throw new Error('#VALUE!');
    return Number(s);
  }
  // Values typed in the app arrive as text; turn numeric text into numbers like Excel cells
  function cell(v) {
    if (blank(v)) return null;
    if (isNum(v)) return v;
    const s = String(v).trim();
    if (s === '') return null;
    return isNaN(Number(s)) ? s : Number(s);
  }
  function splitX(s, ci) { // FIND("x") is case-sensitive, ci uses LOWER()
    s = String(s);
    const i = ci ? s.toLowerCase().indexOf('x') : s.indexOf('x');
    if (i < 0) throw new Error('#VALUE!');
    return [VALUE(s.slice(0, i)), VALUE(s.slice(i + 1))];
  }

  function materialCode(r) {
    const F = cell(r.type), G = cell(r.grade), H = cell(r.thk), I = cell(r.size), J = cell(r.length);
    if (blank(F)) return '';
    let s = PREFIX[F] || String(F).toUpperCase().slice(0, 4);
    s += blank(G) ? '' : String(G);
    s += (blank(H) || H === 0) ? '' : (isNum(H) ? fmt(H) : String(H));
    if (!isNum(I)) {
      try { const [a, b] = splitX(I ?? '', true); s += f0(a) + 'X' + f0(b); } catch (e) { /* "" */ }
    } else if (F === 'Plate / Sheet') s += f0(I * 1000);
    else s += fmt(I);
    if (isNum(J)) s += f0(J * 1000); else if (!blank(J)) s += String(J);
    return s;
  }

  function unitWeight(r, sections) {
    const F = cell(r.type), H = cell(r.thk), I = cell(r.size), J = cell(r.length);
    if (blank(F)) return null;
    try {
      const n = v => { if (blank(v)) return 0; return VALUE(v); };
      if (F === 'Plate / Sheet' || F === 'Coil / Strip') return VALUE(I) * n(J) * n(H) * 7.85;
      if (F === 'Chaquer Plate') return VALUE(I) * n(J) * n(H) * 7.85 * 1.05;
      if (ROLLED.includes(F)) {
        const key = F + (I === null ? '' : String(I));
        const kg = sections[key];
        if (kg === undefined) throw new Error('#N/A');
        return kg * n(J);
      }
      if (F === 'Angle (L)') { const [a, b] = splitX(I, false); return (a + b - n(H)) * n(H) * 0.00785 * n(J); }
      if (F === 'Round Bar / Rod') return Math.PI / 4 * n(H) ** 2 * 0.00785 * n(J);
      if (F === 'Pipe / CHS') return (VALUE(I) - n(H)) * n(H) * 0.02466 * n(J);
      // Both tube types use the two sides. The Excel formula took the first side only for "SHS / Box Tube", so 200x100 was weighed as 200x200.
      if (F === 'SHS / Box Tube' || F === 'RHS / Rect Tube') { const [a, b] = splitX(I, false); return (a * b - (a - 2 * n(H)) * (b - 2 * n(H))) * 0.00785 * n(J); }
      if (F === 'Flat Bar') return VALUE(I) * n(H) * 0.00785 * n(J);
      return 0;
    } catch (e) { return null; }
  }

  // true when a stored weight is the old one-side weight of a rectangular "SHS / Box Tube": calculated by the program, not typed by hand
  function isOldTubeWeight(r, w) {
    if (cell(r.type) !== 'SHS / Box Tube' || blank(w)) return false;
    try {
      const [a, b] = splitX(cell(r.size), false), t = VALUE(cell(r.thk));
      return a !== b && Math.abs(VALUE(cell(w)) - (a * a - (a - 2 * t) ** 2) * 0.00785 * VALUE(cell(r.length))) < 0.006;
    } catch (e) { return false; }
  }

  function description(r) {
    const F = cell(r.type); if (blank(F)) return '';
    const t = v => (blank(cell(v)) ? '' : String(cell(v)));
    const G = t(r.grade), H = t(r.thk), I = t(r.size), J = t(r.length);
    if (F === 'Chaquer Plate') return `${G} CHQPL  th=${H}mm  W=${I}m  L=${J}m`;
    if (F === 'Plate / Sheet' || F === 'Coil / Strip') return `${G} ${F}  th=${H}mm  W=${I}m  L=${J}m`;
    if (ROLLED.includes(F)) return `${G} ${F} ${I}  L=${J}m`;
    if (F === 'Angle (L)') return `${G} Angle (L) ${I}mm  t=${H}mm  L=${J}m`;
    if (F === 'SHS / Box Tube') return `${G} SHS ${I}mm  t=${H}mm  L=${J}m`;
    if (F === 'RHS / Rect Tube') return `${G} RHS ${I}mm  t=${H}mm  L=${J}m`;
    if (F === 'Round Bar / Rod') return `${G} Round Bar  Dia=${H}mm  L=${J}m`;
    if (F === 'Pipe / CHS') return `${G} Pipe/CHS  OD=${I}mm  t=${H}mm  L=${J}m`;
    if (F === 'Flat Bar') return `${G} Flat Bar  ${I}x${H}mm  L=${J}m`;
    return `${G} ${F}  ${I}  L=${J}m`;
  }

  const api = { materialCode, unitWeight, isOldTubeWeight, description, cell, TYPES, GRADES };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);
