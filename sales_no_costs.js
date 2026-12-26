/* RAFCO ERP: Sales employees don't see estimates, rates, cost workbooks or estimation files (Amro, 26 Dec 2026).
   The server closes them (44_sales_no_costs.sql and the function drive-files); this file only keeps the Sales screens right with that:
   a quotation is read through quote_docs_sales, which is the same row without the cost sheet that a priced package carries inside. */
'use strict';

// the same test as sales_no_cost() on the server. "See as" (the CEO looking as somebody else) still reads as the CEO
const salesNoCost = () => { const p = S.profile, d = p?.depts || []; if (!p || S._permAs || S._ownProfile || S.perm?.opt?.full || (p.pos || 'employee') !== 'employee') return false;
  return p.role === 'sales' || (d.includes('sales') && !d.some(x => ['estimation', 'design', 'detailing', 'pm', 'accounts'].includes(x))); };

function salesNoCostClient(sb) {
  const from = sb.from.bind(sb);
  sb.from = t => { const q = from(t); if (t !== 'quote_docs' || !salesNoCost()) return q;
    const v = from('quote_docs_sales'); q.select = (...a) => v.select(...a); q.update = (...a) => v.update(...a); return q; };
  return sb;
}
if (window.supabase?.createClient) { const cc = supabase.createClient.bind(supabase); supabase.createClient = (...a) => salesNoCostClient(cc(...a)); }
if (typeof S !== 'undefined' && S.sb) salesNoCostClient(S.sb);

// the list of orders: the estimate's weight is empty for Sales, so its column goes
{ const base = rfqCols; rfqCols = function () { const c = base(); return salesNoCost() ? c.filter(x => x.key !== 'est_weight_kg') : c; }; }

// a workbook of the estimation folder never reaches Sales, picked or not: say it where the estimator picks the files for the client
const SNC_BOOK = /\.(xls[a-z]?|xlt[a-z]?|csv|ods|numbers|json)$/i;
{ const base = qcfPick; qcfPick = async function (r, o) { const out = await base(r, o); if (!qcfCanEdit()) return out;
    const { body } = lastModal(); if (!body) return out;
    $$('[data-qcf]', body).forEach(c => { const l = c.closest('label'), n = l?.querySelector('.ltr')?.textContent || '', f = l?.querySelector('.muted')?.textContent || '';
      if (SNC_BOOK.test(n.trim()) && f.startsWith(FOLDER_AR.estimation)) l.insertAdjacentHTML('beforeend', ` <span class="pill ret" data-snc>${L('شيت استيميشن: مش هيظهر للمبيعات', 'Estimation workbook: Sales cannot see it')}</span>`); });
    return out; }; }
