// ======================================================================
//  r26.js — round 26 (2.29)
//  N39: the estimation has ONE tab "المبنى" (data & quantities + RAFCO-Frame design). The cladding specification is
//       typed once in its cladding panel; the design form gets it here, so the 3D / page-3 pictures, the price and the
//       quotation all say the same thing (estimation.js: drawBuilding / bldSync / cspecUI, r19: the quotation).
//  N40: the quotation Word opens first after release / from the CEO's "view" (quote.js, projects.js); no blank pages
//       around the RAFCO-Frame page-3 picture (r18).
// ======================================================================
{ const base = rfFields; rfFields = function (box) { const o = base(box); let x = null; try { x = typeof RF_CSPEC === 'function' ? RF_CSPEC() : null; } catch (e) { x = null; } return x ? { ...o, ...x } : o; }; }
{ const st = document.createElement('style'); st.textContent = `.bld-rf{margin-top:18px;border-top:2px solid #1f3864;padding-top:8px}.bld-h{margin:4px 0;color:#1f3864}
.cs-hide{display:none!important}.cspec{margin-top:10px;padding-top:8px;border-top:1px dashed #c9ced6}.cspec h5{margin:0 0 4px;font-size:14px}`; document.head.appendChild(st); }
