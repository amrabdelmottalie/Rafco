/* RAFCO ERP — moving one dimension or text on a sheet of the design drawings, with the mouse or a finger, on the sheet itself.
   The drawing program lists what can move in items.json: { sheet id: [{ id, kind, text, x, y, w, h, dx, dy }] }, mm from the lower left corner of the page, dx/dy = how far it already stands from the program's own place.
   What is saved is always the whole way from the program's own place, never the last step. Nothing moves in the PDF here: the picture under the hand is a preview, and the next draft shows the real one.
   Used by design_sheet_notes.js: dmOpen({ sheet, title, pdf, items, set, save }); set = item -> the newest open request, save(list of { item, dx, dy, text }). */
'use strict';
const DM_MM = 25.4 / 72, dmRound = v => Math.round(v * 2) / 2 || 0;        // half a millimetre on the paper; never -0
/** where the item may go so that its box stays on the page */
const dmClamp = (it, dx, dy, W, H) => { const lim = (v, at, size, page) => Math.min(Math.max(v, -at), Math.max(-at, page - at - size)); return { dx: dmRound(lim(dx, it.x - it.dx, it.w, W)), dy: dmRound(lim(dy, it.y - it.dy, it.h, H)) }; };
async function dmOpen({ sheet, title, pdf, items, set, save }) {
  const m = modal({ wide: true, title: `✋ ${title}`, body: `<div class="muted">${L('دوس على كلمة أو بُعد وحرّكه. اللي بيتحرك عليه إطار أزرق. دي معاينة، والشكل النهائي في المسودة الجاية.', 'Press a text or a dimension and move it. What can move has a blue frame. This is a preview; the next draft shows the final look.')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:10px 0"><button class="btn ghost sm" data-dmz="1.5" aria-label="${L('كبّر', 'Zoom in')}">➕</button><button class="btn ghost sm" data-dmz="0.6667" aria-label="${L('صغّر', 'Zoom out')}">➖</button>
      <div class="ef"><label for="dm-x">${L('يمين (مم)', 'Right (mm)')}</label><input id="dm-x" type="number" step="0.5" dir="ltr" style="width:90px" disabled></div><div class="ef"><label for="dm-y">${L('فوق (مم)', 'Up (mm)')}</label><input id="dm-y" type="number" step="0.5" dir="ltr" style="width:90px" disabled></div>
      <button class="btn ghost sm" id="dm-back" disabled>${L('رجّعها مكانها الأصلي', 'Put it back in its own place')}</button><span id="dm-name" class="muted" dir="auto"></span></div>
    <div id="dm-view" dir="ltr" style="overflow:auto;max-height:65vh;border:1px solid var(--line);background:#eef1f6"><div id="dm-page" style="position:relative;width:100%"><div class="muted" style="padding:20px">${L('بيفتح اللوحة...', 'Opening the sheet...')}</div></div></div>`, foot: `<button class="btn" id="dm-save" disabled>${L('سجّل', 'Record')}</button><button class="btn ghost" id="dm-no">${L('إلغاء', 'Cancel')}</button>` });
  const el = m.el, page = $('#dm-page', el), view = $('#dm-view', el), go = $('#dm-save', el), X = $('#dm-x', el), Y = $('#dm-y', el), back = $('#dm-back', el); $('#dm-no', el).onclick = m.close;
  try {
    const [a, b] = await Promise.all([getBlob(items), getBlob(pdf)]), num = v => (Number.isFinite(v) ? v : 0), list = (JSON.parse(await a.blob.text())?.[sheet.id] || []).filter(i => i?.id && [i.x, i.y, i.w, i.h].every(Number.isFinite)).map(i => ({ ...i, id: String(i.id), dx: num(i.dx), dy: num(i.dy) }));
    if (!list.length) throw new Error(L('اللوحة دي مفيهاش حاجة تتحرك', 'Nothing on this sheet can be moved'));
    await loadScript('ocr/pdf.min.js'); const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = 'ocr/pdf.worker.min.js';
    const doc = await lib.getDocument({ data: new Uint8Array(await b.blob.arrayBuffer()) }).promise, pg = await doc.getPage(Number(sheet.no)), v0 = pg.getViewport({ scale: 1 }), W = v0.width * DM_MM, H = v0.height * DM_MM, vp = pg.getViewport({ scale: 2600 / v0.width }), c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height; c.style.cssText = 'width:100%;display:block'; await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; doc.destroy(); if (!el.isConnected) return;
    page.replaceChildren(c); const px = c.width / W;
    // from = where the last request puts it, which may be newer than this drawing
    const its = list.map(i => { const s = set.get(i.id), from = s ? { dx: s.dx, dy: s.dy } : { dx: i.dx, dy: i.dy }; return { ...i, from, now: { ...from } }; }).sort((p, q) => q.w * q.h - p.w * p.h); let on = null;
    const moved = i => i.now.dx !== i.from.dx || i.now.dy !== i.from.dy, put = i => { const away = i.now.dx !== i.dx || i.now.dy !== i.dy, B = i.box;
      B.style.left = `${(i.x + i.now.dx - i.dx) / W * 100}%`; B.style.bottom = `${(i.y + i.now.dy - i.dy) / H * 100}%`; B.style.border = `${i === on ? 2 : 1}px solid ${moved(i) ? '#c2410c' : i === on ? '#1d4ed8' : 'rgba(37,99,235,.55)'}`; B.style.touchAction = i === on ? 'none' : 'auto'; B.firstChild.style.display = away ? 'block' : 'none'; i.hole.style.display = away ? 'block' : 'none'; };
    const show = () => { X.disabled = Y.disabled = back.disabled = !on; if (on) { if (document.activeElement !== X) X.value = on.now.dx; if (document.activeElement !== Y) Y.value = on.now.dy; } $('#dm-name', el).textContent = on ? on.text || on.kind || '' : ''; const n = its.filter(moved).length; go.disabled = !n; go.textContent = n ? `${L('سجّل التحريك', 'Record the moves')} (${n})` : L('سجّل', 'Record'); };
    const pick = i => { const was = on; on = i; if (was) put(was); put(i); show(); }, set2 = (i, dx, dy) => { i.now = dmClamp(i, dx, dy, W, H); put(i); show(); };
    for (const i of its) {
      i.hole = document.createElement('div'); i.hole.style.cssText = `position:absolute;display:none;background:rgba(255,255,255,.8);left:${i.x / W * 100}%;bottom:${i.y / H * 100}%;width:${i.w / W * 100}%;height:${i.h / H * 100}%`; page.append(i.hole);
    }
    for (const i of its) {                                                // the small ones last, so that they lie on top
      const B = i.box = document.createElement('button'), pic = document.createElement('canvas'); B.type = 'button'; B.dataset.dmi = i.id; B.title = i.text || i.kind || ''; B.setAttribute('aria-label', B.title); B.style.cssText = `position:absolute;box-sizing:border-box;padding:0;margin:0;background:none;cursor:move;width:${i.w / W * 100}%;height:${i.h / H * 100}%;min-width:6px;min-height:6px`;
      pic.width = Math.max(1, Math.round(i.w * px)); pic.height = Math.max(1, Math.round(i.h * px)); pic.getContext('2d').drawImage(c, i.x * px, c.height - (i.y + i.h) * px, i.w * px, i.h * px, 0, 0, pic.width, pic.height); pic.style.cssText = 'width:100%;height:100%;pointer-events:none'; B.append(pic); page.append(B); put(i);
      let d = null; B.onpointerdown = e => { if (e.button) return; const first = on !== i; pick(i); if (first && e.pointerType === 'touch') return;      // with a finger the first touch chooses, so the page can still be scrolled
        d = { x: e.clientX, y: e.clientY, ...i.now, k: W / page.clientWidth }; B.setPointerCapture(e.pointerId); };
      B.onpointermove = e => { if (d) set2(i, d.dx + (e.clientX - d.x) * d.k, d.dy - (e.clientY - d.y) * d.k); }; B.onpointerup = B.onpointercancel = () => { d = null; };
      B.onfocus = () => { if (on !== i) pick(i); }; B.onkeydown = e => { const s = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (s) { e.preventDefault(); set2(i, i.now.dx + s[0], i.now.dy + s[1]); } };
    }
    X.oninput = Y.oninput = () => { if (on && X.value !== '' && Y.value !== '') set2(on, Number(X.value), Number(Y.value)); }; X.onchange = Y.onchange = () => { if (on) { X.value = on.now.dx; Y.value = on.now.dy; } }; back.onclick = () => { if (on) { on.now = { dx: 0, dy: 0 }; put(on); show(); } };
    let z = 1; $$('[data-dmz]', el).forEach(q => q.onclick = () => { const cx = (view.scrollLeft + view.clientWidth / 2) / page.clientWidth, cy = (view.scrollTop + view.clientHeight / 2) / page.clientHeight; z = Math.min(8, Math.max(1, z * Number(q.dataset.dmz))); page.style.width = `${z * 100}%`; view.scrollLeft = cx * page.clientWidth - view.clientWidth / 2; view.scrollTop = cy * page.clientHeight - view.clientHeight / 2; });
    go.onclick = async () => { const out = its.filter(moved).map(i => ({ item: i.id, ...i.now, ...(i.text && String(i.text).length <= 300 ? { text: String(i.text) } : {}) })); if (out.length > 50) return fail(new Error(L('سجّل لحد 50 حاجة في المرة', 'Record up to 50 at a time'))); go.disabled = true; try { await save(out); m.close(); } catch (e) { go.disabled = false; fail(e); } };
    show();
  } catch (e) { page.innerHTML = `<div class="msg err" dir="auto">${L('اللوحة ما اتفتحتش', 'The sheet did not open')}: ${esc(errText(e))}</div>`; }
}
