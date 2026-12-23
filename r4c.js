/* RAFCO ERP 2.0 — round 4, part C: sales miscellaneous works (note 8), contract payment schedule linked to project events (note 10),
   shared AI document reader. */
'use strict';

// ---------- files as blobs / base64 for the AI reader ----------
async function getBlob(path) {
  if (String(path).startsWith('gdrive:')) return driveBlob(path.slice(7));
  const { data, error } = await PF().download(path); if (error) throw error; return { blob: data, name: path.split('/').pop().replace(/^[a-z0-9]+_/, '') };
}
const toB64 = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
const mimeOf = (name, t) => t && t !== 'application/octet-stream' ? t : /\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : t || '';
// the real reason: our function answers { error }; when the server itself stops the function it answers { code, message } + a status
async function aiReadErr(error) {
  const st = error.context?.status || 0; let j = null; try { j = await error.context.json(); } catch (e) { /* not JSON */ }
  if (j?.error && typeof j.error === 'string') return j.error;
  const why = st === 546 ? L('السيرفر وقّف القراية: الملفات أكبر من طاقته', 'The server stopped the reading: over its resource limit') : st === 504 ? L('القراية خدت وقت أطول من المسموح', 'The reading took longer than allowed') : st === 413 ? L('حجم الملفات أكبر من المسموح', 'The files are larger than allowed') : error.message;
  return why + (st ? ` (${[st, j?.code, j?.message || j?.msg].filter(Boolean).join(' · ')})` : '');
}
async function aiRead(kind, items, hint) {   // items: [{blob,name}]
  const files = []; for (const x of items) { const type = mimeOf(x.name, x.blob.type); if (!/pdf|image\//.test(type)) continue; files.push({ name: x.name, type, data: await toB64(x.blob) }); }
  if (!files.length) return { found: false, notes: 'unsupported' };
  const { data, error } = await S.sb.functions.invoke('ai-read', { body: { kind, files, hint } });
  if (error) throw new Error(await aiReadErr(error));
  if (data?.error) throw new Error(data.error); return data?.result || { found: false };
}

// ======================================================================
//  C1. Sales: miscellaneous works next to PEB buildings (an RFQ can have both)
// ======================================================================
const mlk = kind => (S._mlk || []).filter(x => x.kind === kind).map(x => x.name);
document.addEventListener('click', e => { const a = e.target.closest('[data-mdl]'); if (a && !a.closest('#misc-card')) downloadPath(a.dataset.mdl); });
if (typeof CH_WP !== 'undefined' && !CH_WP.some(x => x[0] === 'misc')) CH_WP.push(['misc', 'Miscellaneous works (handrail, ladders …)']);

// ======================================================================
//  C2. contract payment schedule: AI reads it, sales confirms, each payment waits for a project event
// ======================================================================
// replaced later — see the newer version
addProjTab('pay', () => '💰 ' + L('جدول الدفعات', 'Payment schedule'), (el, code) => paySchedTab(el, code));
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    if (adm || role === 'pm') (await q(() => fetchAll(() => S.sb.from('pay_schedule').select('id,project_no,seq,event,amount').eq('status', 'due')))).forEach(r => out.items.push(['pm', r.project_no, `💰 ${L('دفعة', 'Payment')} ${r.seq} (${PAY_EV[r.event]}) ${L('مستحقة — اطلب الفاتورة', 'due — request the invoice')}: ${money(r.amount)}`, 'paysched', r.project_no]));
    if (adm || role === 'sales') { const cs = await q(() => fetchAll(() => S.sb.from('contracts').select('id,pcode,schedule_status,status').eq('status', 'approved')));
      const ps = await q(() => fetchAll(() => S.sb.from('pay_schedule').select('project_no,confirmed_by_name')));
      cs.filter(c => c.pcode && (!ps.some(p => p.project_no === c.pcode) || ps.some(p => p.project_no === c.pcode && !p.confirmed_by_name))).forEach(c => out.items.push(['sales', c.pcode, `💰 ${c.schedule_status === 'manual_needed' ? L('ادخل جدول الدفعات يدوي', 'enter the payment schedule manually') : L('راجع وأكد جدول الدفعات', 'review and confirm the payment schedule')}`, 'paysched', c.pcode])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'paysched') return openProject(it[4], 'pay'); return ob(it); };
}
// event checks run when the PM opens a project
{ const base = openProject; openProject = async function (code, tab) { await base(code, tab); paySchedCheck(code).catch(() => {}); }; }
