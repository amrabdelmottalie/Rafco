/* RAFCO ERP 2.16 — electronic signatures on the delivery note.
   Each approver (store, production, QC) draws the signature once; it is kept and printed on every DN
   with the approver's name from the system and the date/time of the approval.
   Received by = the driver (name + iqama); Received at site = the site receiver's finger signature. */
const SIGN_CACHE = {};
async function signOf(uid) {
  if (!uid) return null; if (SIGN_CACHE[uid] !== undefined) return SIGN_CACHE[uid];
  const { data } = await S.sb.from('user_signs').select('sign,full_name').eq('user_id', uid).maybeSingle(); SIGN_CACHE[uid] = data || null; return SIGN_CACHE[uid];
}
// my signature — drawn the first time I approve; returns false if I close the window
async function mySign(redo) {
  if (!redo) { const s = await signOf(S.user?.id).catch(() => null); if (s?.sign) return s.sign; }
  return new Promise(res => {
    const m = modal({ title: '✍ ' + L('توقيعك الإلكتروني', 'Your electronic signature'), onClose: () => res(false), body: `<p>${L('امضي مرة واحدة — التوقيع ده هيطلع باسمك والتاريخ والوقت على المستندات اللي بتعتمدها (زي الدليفري نوت).', 'Sign once — this signature prints with your name and the date/time on the documents you approve (like the delivery note).')}</p>
      <h3 class="sec">${esc(myName())}</h3><div class="sig-wrap" id="ms-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بالماوس أو بصباعك', 'Sign here with the mouse or your finger')}</div></div>`,
      foot: `<button class="btn green" id="ms-ok">✔ ${L('احفظ التوقيع', 'Save the signature')}</button><button class="btn ghost" id="ms-cl">${L('امسح', 'Clear')}</button>` });
    const pad = sigPad($('#ms-sig', m.el));
    $('#ms-cl', m.el).onclick = () => pad.clear();
    $('#ms-ok', m.el).onclick = async () => { if (pad.empty()) return toast(L('امضي الأول', 'Sign first'), true);
      const sign = pad.data(); const { error } = await S.sb.from('user_signs').upsert({ user_id: S.user.id, sign, full_name: myName(), updated_at: new Date().toISOString() }); if (error) return fail(error);
      SIGN_CACHE[S.user.id] = { sign, full_name: myName() }; m.el.remove(); res(sign); };
  });
}
async function profIdByName(n) { if (!n) return null;
  const { data } = await S.sb.from('profiles').select('id').eq('full_name', n).limit(1); return data?.[0]?.id || null; }
const dtSign = v => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? String(v) : d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };

// the 5 boxes of the delivery note, filled from the system
async function dnSignBoxes(dn) {
  const e = v => esc(v ?? '');
  const tr = dn.tr_id ? (await S.sb.from('transport_requests').select('prod_by,prod_by_name,prod_at').eq('id', dn.tr_id).maybeSingle()).data : null;
  const { data: crt } = dn.created_by ? await S.sb.from('profiles').select('full_name').eq('id', dn.created_by).maybeSingle() : { data: null };
  let qc = null; try { const ids = (await fetchAll(() => S.sb.from('fab_items').select('id').eq('dn_id', dn.id))).map(x => x.id);
    if (ids.length) { const { data } = await S.sb.from('qc_checks').select('checked_by,checked_by_name,checked_at').in('item_id', ids.slice(0, 300)).eq('stage', 'ship').eq('result', 'ok').order('checked_at', { ascending: false }).limit(1); qc = data?.[0] || null; } } catch (x) { /* */ }
  const prodId = dn.prod_ok_by || tr?.prod_by || await profIdByName(tr?.prod_by_name).catch(() => null);
  if (dn.qc_ok_at) qc = { checked_by: dn.qc_ok_by, checked_by_name: dn.qc_ok_name, checked_at: dn.qc_ok_at };   // 2.20: the QC manager's approval of this note
  const [sStore, sProd, sQc] = await Promise.all([signOf(dn.created_by), signOf(prodId), signOf(qc?.checked_by)].map(p => p.catch(() => null)));
  const box = (title, sign, name, at, extra) => `<div class="dnb"><div class="dnb-s">${sign ? `<img src="${e(sign)}" alt="">` : ''}</div><div class="dnb-n">${e(name || '')}</div>${extra ? `<div class="dnb-x">${extra}</div>` : ''}<div class="dnb-t">${e(dtSign(at))}</div><div class="dnb-h">${title}</div></div>`;
  return `<div class="dn-sign2 pg-keep">${box('Inventory Management', sStore?.sign, crt?.full_name || sStore?.full_name, dn.created_at)}${box('Production Management', sProd?.sign, dn.prod_ok_name || tr?.prod_by_name || sProd?.full_name, dn.prod_ok_at || tr?.prod_at)}
    ${box('QC Department', sQc?.sign, qc?.checked_by_name || sQc?.full_name, qc?.checked_at)}${box('Received by', '', dn.driver_name, '', dn.driver_iqama ? 'Iqama: ' + e(dn.driver_iqama) : '')}
    ${box('Received at site', dn.recv_sign, dn.recv_name, dn.recv_at)}</div>`;
}
{ const base = printDN; printDN = async function (dn, items) {
    let html = ''; try { html = await dnSignBoxes(dn); } catch (x) { console.error(x); }
    if (!html) return base(dn, items);
    const op = printPages; printPages = (inner, name, opt) => { printPages = op; return op(inner.replace(/<div class="dn-sign">(?:<div>[^<]*<\/div>)+<\/div>/, html), name, opt); };
    try { return await base(dn, items); } finally { printPages = op; } }; }
