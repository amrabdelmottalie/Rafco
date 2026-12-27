// =====================================================================================
//  N116 — RAFCO-Frame screens that open inside a frame (3D preview, edit design, nesting) need the engine
//  ON THIS PC. On a PC without it (designs go through the office engine) the frame failed to load, and the
//  desktop took that as a broken update → fell back to the installed old version → asked for an update.
//  Now: check the engine first; if it is not on this PC, say so in Arabic and do not open the frame.
// =====================================================================================
async function rfLocalOk() {
  try { const r = await fetch(RF_URL() + '/health', { cache: 'no-store' }); if (!r.ok) return false; } catch (e) { return false; }
  return typeof RF_MODE === 'undefined' || RF_MODE !== 'office';
}
function rfNoFrameMsg() {
  toast(L('الشاشة دي محتاجة محرك RAFCO-Frame يكون متثبت على الجهاز ده. التصميم نفسه بيتعمل على محرك المكتب، والنتيجة والملفات هتظهر هنا لما يخلص.',
    'This screen needs the RAFCO-Frame engine installed on this PC. The design itself runs on the office engine; results and files show here when it finishes.'), true);
}
const rfGuard = base => async function (...a) { if (!(await rfLocalOk())) return rfNoFrameMsg(); return base.apply(this, a); };
if (typeof rfPreviewOpen === 'function') rfPreviewOpen = rfGuard(rfPreviewOpen);
// the preview's page is fetched as soon as its button is on the screen, so that it is whole by the time it is pressed
if (typeof rfForm === 'function') { const base = rfForm; rfForm = function (...x) { const r = base.apply(this, x); if ($('#rf-3d', x[0])) rfLocalOk().then(ok => ok && rfPvPage()).catch(() => {}); return r; }; }
if (typeof rf75Editor === 'function') rf75Editor = rfGuard(rf75Editor);
if (typeof rf102Screen === 'function') rf102Screen = rfGuard(rf102Screen);
