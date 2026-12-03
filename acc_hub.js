/* RAFCO ERP 2.16 — one "Customers & Vendors" place in Accounts: customer accounts, customer invoices,
   vendor accounts, supplier dues and the customer / vendor data are tabs inside it (not five items in the menu). */
const ACC_HUB = [['acc_customers', 'حسابات العملاء', 'Customer accounts'], ['acc_inv', 'فواتير العملاء', 'Customer invoices'], ['acc_vendors', 'حسابات الموردين', 'Vendor accounts'],
  ['acc_sup_dues', 'مستحقات الموردين', 'Supplier dues'], ['acc_pdata', 'بيانات العملاء والموردين', 'Customer & vendor data']];
if (PAGES.acc_partners) {
  PAGES.acc_pdata = { ...PAGES.acc_partners, t: 'بيانات العملاء والموردين' };
  PAGES.acc_partners = { t: 'العملاء والموردين', ico: '🤝', g: 'acc', r: () => go(S._accHub && PAGES[S._accHub] ? S._accHub : 'acc_customers') };
  // the hub sits where "Customer accounts" was in the menu
  { const e = Object.entries(PAGES), hub = e.find(x => x[0] === 'acc_partners'), rest = e.filter(x => x[0] !== 'acc_partners'), i = rest.findIndex(x => x[0] === 'acc_customers');
    rest.splice(i < 0 ? rest.length : i, 0, hub); for (const k of Object.keys(PAGES)) delete PAGES[k]; rest.forEach(([k, v]) => { PAGES[k] = v; }); }
  for (const [k] of ACC_HUB) { const p = PAGES[k]; if (!p) continue; const r0 = p.r; p.sub = 'acc_partners';
    p.r = async (...a) => { S._accHub = k; const out = await r0(...a); const P = $('#page'), h = P && $('.page-head', P);
      const bar = `<div class="tabs acc-hub">${ACC_HUB.filter(([x]) => PAGES[x]).map(([x, ar, en]) => `<a data-hub="${x}" class="${x === k ? 'active' : ''}">${L(ar, en)}</a>`).join('')}</div>`;
      if (P && !$('.acc-hub', P)) { if (h) h.insertAdjacentHTML('beforebegin', bar); else P.insertAdjacentHTML('afterbegin', bar); }
      $$('[data-hub]', P).forEach(a => a.onclick = () => go(a.dataset.hub)); return out; }; }
  Object.assign(EN, { 'بيانات العملاء والموردين': 'Customer & vendor data', 'العملاء والموردين': 'Customers & vendors' });
}
// the menu shows the hub as the open item while one of its tabs is open
{ const base = buildNav; buildNav = function () { base(); const sub = PAGES[S.page]?.sub; if (sub) { const a = $(`#nav-links a[data-p="${sub}"]`); if (a) a.classList.add('active'); } }; }
