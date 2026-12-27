/* RAFCO ERP — pictures of the site with the check-out: at least 3, from the phone's camera or attached. Needs 54_site_photos.sql (the server refuses a check-out without them).
   Every picture is kept on the device the moment it is taken (IndexedDB) and sent straight away, so nothing is lost if the phone reloads the page or the site has no internet.
   Without internet the check-out waits in offline.js as before; its pictures are sent first, then the check-out. Loaded right after r18.js, which draws the check-out. */
'use strict';
const SP_MIN = 3, SP_SIDE = 1600, SP_KEEP = 7 * 864e5, SP_URL = new Map(), SP_BUSY = new Map();
const SP_BUCKET = () => S.sb.storage.from('site-photos');
const spNet = e => navigator.onLine === false || /Failed to fetch|NetworkError|Load failed|network/i.test(String(e?.message || e));

// ---------- kept on the device
let spDbP = null;
const spDb = () => spDbP ||= new Promise((res, rej) => { const r = indexedDB.open('rafco_site_photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'path' }); r.onsuccess = () => res(r.result); r.onerror = () => { spDbP = null; rej(r.error); }; });
const spTx = async (mode, fn) => { const db = await spDb(); return new Promise((res, rej) => { const t = db.transaction('p', mode), q = fn(t.objectStore('p')); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error); }); };
const spPut = r => spTx('readwrite', s => s.put(r)), spDrop = path => spTx('readwrite', s => s.delete(path));
/** pictures of this user on this device for the day; the sent ones are forgotten after a week */
async function spLocal(pno, day) {
  const all = await spTx('readonly', s => s.getAll()).catch(() => []);
  for (const r of all) if (r.sent && Date.now() - r.at > SP_KEEP) spDrop(r.path).catch(() => {});
  return all.filter(r => r.uid === S.user?.id && r.pno === pno && r.day === day).sort((a, b) => a.at - b.at);
}

// ---------- sending
/** sends what waits on the device for the day. Throws when something could not be sent; what was sent stays sent */
function spFlush(pno, day) {
  const k = pno + '|' + day; if (SP_BUSY.has(k)) return SP_BUSY.get(k).then(() => spFlush(pno, day), () => spFlush(pno, day));
  const p = (async () => {
    for (const r of (await spLocal(pno, day)).filter(x => !x.sent)) {
      const up = await SP_BUCKET().upload(r.path, new Blob([r.buf], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
      if (up.error && !/exist|duplicate/i.test(up.error.message || '')) throw up.error;                    // already there: the answer was lost last time
      const { error } = await S.sb.from('site_photos').insert({ project_no: pno, work_date: day, path: r.path, source: r.source, taken_at: r.taken }); if (error && error.code !== '23505') throw error;
      await spPut({ ...r, sent: true });
    }
  })();
  SP_BUSY.set(k, p); const end = () => { if (SP_BUSY.get(k) === p) SP_BUSY.delete(k); }; p.then(end, end); return p;
}
/** all the pictures of the day: the server's, and those still on this device */
async function spList(pno, day) {
  const [loc, srv] = await Promise.all([spLocal(pno, day), fetchAll(() => S.sb.from('site_photos').select('*').eq('project_no', pno).eq('work_date', day).order('id')).catch(() => null)]);
  const seen = new Set((srv || []).map(x => x.path));
  // the server answered and does not know a picture that was sent: it was removed from another device
  return [...(srv || []).map(x => ({ ...x, loc: loc.find(l => l.path === x.path), sent: true })), ...loc.filter(l => !seen.has(l.path) && !(srv && l.sent)).map(l => ({ path: l.path, source: l.source, taken_at: l.taken, loc: l, sent: l.sent, created_by: l.uid }))];
}

/** smaller and turned the right way, so a picture goes in seconds on a site connection */
async function spShrink(file) {
  let im; try { im = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw new Error(`${file.name}: ${L('الصورة دي مش بتتفتح على الجهاز ده — صوّر من جديد أو ابعتها JPG', 'this picture cannot be opened on this device — take it again or use a JPG')}`); }
  const k = Math.min(1, SP_SIDE / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); im.close?.();
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .8)); if (!b) throw new Error(L('الصورة ما اتجهزتش', 'The picture could not be prepared')); return b.arrayBuffer();
}
const spHash = async buf => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join('');
async function spAdd(pno, day, files, source) {
  let twice = 0;
  for (const f of files) {
    const buf = await spShrink(f), hash = await spHash(buf); if ((await spLocal(pno, day)).some(r => r.hash === hash)) { twice++; continue; }
    await spPut({ path: `${S.user.id}/${crypto.randomUUID()}.jpg`, uid: S.user.id, pno, day, buf, hash, source, taken: f.lastModified ? new Date(f.lastModified).toISOString() : null, at: Date.now(), sent: false });
  }
  if (twice) toast(L('الصورة دي مضافة قبل كده — محتاجين صور مختلفة', 'This picture is already added — different pictures are needed'), true);
}

// ---------- on the screen
async function spImg(img, x) {
  try { if (!SP_URL.has(x.path)) { let b = x.loc ? new Blob([x.loc.buf], { type: 'image/jpeg' }) : null; if (!b) { const { data, error } = await SP_BUCKET().download(x.path); if (error) throw error; b = data; } SP_URL.set(x.path, URL.createObjectURL(b)); } img.src = SP_URL.get(x.path); }
  catch (e) { img.alt = L('الصورة ما اتفتحتش', 'The picture could not be opened'); }
}
const spCap = x => `${x.source === 'file' ? '📎 ' + L('مرفقة', 'Attached') : '📷 ' + L('كاميرا', 'Camera')}${x.taken_at ? ` — <span class="num">${esc(dtShort(x.taken_at))}</span>` : ''}`;
function spThumbs(el, list, canDel) {
  el.innerHTML = list.map((x, i) => `<div class="sp-it"><img data-spi="${i}" alt="">${canDel && x.created_by === S.user?.id ? `<button type="button" class="sp-x" data-spx="${i}" aria-label="${L('شيل الصورة', 'Remove the picture')}">✕</button>` : ''}<small>${spCap(x)}</small>${x.sent ? '' : `<small class="neg">${L('لسه على الجهاز', 'still on the device')}</small>`}</div>`).join('');
  $$('[data-spi]', el).forEach(im => { const x = list[im.dataset.spi]; spImg(im, x); im.onclick = () => { const m = modal({ wide: true, title: L('صورة الموقع', 'Site picture'), body: `<img alt="" style="max-width:100%;display:block;margin:auto"><p class="muted">${spCap(x)}${x.created_by_name ? ' — ' + esc(x.created_by_name) : ''}</p>` }); spImg($('img', m.el), x); }; });
}
/** the pictures' part of the check-out screen. Only this part is drawn again, so the hours and the signature stay as they are */
async function spBox(el, pno, day, first = false) {
  if (!el) return; const list = await spList(pno, day), n = list.length, wait = list.filter(x => !x.sent).length;
  el.innerHTML = `<h3 class="sec">📷 ${L('صور الموقع', 'Site pictures')} * <span class="pill ${n >= SP_MIN ? 'in' : 'ret'}" id="sp-n">${n} / ${SP_MIN}</span></h3>
    <p class="muted">${L('صوّر 3 صور مختلفة أو أكتر من الموقع قبل الانصراف. كل صورة بتترفع على طول.', 'Take 3 or more different pictures of the site before check-out. Each one is sent straight away.')}</p>
    <div class="sp-btns"><label class="btn green">📷 ${L('افتح الكاميرا', 'Open the camera')}<input type="file" id="sp-cam" accept="image/*" capture="environment" hidden></label>
      <label class="btn ghost">📎 ${L('ارفق صور', 'Attach pictures')}<input type="file" id="sp-att" accept="image/*" multiple hidden></label></div>
    <div class="muted" id="sp-st" role="status">${wait ? `📶 ${wait} ${L('صورة متسجلة على الجهاز ولسه ما اترفعتش', 'picture(s) kept on the device, not sent yet')} <span class="link" id="sp-re">${L('ارفع دلوقتي', 'Send now')}</span>` : ''}</div><div class="sp-list" id="sp-l"></div>`;
  spThumbs($('#sp-l', el), list, true);
  const again = () => el.isConnected ? spBox(el, pno, day) : null, st = t => { const s = $('#sp-st', el); if (s) s.textContent = t; };
  const send = async () => { st('⏳ ' + L('بترفع الصور…', 'Sending the pictures…')); try { await spFlush(pno, day); } catch (e) { if (!spNet(e)) fail(e); } await again(); };
  const take = src => async e => { const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return; st('⏳ ' + L('بتجهّز الصور…', 'Preparing the pictures…'));
    try { await spAdd(pno, day, fs, src); } catch (er) { fail(er); } await again(); await send(); };
  $('#sp-cam', el).onchange = take('camera'); $('#sp-att', el).onchange = take('file'); if ($('#sp-re', el)) $('#sp-re', el).onclick = send;
  if (first && wait && navigator.onLine !== false) send();
  $$('[data-spx]', el).forEach(b => b.onclick = async () => { const x = list[b.dataset.spx]; b.disabled = true;
    try { if (x.sent) { const { data, error } = await S.sb.from('site_photos').delete().eq('path', x.path).select('id'); if (error) throw error; if (!data?.length) throw new Error(L('الصورة ما اتشالتش — اليوم اتبعت للاعتماد', 'Not removed — the day was already sent')); } if (x.loc) await spDrop(x.path); } catch (e) { fail(e); } again(); });
}
/** before the check-out: enough pictures? Asked before the fingerprint, so nobody confirms for nothing */
async function spEnough(pno, day) {
  const n = (await spList(pno, day)).length; if (n >= SP_MIN) return true;
  toast(`${L('لازم 3 صور على الأقل من الموقع قبل الانصراف — الموجود', 'At least 3 site pictures are needed before check-out — there are')} ${n}`, true); $('#sa-ph')?.scrollIntoView({ block: 'center' }); return false;
}
/** right before the check-out goes: the pictures first. Without internet both wait on the device, in this order */
async function spSend(pno, day) { try { await spFlush(pno, day); } catch (e) { if (!spNet(e)) throw e; } }
/** a day that was sent: its pictures, to look at */
async function spShowDay(el, pno, day) {
  if (!el) return; const list = await spList(pno, day);
  el.innerHTML = `<h3 class="sec">📷 ${L('صور الموقع', 'Site pictures')} (${list.length})</h3>${list.length ? '<div class="sp-list"></div>' : `<p class="muted">${L('مفيش صور لليوم ده', 'No pictures for this day')}</p>`}`; if (list.length) spThumbs($('.sp-list', el), list, false);
}
{ const base = attApproveModal; attApproveModal = function (x) { const was = lastModal().bg, r = base(x), { bg, body } = lastModal(); if (!body || bg === was) return r;
    const d = document.createElement('div'); body.appendChild(d); spShowDay(d, x.pno, x.day); return r; }; }
