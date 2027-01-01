/* RAFCO ERP — any file for RAFCO AI: every client file is turned, on this device, into what the AI reads (PDF, pictures, text):
   voice messages (turned into text on the server), AutoCAD (DWG / DXF), pictures (also TIFF / BMP), PDF (scanned and very large ones too), Excel, Word, PowerPoint, e-mails, ZIP / RAR, IFC and text files.
   A file is known by its content, not by its name. What could not be read is always listed with the reason. */
'use strict';

const AIF = { MAX: 17 * 1048576, PICS: 20, PARTS: 60, TEXT: 170000, EDGE: 2400, MP: 3.6e6 };
const aifExt = n => (String(n || '').match(/\.([a-z0-9]{1,8})$/i) || ['', ''])[1].toLowerCase();
const aifBase = n => String(n || '').split(/[\\/]/).pop();
class AifWhy extends Error {}   // a reason written for the user
const aifNo = (ar, en) => { throw new AifWhy(L(ar, en)); };

// ---------- what kind of file it is ----------
function aifKind(name, u) {
  const e = aifExt(name), s = (a, n) => String.fromCharCode(...u.subarray(a, a + n)), h = s(0, 16);
  if (!u.length) return 'empty';
  if (s(0, 1024).includes('%PDF-')) return 'pdf';
  if (/^AC1\d\d\d/.test(h)) return 'dwg'; if (/^AC\d\.\d/.test(h)) return 'olddwg';
  if (h.startsWith('AutoCAD Binary DXF')) return 'dxf';
  if (h.startsWith('\x89PNG') || h.startsWith('\xff\xd8\xff') || h.startsWith('GIF8') || (h.startsWith('RIFF') && s(8, 4) === 'WEBP')) return 'img';
  if (h.startsWith('BM') && (e === 'bmp' || e === 'dib' || !e)) return 'bmp';
  if (h.startsWith('II*\0') || h.startsWith('MM\0*')) return 'tif';
  // voice messages (WhatsApp ogg / opus, iPhone m4a …); a bare MP3 frame is trusted only with its extension (FF FE is also UTF-16 text)
  if (h.startsWith('OggS') || h.startsWith('ID3') || h.startsWith('fLaC') || (h.startsWith('RIFF') && s(8, 4) === 'WAVE') || (e === 'mp3' && u[0] === 0xff && (u[1] & 0xe0) === 0xe0)) return 'audio';
  if ((s(4, 4) === 'ftyp' && (e === 'm4a' || /^M4[AB]/.test(s(8, 4)))) || (h.startsWith('\x1a\x45\xdf\xa3') && (e === 'webm' || e === 'weba'))) return 'audio';
  if (s(4, 4) === 'ftyp') return /hei[cfsx]|mif1|msf1|hevc|avif/.test(s(8, 8)) ? 'heic' : 'media';
  if (h.startsWith('Rar!')) return 'rar'; if (h.startsWith('7z\xbc\xaf')) return '7z'; if (h.startsWith('{\\rtf')) return 'rtf';
  if (h.startsWith('PK')) return { docx: 'docx', docm: 'docx', dotx: 'docx', xlsx: 'xls', xlsm: 'xls', xlsb: 'xls', ods: 'xls', pptx: 'pptx', ppsx: 'pptx', pptm: 'pptx' }[e] || 'zip';
  if (h.startsWith('\xd0\xcf\x11\xe0')) return 'ole';
  if (h.startsWith('ISO-10303-21')) return 'ifc';
  const head = u.subarray(0, 4096); let bad = 0; const wide = (u[0] === 0xff && u[1] === 0xfe) || (u[0] === 0xfe && u[1] === 0xff);
  if (!wide) { for (const c of head) if (c === 0 || (c < 32 && ![9, 10, 12, 13, 27].includes(c))) bad++; if (bad > head.length * .01) return 'bin'; }
  const t = aifText(head); if (e === 'dxf' || /^\s*(999[\s\S]{0,400}?)?0\s*\r?\n\s*SECTION/.test(t)) return 'dxf';
  if (e === 'eml' || /^(Received|Return-Path|MIME-Version|Delivered-To|From):.*[\s\S]*?^(Subject|Content-Type|To):/im.test(t.slice(0, 3000)) && /^[\w-]+: /.test(t)) return 'eml';
  if (/^\s*(<!doctype html|<html)/i.test(t)) return 'html';
  return 'text';
}
function aifText(u) {   // UTF-16 / UTF-8, else the Arabic Windows page
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u); if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  const t = new TextDecoder('utf-8').decode(u); return (t.match(/\ufffd/g) || []).length > 2 ? new TextDecoder('windows-1256').decode(u) : t.replace(/^\ufeff/, '');
}
const aifBin = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return s; };   // one character per byte
const aifXml = s => new DOMParser().parseFromString(s, 'application/xml');
const aifTag = (n, t) => [...n.getElementsByTagNameNS('*', t)];
const aifZip = async u => { await needZip(); try { return new PizZip(u); } catch (e) { aifNo('الملف تالف أو عليه باسوورد', 'The file is damaged or has a password'); } };

// an Office file is known by what is inside it, whatever its name says (.doc on a new Word file, no extension …)
async function aifOffice(u, k) {
  let z; try { z = await aifZip(u); } catch (e) { return k; } const f = z.files;
  if (f['[Content_Types].xml']) return f['word/document.xml'] ? 'docx' : f['xl/workbook.xml'] || f['xl/workbook.bin'] ? 'xls' : f['ppt/presentation.xml'] ? 'pptx' : k;
  if (f.mimetype && f['content.xml']) { const m = f.mimetype.asText(); if (/opendocument\.spreadsheet/.test(m)) return 'xls'; if (/opendocument\.(text|presentation|graphics)/.test(m)) return 'odf'; }
  return k;
}

// ---------- pictures ----------
const aifFit = (w, h, edge = AIF.EDGE, mp = AIF.MP) => { const k = Math.min(1, edge / Math.max(w, h), Math.sqrt(mp / (w * h))); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
const aifJpg = (cv, q = .88) => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('canvas')), 'image/jpeg', q));
function aifCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; return [c, g]; }
async function aifShrink(blob, edge, mp) { const im = await createImageBitmap(blob); const [w, h] = aifFit(im.width, im.height, edge, mp), [c, g] = aifCanvas(w, h); g.drawImage(im, 0, 0, w, h); im.close(); const b = await aifJpg(c); b._w = w; b._h = h; return b; }
function aifTurned(u) {   // a phone photo stored on its side
  if (u[0] !== 0xff || u[1] !== 0xd8) return false; const i = aifBin(u.subarray(0, 65536)).indexOf('Exif\0\0'); if (i < 0) return false; const d = new DataView(u.buffer, u.byteOffset + i + 6, Math.min(65536, u.length - i - 6));
  try { const le = d.getUint16(0) === 0x4949, p = d.getUint32(4, le), n = d.getUint16(p, le); for (let k = 0; k < n; k++) if (d.getUint16(p + 2 + 12 * k, le) === 0x112) return d.getUint16(p + 10 + 12 * k, le) > 1; } catch (e) { /* no direction written */ } return false;
}
async function aifPic(name, blob, min = 0) {   // a clear small picture goes as it is
  let im; try { im = await createImageBitmap(blob); } catch (e) { return null; } const w = im.width, h = im.height; im.close(); if (Math.max(w, h) < min || Math.min(w, h) < min / 4) return false;
  const type = /^image\/(png|jpeg|gif|webp)$/.test(blob.type) ? blob.type : ''; if (type && blob.size < 3e6 && Math.max(w, h) <= AIF.EDGE && w * h <= AIF.MP && !(type === 'image/jpeg' && aifTurned(new Uint8Array(await blob.arrayBuffer())))) return { name, type, blob, w, h };
  const b = await aifShrink(blob); return { name, type: 'image/jpeg', blob: b, w: b._w, h: b._h };
}
const aifMime = u => u[0] === 0x89 ? 'image/png' : u[0] === 0xff ? 'image/jpeg' : u[0] === 0x47 ? 'image/gif' : u[0] === 0x52 ? 'image/webp' : u[0] === 0x42 ? 'image/bmp' : '';
async function aifTif(name, u) {
  await loadScript('viewer/utif.min.js'); let pages; try { pages = UTIF.decode(u).filter(p => p.t256); } catch (e) { aifNo('صورة TIFF تالفة', 'Damaged TIFF picture'); }
  const out = []; for (const p of pages.slice(0, 10)) { UTIF.decodeImage(u, p); if (!p.width || !p.height || p.width * p.height > 2e8) continue; const c0 = document.createElement('canvas'); c0.width = p.width; c0.height = p.height; c0.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(p)), p.width, p.height), 0, 0);
    const [w, h] = aifFit(p.width, p.height), [c, g] = aifCanvas(w, h); g.drawImage(c0, 0, 0, w, h); out.push({ name: `${name} — page ${out.length + 1}`, type: 'image/jpeg', blob: await aifJpg(c), w, h }); }
  if (!out.length) aifNo('صورة TIFF مش بتتقري', 'This TIFF cannot be read'); return { parts: out, note: pages.length > 10 ? L(`أول 10 صفحات من ${pages.length}`, `first 10 of ${pages.length} pages`) : '' };
}

// ---------- PDF: as it is; large scanned sheets also enlarged; a PDF over the size limit goes as page pictures + its text ----------
async function aifPdf(name, u, big) {
  await loadScript('ocr/pdf.min.js'); const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = 'ocr/pdf.worker.min.js';
  let d; try { d = await lib.getDocument({ data: u.slice(), isEvalSupported: false }).promise; } catch (e) { if (/password/i.test(e.name + e.message)) aifNo('ملف PDF عليه باسوورد. ابعته من غير باسوورد', 'The PDF has a password. Send it without one'); aifNo('ملف PDF تالف', 'Damaged PDF'); }
  const N = d.numPages, parts = [], draw = async (pg, box, edge = AIF.EDGE) => { const v1 = pg.getViewport({ scale: 1 }), W = v1.width * (box[2] - box[0]), H = v1.height * (box[3] - box[1]), k = Math.min(edge / Math.max(W, H), Math.sqrt(AIF.MP / (W * H))), [c, g] = aifCanvas(Math.round(W * k), Math.round(H * k));
    const vp = pg.getViewport({ scale: k, offsetX: -v1.width * box[0] * k, offsetY: -v1.height * box[1] * k }); await pg.render({ canvasContext: g, viewport: vp }).promise; return { type: 'image/jpeg', blob: await aifJpg(c), w: c.width, h: c.height }; };
  const text = async pg => (await pg.getTextContent()).items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim();
  try {
    if (u.length > big || N > 100) { const T = [], P = Math.min(N, 12); for (let i = 1; i <= Math.min(N, 200); i++) T.push(`[page ${i}]\n${await text(await d.getPage(i))}`);
      for (let i = 1; i <= P; i++) parts.push({ name: `${name} — page ${i}`, ...await draw(await d.getPage(i), [0, 0, 1, 1]) });
      if (T.some(t => t.length > 40)) parts.unshift({ name: `${name} — text of the pages`, text: T.join('\n') });
      return { parts, note: N > P ? L(`ملف كبير: اتقرت صور أول ${P} صفحة${T.some(t => t.length > 40) ? ` وكلام ${Math.min(N, 200)} صفحة` : ''} من ${N}`, `large file: pictures of the first ${P} pages${T.some(t => t.length > 40) ? ` and the text of ${Math.min(N, 200)} pages` : ''} of ${N}`) : '' }; }
    parts.push({ name, type: 'application/pdf', blob: new Blob([u], { type: 'application/pdf' }), pages: N });
    // a scanned A2 or larger sheet: its small numbers are lost when the whole page becomes one picture
    let z = 0; for (let i = 1; i <= Math.min(N, 12) && z < 2; i++) { const pg = await d.getPage(i), v = pg.getViewport({ scale: 1 }); if (Math.max(v.width, v.height) < 1500 || (await text(pg)).length > 60) continue; z++;
      for (const [n, b] of [['top left', [0, 0, .53, .53]], ['top right', [.47, 0, 1, .53]], ['bottom left', [0, .47, .53, 1]], ['bottom right', [.47, .47, 1, 1]]]) parts.push({ name: `${name} — page ${i}, ${n} quarter enlarged`, extra: true, ...await draw(pg, b) }); }
    return { parts };
  } finally { d.destroy(); }
}

// ---------- AutoCAD: read by the drawing viewer's own page, off the screen ----------
async function aifCad(name, u, o) {
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-3000px;top:0;width:1000px;height:700px;opacity:0;pointer-events:none'; document.body.appendChild(host); let F;
  const lim = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new AifWhy(L('الرسمة كبيرة وخدت وقت أطول من المسموح', 'The drawing is large and took too long'))), ms); })]).finally(() => clearTimeout(t)); };
  try { F = await cadFrame(host); await lim(F.call('open', { bytes: u.slice(), name: /\.dxf$/i.test(name) ? name : aifKind(name, u) === 'dxf' ? name + '.dxf' : name }), 120000).catch(e => { if (e instanceof AifWhy) throw e; aifNo('ملف الأوتوكاد ما فتحش. ابعته DXF أو PDF', 'The drawing did not open. Send it as DXF or PDF'); });
    const x = await lim(F.call('read', { opt: { pics: o.pics || 8 } }), 120000);
    if (!x.texts && !x.dims && !x.pics.length) aifNo('الرسمة فاضية (ممكن تكون مربوطة بملفات XREF ما اتبعتتش)', 'The drawing is empty (it may point to XREF files that were not sent)');
    return { parts: [{ name: `${name} — texts and dimensions of the drawing`, text: x.text }, ...x.pics.map(p => ({ name: `${name} — ${p.name}`, type: 'image/png', blob: new Blob([p.bytes], { type: 'image/png' }), extra: /quarter/.test(p.name) }))],
      note: [x.full ? '' : L('الكلام كتير واتقرا جزء منه', 'very long, part of the texts was read'), x.skippedPics ? L(`${x.skippedPics} صورة من الرسمة ما اتبعتتش`, `${x.skippedPics} pictures of the drawing were left out`) : ''].filter(Boolean).join(' · ') };
  } finally { F?.close(); host.remove(); }
}

// ---------- Office ----------
async function aifXls(name, u, o) {
  await needXlsx(); let wb; try { wb = XLSX.read(u, { type: 'array', cellDates: true }); } catch (e) { aifNo(/password|encrypt/i.test(e.message) ? 'ملف الإكسل عليه باسوورد' : 'ملف الإكسل ما فتحش', /password|encrypt/i.test(e.message) ? 'The Excel file has a password' : 'The Excel file did not open'); }
  const T = []; let cut = false; for (const sn of wb.SheetNames.slice(0, 30)) { const ws = wb.Sheets[sn], R = [], at = {}; if (!ws?.['!ref']) continue; const hid = (wb.Workbook?.Sheets || []).find(s => s.name === sn)?.Hidden;
    for (const k of Object.keys(ws)) { if (k[0] === '!') continue; const c = ws[k], v = String(c.w ?? c.v ?? '').trim() || (c.f ? `(formula ${c.f}, no saved result)` : ''); if (!v) continue; const p = XLSX.utils.decode_cell(k); (at[p.r] = at[p.r] || []).push([p.c, `${k}=${v.replace(/\s+/g, ' ')}`]); }
    const rows = Object.keys(at).map(Number).sort((a, b) => a - b); for (const r of rows.slice(0, 1500)) R.push(at[r].sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' | ')); if (rows.length > 1500) { cut = true; R.push(`… ${rows.length - 1500} more rows`); }
    if (R.length) T.push(`## Sheet "${sn}"${hid ? ' (hidden)' : ''}\n${R.join('\n')}`); }
  if (wb.SheetNames.length > 30) cut = true;
  const parts = T.length ? [{ name: `${name} — cells`, text: T.join('\n\n') }] : []; let note = '';
  if (u[0] === 0x50) { const m = await aifMedia(name, await aifZip(u), /^xl\/media\//, o); parts.push(...m.parts); note = m.note; }
  if (!parts.length) aifNo('ملف الإكسل فاضي', 'The Excel file is empty'); return { parts, note: [cut ? L('شيت طويل واتقرا جزء منه', 'long sheet, part of it was read') : '', note].filter(Boolean).join(' · ') };
}
async function aifMedia(name, z, re, o) {   // pictures pasted into Excel / Word / PowerPoint (logos and icons are left out)
  const parts = []; let odd = 0, more = 0; const fs = Object.keys(z.files).filter(n => re.test(n) && !z.files[n].dir).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const n of fs) { const u = z.files[n].asUint8Array(), k = aifKind(n, u); if (['img', 'bmp', 'tif'].includes(k)) { if (parts.length >= (o.pics || 8)) { more++; continue; }
      if (k === 'tif') { try { parts.push(...(await aifTif(`${name} — ${aifBase(n)}`, u)).parts.slice(0, 2)); } catch (e) { odd++; } continue; }
      const p = await aifPic(`${name} — picture inside the file (${aifBase(n)})`, new Blob([u], { type: aifMime(u) }), 260); if (p) parts.push(p); else if (p === null) odd++; } else if (/\.(emf|wmf)$/i.test(n)) odd++; }
  return { parts, note: [odd ? L(`${odd} صورة جوه الملف بصيغة ما بتتقريش (EMF / WMF)`, `${odd} pictures inside are in a form that cannot be read (EMF / WMF)`) : '', more ? L(`${more} صورة زيادة ما اتبعتتش`, `${more} more pictures were left out`) : ''].filter(Boolean).join(' · ') };
}
const aifW = (n, out = []) => { for (const c of n.childNodes) { const t = c.localName; if (t === 't') out.push(c.textContent); else if (t === 'tab') out.push('\t'); else if (t === 'br' || t === 'cr') out.push('\n'); else if (t === 'del' || t === 'instrText' || t === 'pPr' || t === 'rPr' || t === 'Fallback') continue;
  else if (t === 'tbl') { for (const r of c.childNodes) if (r.localName === 'tr') out.push([...r.childNodes].filter(x => x.localName === 'tc').map(x => aifW(x).join('').replace(/\s*\n\s*/g, ' / ').replace(/[ /]+$/, '').trim()).join(' | ') + '\n'); out.push('\n'); } else if (t === 'p') { aifW(c, out); out.push('\n'); } else if (c.childNodes?.length) aifW(c, out); } return out; };
async function aifDocx(name, u, o, dep) {
  const z = await aifZip(u), T = []; const main = z.file('word/document.xml'); if (!main) aifNo('ملف الوورد ما فتحش', 'The Word file did not open');
  for (const n of ['word/document.xml', ...Object.keys(z.files).filter(n => /^word\/(header|footer|footnotes|endnotes)\d*\.xml$/.test(n))]) { const t = aifW(aifXml(z.file(n).asText())).join('').replace(/\n{3,}/g, '\n\n').trim(); if (t) T.push(n === 'word/document.xml' ? t : `[${aifBase(n).replace(/\d*\.xml/, '')}] ${t}`); }
  const m = await aifMedia(name, z, /^word\/media\//, o), parts = [...(T.length ? [{ name: `${name} — text`, text: [...new Set(T)].join('\n\n') }] : []), ...m.parts];
  for (const n of Object.keys(z.files).filter(n => /^word\/embeddings\/.+\.(xlsx|xls|docx)$/i.test(n)).slice(0, 5)) try { parts.push(...(await aifOne(`${name} › ${aifBase(n)}`, z.files[n].asUint8Array(), o, dep + 1)).parts); } catch (e) { /* the shown copy is in the text or pictures */ }
  if (!parts.length) aifNo('ملف الوورد فاضي', 'The Word file is empty'); return { parts, note: m.note };
}
async function aifPptx(name, u, o) {
  const z = await aifZip(u), S0 = Object.keys(z.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const T = S0.map((n, i) => `[slide ${i + 1}]\n` + aifTag(aifXml(z.file(n).asText()), 'p').map(p => aifTag(p, 't').map(t => t.textContent).join('')).filter(Boolean).join('\n'));
  const m = await aifMedia(name, z, /^ppt\/media\//, o); if (!T.length && !m.parts.length) aifNo('ملف الباوربوينت ما فتحش', 'The PowerPoint file did not open'); return { parts: [{ name: `${name} — slides text`, text: T.join('\n\n') }, ...m.parts], note: m.note };
}
// LibreOffice / Google Docs files (.odt / .odp)
const aifO = (n, out = []) => { for (const c of n.childNodes) { if (c.nodeType === 3) { out.push(c.nodeValue); continue; } if (c.nodeType !== 1) continue; const t = c.localName;
  if (t === 's') out.push(' '.repeat(Math.min(80, +c.getAttribute('text:c') || 1))); else if (t === 'tab') out.push('\t'); else if (t === 'line-break') out.push('\n'); else if (t === 'annotation' || t === 'tracked-changes') continue;
  else if (t === 'table-row') out.push([...c.childNodes].filter(x => /table-cell$/.test(x.localName || '')).map(x => aifO(x).join('').replace(/\s*\n\s*/g, ' / ').replace(/[ /]+$/, '').trim()).join(' | ') + '\n');
  else { if (t === 'page') out.push('\n[slide]\n'); aifO(c, out); if (t === 'p' || t === 'h') out.push('\n'); } } return out; };
async function aifOdf(name, u, o) {
  const z = await aifZip(u), T = [];
  const text = /opendocument\.text/.test(z.files.mimetype.asText());   // the master page of slides holds only empty boxes
  for (const [n, tag, head] of [['content.xml', 'body', ''], ...(text ? [['styles.xml', 'master-styles', '[header and footer] ']] : [])]) { const f = z.file(n); if (!f) continue; const t = aifTag(aifXml(f.asText()), tag).map(e => aifO(e).join('')).join('\n').replace(/\n{3,}/g, '\n\n').trim(); if (t) T.push(head + t); }
  const m = await aifMedia(name, z, /^Pictures\//, o), parts = [...(T.length ? [{ name: `${name} — text`, text: T.join('\n\n') }] : []), ...m.parts];
  if (!parts.length) aifNo('الملف فاضي أو عليه باسوورد', 'The file is empty or has a password'); return { parts, note: m.note };
}
// pictures inside old Word / PowerPoint: each one sits behind a small record header, JPEG (F01D, F02A) or PNG (F01E)
async function aifBlips(name, streams, o) {
  const parts = [], seen = new Set(); let more = 0;
  for (const u of streams) { if (!u) continue; const d = new DataView(u.buffer, u.byteOffset, u.byteLength);
    for (let p = 0; p + 33 < u.length; p++) { if (u[p + 3] !== 0xf0 || (u[p + 2] !== 0x1d && u[p + 2] !== 0x1e && u[p + 2] !== 0x2a)) continue;
      const len = d.getUint32(p + 4, true), end = p + 8 + len, at = p + 8 + (d.getUint16(p, true) & 16 ? 33 : 17); if (end > u.length || at + 8 > end) continue;
      const type = u[at] === 0xff && u[at + 1] === 0xd8 ? 'image/jpeg' : u[at] === 0x89 && u[at + 1] === 0x50 ? 'image/png' : ''; if (!type) continue;
      const b = u.slice(at, end), key = `${b.length}:${b.subarray(-64).join()}`; p = end - 1; if (seen.has(key)) continue; seen.add(key);
      if (parts.length >= (o.pics || 8)) { more++; continue; }
      const pic = await aifPic(`${name} — picture inside the file (${seen.size})`, new Blob([b], { type }), 260); if (pic) parts.push(pic); } }
  return { parts, note: more ? L(`${more} صورة زيادة ما اتبعتتش`, `${more} more pictures were left out`) : '' };
}
// old Office files (.doc / .xls / .ppt) and Outlook messages (.msg)
async function aifOle(name, u, o, dep) {
  await needXlsx(); let c; try { c = XLSX.CFB.read(u, { type: 'array' }); } catch (e) { aifNo('الملف تالف', 'The file is damaged'); }
  // the file's own streams are the ones at its root: a table or chart pasted into Word keeps its own "Workbook" deeper inside
  const at = n => c.FullPaths.indexOf(c.FullPaths[0] + n), has = n => at(n) >= 0, get = n => { const i = at(n); return i < 0 || !c.FileIndex[i].content?.length ? null : new Uint8Array(c.FileIndex[i].content); };
  if (has('EncryptedPackage')) aifNo('الملف عليه باسوورد', 'The file has a password'); if (!has('WordDocument') && !has('PowerPoint Document') && (has('Workbook') || has('Book'))) return aifXls(name, u, o);
  const v = u8 => new DataView(u8.buffer, u8.byteOffset, u8.byteLength), w16 = b => new TextDecoder('utf-16le').decode(b);
  if (has('WordDocument')) { const w = get('WordDocument'), d = v(w), fl = d.getUint16(10, true); if (fl & 0x100) aifNo('ملف الوورد عليه باسوورد', 'The Word file has a password'); const tb = get(fl & 0x200 ? '1Table' : '0Table'); let t = '';
    try { let p = d.getUint32(0x1a2, true); const end = p + d.getUint32(0x1a6, true), q = v(tb); while (p < end && tb[p] === 1) p += 3 + q.getUint16(p + 1, true); const len = q.getUint32(p + 1, true), n = (len - 4) / 12, a = p + 5;
      for (let i = 0; i < n; i++) { const cnt = q.getUint32(a + 4 * (i + 1), true) - q.getUint32(a + 4 * i, true), fc = q.getUint32(a + 4 * (n + 1) + 8 * i + 2, true), at = fc & 0x3fffffff; t += fc & 0x40000000 ? new TextDecoder('windows-1252').decode(w.subarray(at / 2, at / 2 + cnt)) : w16(w.subarray(at, at + cnt * 2)); }
    } catch (e) { aifNo('ملف الوورد القديم ما اتقراش. احفظه docx', 'This old Word file could not be read. Save it as docx'); }
    t = t.replace(/\x13[^\x14\x15]*\x14?/g, '').replace(/\x07/g, ' | ').replace(/[\r\x0b\x0c]/g, '\n').replace(/[\x00-\x08\x0e-\x1f]/g, '').replace(/\n{3,}/g, '\n\n').trim(); const m = await aifBlips(name, [get('Data'), w, tb], o), parts = [...(t ? [{ name: `${name} — text`, text: t }] : []), ...m.parts];
    const inner = c.FullPaths.map((p, i) => [p, i]).filter(([p, i]) => /\/ObjectPool\/[^/]+\/(Workbook|Book)$/i.test(p) && c.FileIndex[i].content?.length).slice(0, 5);
    for (let k = 0; k < inner.length; k++) try { parts.push(...(await aifXls(`${name} › table ${k + 1}`, new Uint8Array(c.FileIndex[inner[k][1]].content), o)).parts); } catch (e) { /* the shown copy is in the text or pictures */ }
    if (!parts.length) aifNo('ملف الوورد فاضي', 'The Word file is empty');
    return { parts, note: [L('وورد قديم (doc): الرسومات المعمولة جوه الوورد نفسه ما بتتقريش', 'old Word (doc): drawings made inside Word itself are not read'), m.note].filter(Boolean).join(' · ') }; }
  if (has('PowerPoint Document')) { const w = get('PowerPoint Document'), d = v(w), T = []; const go = (p, end) => { while (p + 8 <= end) { const ver = d.getUint16(p, true) & 15, ty = d.getUint16(p + 2, true), n = d.getUint32(p + 4, true), s = p + 8; if (s + n > end) break; if (ty === 0x3f8 || ty === 0xff0) { /* the master page */ } else if (ver === 15) go(s, s + n); else if (ty === 0xfa0) T.push(w16(w.subarray(s, s + n))); else if (ty === 0xfa8) T.push(new TextDecoder('windows-1252').decode(w.subarray(s, s + n))); p = s + n; } }; go(0, w.length);
    const m = await aifBlips(name, [get('Pictures')], o), parts = [...(T.length ? [{ name: `${name} — slides text`, text: [...new Set(T)].join('\n').replace(/\r/g, '\n') }] : []), ...m.parts];
    if (!parts.length) aifNo('ملف الباوربوينت القديم ما اتقراش. احفظه pptx أو PDF', 'This old PowerPoint file could not be read. Save it as pptx or PDF'); return { parts, note: m.note }; }
  const P = c.FullPaths, str = (dir, id) => { for (const [k, f] of [['001F', w16], ['001E', aifText]]) { const i = P.findIndex(p => p === `${dir}__substg1.0_${id}${k}`); if (i >= 0 && c.FileIndex[i].content?.length) return f(new Uint8Array(c.FileIndex[i].content)); } return ''; }, root = P[0];
  if (P.some(p => /__substg1\.0_/.test(p))) { const parts = [], notes = [], html = str(root, '1013'); const txt = str(root, '1000') || (html ? aifHtml(html) : ''); parts.push({ name: `${name} — e-mail`, text: `From: ${str(root, '0C1A')} ${str(root, '5D01') || str(root, '0C1F')}\nTo: ${str(root, '0E04')}\nSubject: ${str(root, '0037')}\n\n${txt}` });
    for (const dir of [...new Set(P.map(p => (p.match(/^.*__attach_version1\.0_#[0-9A-F]+\//i) || [])[0]).filter(x => x && x.split('__attach').length === 2))]) { const i = P.findIndex(p => p === `${dir}__substg1.0_37010102`), n = str(dir, '3707') || str(dir, '3704') || 'attachment'; if (i < 0 || !c.FileIndex[i].content?.length) continue; await aifInto(parts, notes, `${name} › ${n}`, new Uint8Array(c.FileIndex[i].content), o, dep); }
    return { parts, notes }; }
  aifNo('نوع الملف ده مش مدعوم', 'This kind of file is not supported');
}
const aifHtml = h => { const d = new DOMParser().parseFromString(String(h).replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '$&\n').replace(/<\/t[dh]>/gi, '$& | '), 'text/html'); d.querySelectorAll('script,style,head').forEach(x => x.remove()); return (d.body?.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim(); };
function aifRtf(s) { const cp = (s.match(/\\ansicpg(\d+)/) || [])[1] || '1252'; let dec; try { dec = new TextDecoder('windows-' + cp); } catch (e) { dec = new TextDecoder('windows-1252'); }
  let out = '', skip = 0, uc = 0; const st = []; const re = /\\'([0-9a-f]{2})|\\u(-?\d+) ?|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|([^\\{}]+)/gi; let m;
  while ((m = re.exec(s))) { if (m[6] === '{') { st.push(skip); if (/^\s*(\\\*|\\(fonttbl|colortbl|stylesheet|info|pict|header|footer|themedata|object)\b)/.test(s.slice(re.lastIndex, re.lastIndex + 20))) skip = 1; } else if (m[6] === '}') skip = st.pop() || 0; else if (skip) continue;
    else if (m[1]) { if (uc) { uc--; continue; } out += dec.decode(new Uint8Array([parseInt(m[1], 16)])); } else if (m[2]) { out += String.fromCharCode((+m[2] + 65536) % 65536); uc = 1; } else if (m[3]) { uc = 0; if (/^(par|line|row|sect|page)$/.test(m[3])) out += '\n'; else if (m[3] === 'tab') out += '\t'; else if (m[3] === 'cell') out += ' | '; } else if (m[5]) { if (/[\\{}]/.test(m[5])) out += m[5]; else if (m[5] === '~') out += ' '; } else if (m[7]) { let t = m[7].replace(/[\r\n]/g, ''); if (uc && t[0] === '?') t = t.slice(1); uc = 0; out += t; } }
  return out.replace(/\n{3,}/g, '\n\n').trim(); }

// ---------- e-mails ----------
async function aifEml(name, u, o, dep) {
  const bin = aifBin(u), parts = [], notes = [], bytes = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), b64 = s => { try { return bytes(atob(s.replace(/[^A-Za-z0-9+/=]/g, ''))); } catch (e) { return new Uint8Array(); } }, qp = s => bytes(s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))));
  const dec = (b, cs) => { try { return new TextDecoder(cs || 'utf-8').decode(b); } catch (e) { return aifText(b); } }, word = s => { const t = String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (m, c, k, x) => dec(k.toLowerCase() === 'b' ? b64(x) : qp(x.replace(/_/g, ' ')), c)); return /[\x80-\xff]/.test(t) && !/[^\x00-\xff]/.test(t) ? aifText(bytes(t)) : t; };
  const head = s => { const i = s.search(/\r?\n\r?\n/), h = (i < 0 ? s : s.slice(0, i)).replace(/\r?\n[ \t]+/g, ' '), H = {}; h.split(/\r?\n/).forEach(l => { const m = l.match(/^([\w-]+):\s*(.*)$/); if (m && !H[m[1].toLowerCase()]) H[m[1].toLowerCase()] = m[2]; }); return [H, i < 0 ? '' : s.slice(i).replace(/^\r?\n\r?\n/, '')]; };
  const par = (s, k) => { const m = String(s || '').match(new RegExp(`${k}\\*?\\d*\\*?=(?:"([^"]*)"|([^;\\s]+))`, 'i')); let v = m ? m[1] ?? m[2] : ''; if (/^[\w-]+'[^']*'/.test(v)) { try { v = decodeURIComponent(v.replace(/^[\w-]+'[^']*'/, '')); } catch (e) { /* as it is */ } } return word(v); };
  const T = []; const go = async (s, d) => { const [H, b] = head(s), ct = H['content-type'] || 'text/plain', bd = par(ct, 'boundary'); if (/^multipart\//i.test(ct) && bd && d < 8) { const ps = b.split(new RegExp(`(?:^|\\r?\\n)--${bd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?=\\r?\\n|$)`)).slice(1).map(x => x.replace(/^\r?\n/, '')).filter(x => x.trim()); if (/alternative/i.test(ct)) { const pl = ps.find(x => /^content-type:\s*text\/plain/im.test(x.slice(0, 600))); for (const x of ps) if (!pl || x === pl || !/^content-type:\s*text\//im.test(x.slice(0, 600))) await go(x, d + 1); } else for (const x of ps) await go(x, d + 1); return; }
    const e = (H['content-transfer-encoding'] || '').toLowerCase(), raw = /base64/.test(e) ? b64(b) : /quoted/.test(e) ? qp(b) : bytes(b), fn = par(H['content-disposition'], 'filename') || par(ct, 'name');
    if (fn || !/^text\//i.test(ct)) { if (raw.length) await aifInto(parts, notes, `${name} › ${fn || 'attachment'}`, raw, o, dep, /^image\//i.test(ct) && /inline/i.test(H['content-disposition'] || '') ? 260 : 0); return; }
    const t = dec(raw, par(ct, 'charset')); T.push(/html/i.test(ct) ? aifHtml(t) : t); };
  const [H] = head(bin); await go(bin, 0); parts.unshift({ name: `${name} — e-mail`, text: `From: ${word(H.from)}\nTo: ${word(H.to)}\nDate: ${H.date || ''}\nSubject: ${word(H.subject)}\n\n${T.join('\n\n')}` }); return { parts, notes };
}
// a file inside a file: its own failure never stops the others
async function aifInto(parts, notes, name, u, o, dep, min = 0) { try { const r = await aifOne(name, u, o, dep + 1, min); parts.push(...r.parts); notes.push(...(r.notes || []), { name, note: r.note || '', ok: r.parts.length > 0 }); } catch (e) { notes.push({ name, why: e instanceof AifWhy ? e.message : L('الملف ما اتقراش', 'The file could not be read'), ok: false }); if (!(e instanceof AifWhy)) console.warn(name, e); } }
function aifIfc(name, s) {   // IFC: what it holds, levels, grids and sections (the geometry itself is not read)
  const x2 = t => t.replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (m, h) => h.match(/.{4}/g).map(c => String.fromCharCode(parseInt(c, 16))).join('')).replace(/''/g, "'"), all = re => [...s.matchAll(re)], cnt = {}, pr = {};
  all(/=\s*IFC(COLUMN|BEAM|MEMBER|PLATE|SLAB|WALL\w*|DOOR|WINDOW|STAIR\w*|ROOF|FOOTING|ELEMENTASSEMBLY|CURTAINWALL|RAILING|MECHANICALFASTENER)\(/gi).forEach(m => { cnt[m[1].toUpperCase()] = (cnt[m[1].toUpperCase()] || 0) + 1; });
  all(/=\s*IFC\w+PROFILEDEF\(\.\w+\.,'((?:[^']|'')*)'/gi).forEach(m => { const k = x2(m[1]); pr[k] = (pr[k] || 0) + 1; }); const names = t => all(new RegExp(`=\\s*IFC${t}\\('[^']*',[^,]*,'((?:[^']|'')*)'`, 'gi')).map(m => x2(m[1]));
  return [`IFC model. Only its lists are given here, not its geometry.`, `Project: ${names('PROJECT').join(', ')}; building: ${names('BUILDING').join(', ')}`, `Length unit: ${(s.match(/IFCSIUNIT\(\*,\.LENGTHUNIT\.,([^,]*),\.(\w+)\./i) || []).slice(1).join(' ')}`,
    `Levels: ${all(/=\s*IFCBUILDINGSTOREY\(([\s\S]*?)\);/gi).map(m => `${x2((m[1].match(/^'[^']*',[^,]*,'((?:[^']|'')*)'/) || [])[1] || '')} at ${(m[1].match(/(-?[\d.]+(?:E[-+]?\d+)?)\s*$/i) || [])[1] ?? '?'}`).join('; ')}`, `Grid axes: ${all(/=\s*IFCGRIDAXIS\('((?:[^']|'')*)'/gi).map(m => x2(m[1])).slice(0, 200).join(', ')}`,
    `Elements: ${Object.entries(cnt).map(([k, n]) => `${k} ${n}`).join(', ')}`, `Profiles: ${Object.keys(pr).slice(0, 200).join(', ')}`].join('\n'); }

// ---------- voice messages: turned into text by the server function "transcribe" (the AI itself does not take sound) ----------
const _aifHeard = new Map();
async function aifAudio(name, u) {
  const key = `${name}|${u.length}`; let text = _aifHeard.get(key);
  if (text == null) {
    if (u.length > 25 * 1048576) aifNo('التسجيل أكبر من 25 ميجا. قسّمه', 'The recording is over 25 MB. Split it');
    // the speech service goes by the extension: WhatsApp's .opus is an ogg file
    const h = String.fromCharCode(...u.subarray(0, 12)), ext = h.startsWith('OggS') ? 'ogg' : h.startsWith('fLaC') ? 'flac' : h.startsWith('RIFF') ? 'wav' : h.slice(4, 8) === 'ftyp' ? 'm4a' : h.startsWith('\x1a\x45') ? 'webm' : 'mp3';
    const fd = new FormData(); fd.append('file', new File([u], `voice.${ext}`, { type: `audio/${ext === 'm4a' ? 'mp4' : ext === 'mp3' ? 'mpeg' : ext}` }));
    let r; try { r = await S.sb.functions.invoke('transcribe', { body: fd }); } catch (e) { r = { error: e }; }
    const why = r.data?.error;
    if (why === 'NO_KEY' || r.error?.context?.status === 404) aifNo('تحويل الصوت لكلام لسه ما اتفعلش', 'Voice to text is not switched on yet');
    if (why === 'BAD_KEY') aifNo('مفتاح خدمة الصوت مش شغال', 'The key of the speech service does not work');
    if (why === 'BUSY') aifNo('خدمة الصوت وصلت لحدها دلوقتي. جرّب كمان شوية', 'The speech service reached its limit. Try again later');
    if (why) aifNo(why, why);
    if (r.error || typeof r.data?.text !== 'string') aifNo('التسجيل ما اتحولش لكلام. جرّب تاني', 'The recording could not be turned into text. Try again');
    text = r.data.text; _aifHeard.set(key, text);
  }
  if (!text) aifNo('التسجيل مفيهوش كلام مسموع', 'No speech heard in the recording');
  return { parts: [{ name: `${name} — voice message, as text`, text: `[A voice message, turned into text by speech recognition. Words and numbers may be misheard: mark any figure taken from it as to be confirmed.]\n${text}` }], note: L('رسالة صوتية اتحولت لكلام', 'voice message turned into text') };
}

// ---------- one file → parts {name, type, blob} or {name, text} ----------
async function aifOne(name, u, o, dep = 0, min = 0) {
  let k = aifKind(name, u); const txt = t => ({ parts: [{ name, text: t }] });
  if (['zip', 'docx', 'xls', 'pptx'].includes(k) && u[0] === 0x50) k = await aifOffice(u, k);
  if (k === 'odf') return aifOdf(name, u, o);
  if (k === 'empty') aifNo('الملف فاضي (صفر بايت)', 'The file is empty (zero bytes)');
  if (k === 'pdf') return aifPdf(name, u, o.big || 12 * 1048576);
  if (k === 'dwg' || k === 'dxf') return aifCad(name, u, o);
  if (k === 'olddwg') aifNo('نسخة أوتوكاد قديمة جداً. احفظه بنسخة أحدث أو PDF', 'A very old AutoCAD version. Save it as a newer one or PDF');
  if (['img', 'bmp', 'heic'].includes(k)) { const p = await aifPic(name, new Blob([u], { type: k === 'heic' ? 'image/heic' : aifMime(u) }), min); if (p === false) return { parts: [] }; if (!p) aifNo(k === 'heic' ? 'صورة آيفون HEIC مش بتفتح على الجهاز ده. ابعتها JPG' : 'الصورة تالفة', k === 'heic' ? 'This device cannot open an iPhone HEIC picture. Send it as JPG' : 'Damaged picture'); return { parts: [p] }; }
  if (k === 'tif') return aifTif(name, u);
  if (k === 'audio') return aifAudio(name, u);
  if (k === 'xls') return aifXls(name, u, o); if (k === 'docx') return aifDocx(name, u, o, dep); if (k === 'pptx') return aifPptx(name, u, o); if (k === 'ole') return aifOle(name, u, o, dep);
  if (k === 'eml') return aifEml(name, u, o, dep); if (k === 'rtf') return txt(aifRtf(aifBin(u))); if (k === 'html') return txt(aifHtml(aifText(u))); if (k === 'ifc') return { ...txt(aifIfc(name, aifText(u))), note: L('IFC: المناسيب والمحاور والقطاعات بس، مش أبعاد الموديل', 'IFC: levels, grids and sections only, not the model geometry') };
  if (k === 'text') return txt(aifText(u));
  if (k === 'zip' || k === 'rar') { if (dep > 2) aifNo('ملفات مضغوطة جوه بعضها أكتر من اللازم', 'Archives inside archives, too deep'); let fs; try { fs = await unpackBytes(name + (k === 'zip' ? '.zip' : '.rar'), u, 3); } catch (e) { aifNo('الملف المضغوط ما فتحش أو عليه باسوورد', 'The archive did not open or has a password'); }
    fs = fs.filter(f => !/(^|\/)(__MACOSX|\.)|desktop\.ini$|thumbs\.db$|\.(dwl2?|bak|ctb|shx|log)$/i.test(f.name)); if (!fs.length) aifNo('الملف المضغوط فاضي', 'The archive is empty'); const parts = [], notes = []; for (const f of fs.slice(0, 40)) await aifInto(parts, notes, `${name} › ${f.name}`, f.bytes, o, dep); fs.slice(40).forEach(f => notes.push({ name: `${name} › ${f.name}`, ok: false, why: L('أكتر من 40 ملف في الملف المضغوط', 'More than 40 files in the archive') })); return { parts, notes }; }
  const x = aifExt(name); if (k === '7z') aifNo('ملفات 7z مش مدعومة. اضغطها ZIP أو RAR', '7z is not supported. Use ZIP or RAR'); if (k === 'media') aifNo('فيديو أو صيغة صوت مش مدعومة. ابعت صور أو تسجيل ogg / m4a / mp3', 'Video, or a sound format that is not supported. Send pictures, or an ogg / m4a / mp3 recording');
  if (['rvt', 'skp', 'nwd', 'nwc', 'db1', '3dm', 'max', 'dgn', 'dwf', 'rfa'].includes(x)) aifNo(`ملف ${x.toUpperCase()} محتاج برنامجه. ابعته DWG أو PDF`, `${x.toUpperCase()} needs its own program. Send it as DWG or PDF`);
  aifNo('نوع الملف ده مش مدعوم. ابعته PDF', 'This kind of file is not supported. Send it as PDF');
}

// ---------- all the files of one request, inside the limits of one reading ----------
// → { files: [{name, type, blob}], read: [{name, note}], skipped: [{name, why}] }
const _aifMemo = new WeakMap();
async function aiPack(items, o = {}) {
  if (!o.fresh && _aifMemo.has(items)) return _aifMemo.get(items);
  const read = [], skipped = [], got = [], n = items.length; const opt = { pics: n > 6 ? 4 : 8, big: Math.max(3 * 1048576, Math.min(12 * 1048576, AIF.MAX / Math.max(1, Math.min(n, 4)) * 1.4)) };
  for (let i = 0; i < n; i++) { const x = items[i], name = aifBase(x.name) || `file ${i + 1}`; o.onProgress?.(i + 1, n, name);
    try { const u = new Uint8Array(await x.blob.arrayBuffer()), r = await aifOne(name, u, opt); got.push({ name, r }); } catch (e) { if (!(e instanceof AifWhy)) console.warn(name, e); skipped.push({ name, why: e instanceof AifWhy ? e.message : L('الملف ما اتقراش', 'The file could not be read') }); } }
  // texts first (small, exact), then whole files and pictures, the enlarged pieces last; one part of each file in turn, so that a big file leaves room for the others
  const P = got.flatMap((g, i) => g.r.parts.map((p, k) => ({ ...p, g: i, k }))), pri = p => p.text != null ? 0 : p.extra ? 2 : 1, out = []; let bytes = 0, chars = 0, pics = 0; const cut = new Set(), lost = new Map(), kept = new Set();
  const each = Math.max(8000, Math.floor(AIF.TEXT / Math.max(1, P.filter(p => p.text != null).length))); let spare = AIF.TEXT - P.filter(p => p.text != null).reduce((a, p) => a + Math.min(each, p.text.length), 0);
  for (const p of P.map((p, i) => ({ p, i })).sort((a, b) => pri(a.p) - pri(b.p) || a.p.k - b.p.k || a.i - b.i)) { const q = p.p, miss = () => lost.set(q.g, (lost.get(q.g) || 0) + (q.extra ? 0 : 1)); if (out.length >= AIF.PARTS) { miss(); continue; }
    if (q.text != null) { if (!q.text.trim()) continue; let room = Math.min(q.text.length, each); if (q.text.length > room && spare > 0) { const t = Math.min(spare, q.text.length - room); room += t; spare -= t; } room = Math.min(room, AIF.TEXT - chars); if (room <= 0) { miss(); continue; } if (room < q.text.length) cut.add(q.g); chars += room;
      const blob = new Blob([room < q.text.length ? q.text.slice(0, room) + '\n[… the rest was too long and is not here]' : q.text], { type: 'text/plain' }); bytes += blob.size; out.push({ name: q.name, type: 'text/plain', blob, i: p.i }); kept.add(q.g); continue; }
    if (/^image/.test(q.type) && pics >= AIF.PICS) { miss(); continue; } if (bytes + q.blob.size > AIF.MAX) { miss(); continue; } bytes += q.blob.size; if (/^image/.test(q.type)) pics++; out.push({ name: q.name, type: q.type, blob: q.blob, i: p.i, w: q.w, h: q.h, pages: q.pages }); kept.add(q.g); }
  out.sort((a, b) => a.i - b.i);
  got.forEach((g, i) => { const inner = g.r.notes || []; if (!kept.has(i)) { inner.filter(x => !x.ok && x.why).forEach(x => skipped.push(x)); skipped.push({ name: g.name, why: g.r.parts.length ? L('الملفات كلها أكبر من اللي بيتقرا مرة واحدة. اقراه لوحده', 'All the files together are over the limit of one reading. Read this one alone') : L('مفيش فيه حاجة بتتقري', 'Nothing readable inside') }); return; }
    read.push({ name: g.name, note: [g.r.note, cut.has(i) ? L('طويل واتقرا جزء منه', 'long, part of it was read') : '', lost.get(i) ? L(`${lost.get(i)} جزء منه ما اتبعتش عشان الحجم`, `${lost.get(i)} parts left out for size`) : ''].filter(Boolean).join(' · ') });
    inner.forEach(x => { if (!x.ok && x.why) skipped.push({ name: x.name, why: x.why }); }); });
  const res = { files: out.map(({ i, ...x }) => x), read, skipped, bytes, chars, pics }; _aifMemo.set(items, res); return res;
}
const aiBody = pack => Promise.all(pack.files.map(async f => ({ name: f.name, type: f.type, data: await toB64(f.blob) })));
// the note under an answer: what was read, what was not and why
function aiFilesHtml(p) { if (!p || !(p.read?.length || p.skipped?.length)) return ''; return `<div class="aif">${p.read?.length ? `<div>📎 <b>${L('اتقرا', 'Read')}:</b> ${p.read.map(x => `<span dir="auto">${esc(x.name)}</span>${x.note ? ` <span class="muted">(${esc(x.note)})</span>` : ''}`).join('، ')}</div>` : ''}${p.skipped?.length ? `<div class="neg">⚠ <b>${L('ما اتقراش', 'Not read')}:</b><ul>${p.skipped.map(x => `<li><span dir="auto">${esc(x.name)}</span>: ${esc(x.why)}</li>`).join('')}</ul></div>` : ''}</div>`; }

// every reading in the program goes through here (contracts, HR papers, BOQ, spec check, the 3D model …)
aiRead = async function (kind, items, hint) {
  const p = await aiPack(items || []); if (!p.files.length) return { found: false, notes: p.skipped.map(x => `${x.name}: ${x.why}`).join(' — ') || 'unsupported', _files: p };
  const { data, error } = await S.sb.functions.invoke('ai-read', { body: { kind, files: await aiBody(p), hint, ...(kind === 'rf_model' ? { async: true } : {}) } });
  if (error) throw new Error(await aiReadErr(error)); if (data?.error) throw new Error(data.error);
  const r = (data?.job_id ? await aiJobWait(data.job_id) : data?.result) || { found: false };
  if (data?.job_id) S.sb.from('ai_jobs').update({ result: null }).eq('id', data.job_id).then(() => {}, () => {});   // other accounts can read that table: what came from the client's files does not stay there
  Object.defineProperty(r, '_files', { value: p, enumerable: false }); return r;
};

// what the user sees while RAFCO AI reads a project: the step, the file, the time passed. The AI itself gives no percent, so none is shown.
// host: where to put the card; without one it sits in a corner of the screen and can be worked around
function aiReading(title, host) {
  const t0 = Date.now(), el = document.createElement('div'); el.className = 'ai-reading'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="air-h"><b>✨ ${esc(title || L('RAFCO AI بيقرا المشروع', 'RAFCO AI is reading the project'))}</b><span class="air-t ltr">0:00</span></div>
    <ol>${[L('بينزّل ملفات العميل', 'Downloading the client files'), L('بيقرا الملفات على الجهاز', 'Reading the files on this device'), L('RAFCO AI بيقرا المشروع ويفهمه (ممكن ياخد من دقيقتين لـ 5)', 'RAFCO AI is studying the project (can take 2 to 5 minutes)')].map(x => `<li><span class="air-l">${x}</span> <span class="air-n"></span></li>`).join('')}</ol><div class="air-bar"><i></i></div>`;
  let box = host;
  if (!box) { box = document.getElementById('air-corner'); if (!box) { box = document.createElement('div'); box.id = 'air-corner'; document.body.appendChild(box); } }
  box.appendChild(el);
  const at = (k, note, part) => {
    el.querySelectorAll('li').forEach((li, i) => { li.className = i < k ? 'done' : i === k ? 'now' : ''; if (i === k) li.querySelector('.air-n').textContent = note || ''; });
    const bar = el.querySelector('.air-bar'); bar.classList.toggle('run', part == null); bar.firstChild.style.width = part == null ? '' : Math.round(part * 100) + '%';
  };
  const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); el.querySelector('.air-t').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  at(0, '', 0);
  return { el,
    files: (i, n) => at(0, `${i}/${n}`, n ? (i - 1) / n : 0),
    read: (i, n, name) => at(1, `${i}/${n} — ${name}`, n ? (i - 1) / n : 0),
    ai: again => at(2, again ? L('(محاولة تانية)', '(second try)') : '', null),
    done: () => { clearInterval(tick); el.remove(); } };
}
