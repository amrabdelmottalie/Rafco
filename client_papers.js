/* RAFCO ERP — the client's papers: commercial registration, VAT certificate and national address. Uploaded on the client form, read by RAFCO AI into its
   boxes, checked by the user and saved with the client. Accounts open the same details and files from "Customers & Vendors", to look only.
   Server side: 54_client_papers.sql (table and bucket client-papers) and the reading "client_paper" in the edge function ai-read. */
'use strict';
const CLP_KIND = { cr: ['السجل التجاري', 'Commercial registration'], vat: ['شهادة الرقم الضريبي', 'VAT certificate'], address: ['العنوان الوطني', 'National address'] };
const CLP_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }, CLP_MAX = 20971520;
const CLP_BUCKET = () => S.sb.storage.from('client-papers');
const clpList = async id => { const { data, error } = await S.sb.from('client_papers').select('*').eq('client_id', id).eq('active', true).order('id', { ascending: false }); if (error) throw error; return data || []; };
async function clpOpen(p) {
  try { const { data, error } = await CLP_BUCKET().download(p.path); if (error) throw error;
    const u = URL.createObjectURL(data); if (!window.open(u, '_blank')) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.click(); } setTimeout(() => URL.revokeObjectURL(u), 300000); } catch (e) { fail(e); }
}
// the files already with the client; canEdit adds "remove"
async function clpShow(box, id, canEdit) {
  let rows; try { rows = await clpList(id); } catch (e) { console.warn('client papers', e); box.innerHTML = `<p class="muted">${L('مستندات العميل مش متاحة دلوقتي.', "The client's papers are not available now.")}</p>`; return; }
  box.innerHTML = rows.length ? `<table class="grid"><tbody>${rows.map((p, i) => `<tr><td>${esc(L(...CLP_KIND[p.kind]))}</td><td><span class="link" data-cpo="${i}" dir="auto">📄 ${esc(p.name)}</span></td>
    <td>${p.expiry ? `<span class="${p.expiry < today() ? 'neg' : ''}">${L('ينتهي', 'Expires')} <bdi class="ltr">${esc(p.expiry)}</bdi></span>` : ''}</td><td class="muted"><span class="num">${esc(String(p.created_at || '').slice(0, 10))}</span> ${esc(p.created_by_name || '')}</td>
    ${canEdit ? `<td><button class="btn ghost sm" data-cpx="${i}">${L('شيل', 'Remove')}</button></td>` : ''}</tr>`).join('')}</tbody></table>` : `<p class="muted">${L('لسه مفيش مستندات مرفوعة للعميل ده.', 'No papers uploaded for this client yet.')}</p>`;
  $$('[data-cpo]', box).forEach(a => a.onclick = () => clpOpen(rows[a.dataset.cpo]));
  $$('[data-cpx]', box).forEach(b => b.onclick = async () => { const p = rows[b.dataset.cpx]; if (!(await confirmBox(`${L('تشيل', 'Remove')} "${p.name}"؟`))) return;
    const { data, error } = await S.sb.from('client_papers').update({ active: false }).eq('id', p.id).select('id'); if (error && error.code !== 'PGRST116') return fail(error);
    if (!data?.length) return toast(L('مش مسموحلك تشيل المستند ده', "You can't remove this paper"), true); clpShow(box, id, canEdit); });
}

// ---------- what was read → the boxes of the form ----------
const clpDigits = v => String(v ?? '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[\s-]/g, '');
const CLP_RULE = { vat_no: /^3\d{13}3$/, cr_no: /^\d{10}$/, building_no: /^\d{4}$/, postal_code: /^\d{5}$/, additional_no: /^\d{4}$/ };
const CLP_LABEL = k => (CLIENT_FIELDS.find(f => f[0] === k) || [k, k])[1].replace(/ ?\*$/, '');
// → { set: values safe to write, bad: boxes whose number has a wrong length }
function clpValues(x) {
  const set = {}, bad = [], text = v => String(v ?? '').trim().slice(0, 300);
  for (const k of ['name_ar', 'city', 'street', 'district', 'phone', 'email']) if (text(x[k])) set[k] = text(x[k]);
  if (text(x.name_en) || text(x.name_en_guess)) set.name = text(x.name_en) || text(x.name_en_guess);
  for (const [k, re] of Object.entries(CLP_RULE)) { const v = clpDigits(x[k]); if (!v) continue; if (re.test(v)) set[k] = v; else bad.push(k); }
  const line = [[set.building_no, set.street].filter(Boolean).join(' '), set.district, [set.city, set.postal_code].filter(Boolean).join(' ')].filter(Boolean);
  if (set.street && line.length > 1) set.address = line.join(L('، ', ', '));
  return { set, bad };
}
const clpSame = (k, a, b) => CLP_RULE[k] ? clpDigits(a) === clpDigits(b) : a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
const clpDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(Date.parse(v)) ? v : null;
// empty boxes are filled; a box that says something else is never changed without a click
function clpFill(root, x, st, own) {
  const { set, bad } = clpValues(x), box = k => $(`[data-k="${k}"]`, root); let n = 0; const diff = [];
  const put = (k, v) => { const i = box(k); i.value = v; i.classList.add('ai-filled'); i.title = L('اتقرت من المستند، راجعها', 'Read from the document, check it'); };
  for (const [k, v] of Object.entries(set)) { const i = box(k); if (!i) continue; if (!i.value.trim()) { put(k, v); n++; } else if (!clpSame(k, i.value, v) && !(k === 'address' || (k === 'name' && !x.name_en))) diff.push([k, v]); }
  st.innerHTML = `✨ <b>${L(`اتقرا، واتملا منه ${n} خانة. راجعها وبعدين احفظ`, `Read, ${n} boxes filled from it. Check them, then save`)}</b>`
    + (x.name_en_guess && !x.name_en && box('name').value === set.name ? `<div>⚠ ${L('الاسم الإنجليزي مش مكتوب في المستند، ده نطق الاسم العربي. راجعه', 'The English name is not on the document; this is a spelling of the Arabic one. Check it')}</div>` : '')
    + diff.map(([k, v], i) => `<div class="neg">⚠ ${esc(CLP_LABEL(k))}: ${L('في المستند', 'the document says')} <b dir="auto">${esc(v)}</b>، ${L('والمكتوب', 'the form says')} <b dir="auto">${esc(box(k).value)}</b> <span class="link" data-cpt="${i}">${L('خد اللي في المستند', "Take the document's")}</span></div>`).join('')
    + bad.map(k => `<div class="neg">⚠ ${esc(CLP_LABEL(k))}: ${L('الرقم ما اتقراش صح، اكتبه بإيدك', 'the number was not read properly, type it')}</div>`).join('');
  $$('[data-cpt]', st).forEach(a => a.onclick = () => { const [k, v] = diff[a.dataset.cpt]; put(k, v); a.closest('div').remove(); });
  const twin = (S.clients || []).find(c => c.id !== own && ['vat_no', 'cr_no'].some(k => set[k] && clpDigits(c[k]) === set[k]));
  if (twin) st.insertAdjacentHTML('beforeend', `<div class="neg">⚠ ${L('فيه عميل متسجل بنفس الرقم', 'A client is already registered with the same number')}: <b dir="auto">${esc(twin.name)}</b></div>`);
}

// ---------- the client form ----------
{ const base = editClient; editClient = function (c, after, look) {
    const mine = {};   // kind → { file, expiry } waiting for Save
    base(c, look ? after : async row => { await clpSave(row, mine); after && after(row); }, look);
    const m = lastModal(), body = $('.modal-b', m.bg), save = $('#c-save', m.bg); if (!body) return;
    const el = document.createElement('div'); el.style.margin = look ? '' : '0 0 18px';
    el.innerHTML = `<h3 class="sec">📎 ${L('مستندات العميل', "The client's papers")}</h3>${look ? '' : `<p class="muted">${L('ارفع أي مستند منهم (PDF أو صورة واضحة)، وRAFCO AI يقراه ويملا الخانات. الملفات والبيانات بتتسجل لما تدوس حفظ.', 'Upload any of them (PDF or a clear picture); RAFCO AI reads it and fills the boxes. Files and details are kept when you press Save.')}</p>
      <div class="form-grid">${Object.entries(CLP_KIND).map(([k, t]) => `<div class="field"><label>${esc(L(...t))}</label><input type="file" data-cp="${k}" accept="${Object.keys(CLP_TYPES).join(',')}"><div class="ai-st muted" data-cps="${k}"></div></div>`).join('')}</div>`}<div data-cpl></div>`;
    if (look) body.append(el); else body.prepend(el);
    if (c) clpShow($('[data-cpl]', el), c.id, !look);
    if (look) return;
    let busy = 0; const wait = d => { busy += d; save.disabled = busy > 0; save.textContent = busy > 0 ? L('استنى القراءة…', 'Reading…') : L('حفظ', 'Save'); };
    $$('[data-cp]', el).forEach(inp => inp.onchange = async () => {
      const k = inp.dataset.cp, st = $(`[data-cps="${k}"]`, el), f = inp.files[0]; delete mine[k]; st.textContent = ''; if (!f) return;
      const type = mimeOf(f.name, f.type); const no = !CLP_TYPES[type] ? L('PDF أو صورة PNG / JPG بس', 'PDF, PNG or JPG only') : f.size > CLP_MAX ? L('الملف أكبر من 20 ميجا', 'The file is over 20 MB') : '';
      if (no) { inp.value = ''; return toast(no, true); }
      const it = mine[k] = { file: f, type, expiry: null }; st.textContent = '✨ ' + L('RAFCO AI بيقرا المستند…', 'RAFCO AI is reading the document…'); wait(1);
      try { const x = await aiRead('client_paper', [{ blob: f, name: f.name }], `Uploaded as: ${CLP_KIND[k][1]}`); if (mine[k] !== it) return;
        if (!x || x.found === false) { st.textContent = '⚠ ' + L('المستند ما اتقراش. هيتحفظ مع العميل، واكتب البيانات بإيدك', 'The document could not be read. It is kept with the client; type the details') + (x?.notes ? ` (${x.notes})` : ''); return; }
        it.expiry = clpDay(x.expiry); clpFill(m.bg, x, st, c?.id);
        if (x.doc && x.doc !== k) st.insertAdjacentHTML('beforeend', `<div class="neg">⚠ ${L('الملف ده شكله مش', 'This does not look like the')} ${esc(L(...CLP_KIND[k]))}${CLP_KIND[x.doc] ? `، ${L('ده', 'it is the')} ${esc(L(...CLP_KIND[x.doc]))}` : ''}</div>`);
        if (it.expiry && it.expiry < today()) st.insertAdjacentHTML('beforeend', `<div class="neg">⚠ ${L('المستند منتهي من', 'The document expired on')} <span class="num">${esc(it.expiry)}</span></div>`);
      } catch (e) { if (mine[k] === it) st.textContent = '⚠ ' + L('القراءة وقفت. الملف هيتحفظ، واكتب البيانات بإيدك', 'The reading stopped. The file is kept; type the details') + ` (${e.message || e})`; } finally { wait(-1); } });
  }; }
// after the client itself is saved
async function clpSave(row, mine) {
  const lost = [];
  for (const [kind, { file, type, expiry }] of Object.entries(mine)) {
    try { const path = `${row.id}/${crypto.randomUUID()}.${CLP_TYPES[type]}`, up = await CLP_BUCKET().upload(path, new Blob([file], { type }), { contentType: type }); if (up.error) throw up.error;
      const { error } = await S.sb.from('client_papers').insert({ client_id: row.id, kind, path, name: file.name.slice(-200), size: file.size, expiry, created_by_name: ME().full_name || null }); if (error) throw error;
    } catch (e) { console.warn('client paper', e); lost.push(`${L(...CLP_KIND[kind])} (${e.message || e})`); } }
  if (lost.length) await clpNote(L('بيانات العميل اتحفظت، بس الملفات دي ما اترفعتش. افتح العميل وارفعها تاني:', "The client's details are saved, but these files were not uploaded. Open the client and upload them again:") + '\n' + lost.join('\n'));
}
const clpNote = text => new Promise(res => { const m = modal({ title: '⚠', body: `<div style="white-space:pre-line">${esc(text)}</div>`, foot: `<button class="btn" data-y>${L('تمام', 'OK')}</button>`, onClose: res }); $('[data-y]', m.el).onclick = m.close; });

// ---------- Accounts: the client's details and files, to look only ----------
function clpCard(c) {
  const m = modal({ wide: true, title: `👤 ${c.name}`, body: `<div class="form-grid">${CLIENT_FIELDS.map(([k, l]) => `<div class="field ${['address', 'notes'].includes(k) ? 'span2' : ''}"><label>${l.replace(/ ?\*$/, '')}</label><div style="user-select:text"><bdi>${esc(c[k] || '—')}</bdi></div></div>`).join('')}</div>
    <h3 class="sec">📎 ${L('مستندات العميل', "The client's papers")}</h3><div id="cp-l"></div>` });
  clpShow($('#cp-l', m.el), c.id, false);
}
// which papers each client has: { client id: Set of kinds }
async function clpHave() { const out = {}; try { (await fetchAll(() => S.sb.from('client_papers').select('id,client_id,kind').eq('active', true).order('id'))).forEach(p => (out[p.client_id] = out[p.client_id] || new Set()).add(p.kind)); } catch (e) { console.warn('client papers', e); } return out; }
{ const base = editPartner; editPartner = function (p, after) { base(p, after); if (!p?.client_id) return; const b = $('.modal-b', lastModal().bg); if (!b) return;
    b.insertAdjacentHTML('beforeend', `<h3 class="sec">📎 ${L('مستندات العميل', "The client's papers")}</h3><div data-cpl></div>`); clpShow($('[data-cpl]', b), p.client_id, false); }; }
