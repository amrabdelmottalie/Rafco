/* RAFCO ERP — module home, navigation, Arabic + English labels, start-up */
'use strict';

const LANG = (() => { try { return localStorage.getItem('lang') || 'ar'; } catch (e) { return 'ar'; } })();
const L = (ar, en) => (LANG === 'en' ? en : ar);
if (LANG === 'en') { document.documentElement.dir = 'ltr'; document.documentElement.lang = 'en'; }

const MODULES = {
  sales: { ar: 'المبيعات', en: 'Sales', ico: '💼', color: '#1f3160', roles: ['sales'],
    soon: [] },
  eng: { ar: 'الهندسة', en: 'Engineering', ico: '📐', color: '#0e7490', roles: [],
    soon: ['التصميم (RAFCO-Frame) — Design', 'الرسومات والاعتمادات — Drawings & Approvals', 'قوائم المواد — BOM / MTO', 'متابعة التعديلات — Revisions'] },
  pm: { ar: 'إدارة المشاريع', en: 'Project Management', ico: '📋', color: '#7c3aed', roles: ['sales', 'storekeeper', 'procurement'],
    soon: ['مراحل المشروع: ديزاين ← ديتيلنج ← تصنيع ← تركيب — Project Stages', 'الجدول الزمني ونسبة الإنجاز — Schedule & Progress', 'المستخلصات — Progress Invoices', 'المراسلات والمستندات — Documents'] },
  fab: { ar: 'التصنيع', en: 'Fabrication', ico: '⚙️', color: '#b45309', roles: [],
    soon: ['أوامر التصنيع — Work Orders', 'تتبع القطع والمراحل — Piece Tracking', 'الجودة والفحص — QC / Inspection', 'ساعات العمل — Labour Hours'] },
  inst: { ar: 'التركيب', en: 'Installation', ico: '🏗️', color: '#15803d', roles: [],
    soon: ['الشحنات للموقع — Deliveries', 'تقارير الموقع اليومية — Daily Site Reports', 'نسبة التركيب — Erection Progress', 'ساعات العمل والمعدات — Labour & Equipment'] },
  store: { ar: 'المخازن', en: 'Store', ico: '📦', color: '#c8102e', roles: ['storekeeper', 'procurement'], soon: [] },
  proc: { ar: 'المشتريات', en: 'Procurement', ico: '🛒', color: '#0f766e', roles: ['procurement', 'storekeeper'], soon: [] },
  acc: { ar: 'الحسابات', en: 'Accounting', ico: '🧾', color: '#334155', roles: [],
    soon: ['الفواتير الإلكترونية والربط مع الزكاة والضريبة — ZATCA e-Invoicing', 'العملاء والموردين (حسابات) — AR / AP', 'القيود ودليل الحسابات — Journal & Chart of Accounts', 'التقارير المالية والضريبة — Financial & VAT Reports'] }
};
const modVisible = k => ['admin', 'viewer'].includes(S.profile?.role) || (MODULES[k]?.roles || []).includes(S.profile?.role);

PAGES.home = { t: 'الرئيسية', ico: '⌂', r: () => pageHome(), g: 'home' };
for (const k of Object.keys(MODULES)) if (!Object.values(PAGES).some(p => p.g === k)) PAGES['m_' + k] = { t: MODULES[k].ar, ico: MODULES[k].ico, r: () => pageSoon(k), g: k };

function buildNav() {
  const p = PAGES[S.page];
  if (!p || (p.g !== 'home' && p.g !== 'admin' && !modVisible(p.g)) || (p.g === 'admin' && !can.admin()) || (p.admin && !can.admin())) S.page = 'home';
  const g = PAGES[S.page].g;
  const item = (k, q) => `<a data-p="${k}" class="${k === S.page ? 'active' : ''}"><span class="ico">${q.ico}</span><span class="t">${q.t}</span></a>`;
  let html = item('home', PAGES.home) + (PAGES.inbox ? item('inbox', PAGES.inbox) : '');
  if (MODULES[g]) {
    html += `<div class="nav-group" style="border-inline-start:3px solid ${MODULES[g].color}">${L(MODULES[g].ar, MODULES[g].en)}</div>`;
    html += Object.entries(PAGES).filter(([, q]) => q.g === g && !q.sub && (!q.admin || can.admin())).map(([k, q]) => item(k, q)).join('');
  }
  if (can.admin()) html += `<div class="nav-group">${L('الإدارة', 'Admin')}</div>` + Object.entries(PAGES).filter(([, q]) => q.g === 'admin').map(([k, q]) => item(k, q)).join('');
  $('#nav-links').innerHTML = html;
  $$('#nav-links a').forEach(a => a.onclick = () => go(a.dataset.p));
  // Order 6: the module's sections as tabs at the top of the main screen
  const sub = MODULES[g] ? Object.entries(PAGES).filter(([, q]) => q.g === g && !q.sub && (!q.admin || can.admin())) : g === 'admin' ? Object.entries(PAGES).filter(([, q]) => q.g === 'admin') : [];
  const mt = $('#mtabs');
  if (mt) {
    mt.innerHTML = sub.length > 1 ? `<div class="mtabs" style="--c:${MODULES[g]?.color || '#334155'}"><span class="mt-mod">${MODULES[g] ? MODULES[g].ico + ' ' + L(MODULES[g].ar, MODULES[g].en) : L('الإدارة', 'Admin')}</span>${sub.map(([k, q]) => `<a data-mt="${k}" class="${k === S.page ? 'active' : ''}"><span class="ico">${q.ico}</span> ${q.t}</a>`).join('')}</div>` : '';
    $$('[data-mt]', mt).forEach(a => a.onclick = () => go(a.dataset.mt));
  }
  if (typeof aiSync === 'function') aiSync();
}

async function go(p, _retry) {
  // Bug 1 (round 5): a page could be opened twice (double tap / back) and the older, slower load would then
  // write into a screen that had already been replaced. Each opening gets a number; only the latest may show an error.
  const gen = S._goGen = (S._goGen || 0) + 1;
  S.page = p; S.curRfq = null; buildNav();
  if (typeof aiDraw === 'function' && $('#ai-chat') && !$('#ai-chat').classList.contains('hidden')) aiDraw();
  $('#page').innerHTML = '<div class="loading">جاري التحميل…</div>';
  try { await PAGES[S.page].r(); }
  catch (e) {
    if (gen !== S._goGen) return;                                   // a newer screen replaced this one: ignore
    if (!_retry && /null|undefined/.test(String(e && e.message))) return go(p, true);   // element vanished mid-load: draw once more
    fail(e); $('#page').innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message || e)}</div>`;
  }
}
const firstPage = g => Object.keys(PAGES).find(k => PAGES[k].g === g && (!PAGES[k].admin || can.admin()));

// ---------------- home: the 8 panels ----------------
async function pageHome() {
  const tiles = Object.entries(MODULES).map(([k, m]) => {
    const ok = modVisible(k), soon = !Object.entries(PAGES).some(([pk, p]) => p.g === k && !pk.startsWith('m_'));
    return `<div class="tile ${ok ? '' : 'locked'}" data-m="${k}" style="--c:${m.color}">
      <div class="tico">${m.ico}</div><div class="tname">${L(m.ar, m.en)}</div>
      <div class="tstat" id="ts-${k}">${!ok ? L('لا توجد صلاحية', 'No access') : soon ? `<span class="pill gray">${L('قريباً', 'Coming soon')}</span>` : ''}</div></div>`;
  }).join('');
  $('#page').innerHTML = `<div class="page-head"><h1>RAFCO ERP</h1><div class="grow"></div><span class="muted">${esc(S.profile.full_name || '')} — ${ROLE_AR[S.profile.role]}</span></div>
    <div class="tiles">${tiles}</div>`;
  $$('.tile', $('#page')).forEach(t => t.onclick = () => { const k = t.dataset.m; if (!modVisible(k)) return toast('ليس لديك صلاحية لهذا القسم', true); go(firstPage(k)); });
  // quick numbers on the panels
  const set = (k, h) => { const el = $('#ts-' + k); if (el) el.innerHTML = h; };
  try {
    if (modVisible('sales')) { const r = await fetchAll(() => S.sb.from('rfqs').select('status')); set('sales', `${r.filter(x => ['new', 'estimating', 'quoted', 'revised', 'hold'].includes(x.status)).length} ${L('طلب تسعير مفتوح', 'open RFQs')}`); }
    if (modVisible('store')) { const r = await fetchAll(() => S.sb.from('v_stock').select('balance')); set('store', `${r.filter(x => nz(x.balance) > 0).length} ${L('صنف له رصيد', 'items in stock')}`); }
    if (modVisible('proc')) { const r = await fetchAll(() => S.sb.from('v_pos').select('status,delivery_status')); set('proc', `${r.filter(x => x.status === 'draft').length} ${L('أمر شراء للاعتماد', 'POs to approve')} — ${r.filter(x => ['approved', 'sent', 'partial'].includes(x.delivery_status)).length} ${L('في انتظار التوريد', 'awaiting delivery')}`); }
    if (modVisible('pm')) set('pm', `${S.projects.length} ${L('مشروع', 'projects')} — <span class="pill gray">${L('باقي الموديول قريباً', 'more coming soon')}</span>`);
  } catch (e) { /* numbers are optional */ }
}

function pageSoon(k) {
  const m = MODULES[k];
  $('#page').innerHTML = `<div class="page-head"><h1>${L(m.ar, m.en)}</h1><span class="pill gray">${L('قريباً', 'Coming soon')}</span></div>
    <div class="card"><p>${L('القسم ده هيتبني في المراحل الجاية، وهيحتوي على:', 'This module is coming in a next update and will include:')}</p><ul class="soon">${m.soon.map(s => `<li>${esc(L(s.split(' — ')[0], s.split(' — ')[1] || s))}</li>`).join('')}</ul></div>`;
}

// ---------------- Arabic + English labels ----------------
const EN = {
  'الرئيسية': 'Home', 'حركة المخزن': 'Store Movements', 'رصيد المخزن': 'Stock Balance', 'تقارير المخزن': 'Store Reports', 'أوزان القطاعات': 'Section Weights',
  'طلبات الشراء PR': 'Purchase Requests', 'المشاريع': 'Projects', 'المستخدمين': 'Users', 'سجل التعديلات': 'Audit Log', 'لوحة المبيعات': 'Sales Dashboard',
  'طلبات التسعير': 'RFQs / Estimation', 'الأوردرات': 'Orders', '+ أوردر جديد': '+ New Order', 'أوردراتي أنا': 'My orders', 'الإعدادات': 'Settings', 'الاستيميشن والكوتيشن': 'Estimation & Quotation', 'أنشأه': 'Created by', 'أنشأه (السيلز)': 'Created by (Sales)', 'العملاء': 'Clients', 'لوحة المشتريات': 'Procurement Dashboard', 'أوامر الشراء': 'Purchase Orders', 'الموردين': 'Suppliers',
  'التقارير': 'Reports', 'المستخدمين والصلاحيات': 'Users & Roles', 'طلبات التسعير (الاستيميشن)': 'RFQs (Estimation)', 'طلبات الشراء للمشاريع (PR)': 'Project Purchase Requests',
  'أوزان القطاعات (kg/m)': 'Section Weights', 'حسب الحالة': 'By Status', 'حسب المهندس': 'By Engineer', 'مواعيد التسليم القريبة': 'Upcoming Deadlines',
  'البيانات': 'Details', 'المباني': 'Buildings', 'الاستيميشن': 'Estimation', 'عروض الأسعار': 'Quotations', 'ملخص المشاريع': 'By Project', 'ملخص شهري': 'Monthly',
  'ملخص الموردين': 'By Supplier', 'ملخص حسب المقاس (زي شيت Reports)': 'By Size', 'الأصناف': 'Items', 'الاستلامات': 'Receipts', 'حسب المورد': 'By Supplier',
  // columns & fields
  'التاريخ': 'Date', 'نوع السند': 'Voucher', 'رقم المشروع': 'Project No.', 'المشروع': 'Project', 'كود المادة': 'Material Code', 'الوصف': 'Description',
  'وارد': 'In', 'منصرف': 'Out', 'مرتجع': 'Return', 'وزن القطعة kg': 'Unit Wt kg', 'الوزن الكلي kg': 'Total Wt kg', 'السعر': 'Price', 'المورد': 'Supplier',
  'المبنى': 'Building', 'المخزن': 'Store', 'ملاحظات': 'Notes', 'أدخلها': 'Entered by', 'النوع': 'Type', 'الرتبة': 'Grade', 'السمك': 'Thk', 'المقاس': 'Size', 'الطول': 'Length',
  'إجمالي الوارد': 'Total In', 'إجمالي المنصرف': 'Total Out', 'إجمالي المرتجع': 'Total Return', 'الرصيد': 'Balance', 'رصيد المشاريع': 'Projects Bal.', 'رصيد رافكو (1001)': 'RAFCO Bal.',
  'وزن الرصيد kg': 'Balance Wt kg', 'قيمة رصيد رافكو': 'RAFCO Value', 'تاريخ PR': 'PR Date', 'الكود': 'Code', 'المطلوب': 'Ordered', 'المستلم': 'Received', 'المتبقي': 'Remaining',
  'المنصرف للمصنع': 'Issued', 'المرتجع': 'Returned', 'الوزن المطلوب kg': 'Ordered Wt kg', 'اسم المشروع': 'Project Name', 'تاريخ الإضافة': 'Created', 'الاسم': 'Name',
  'الوقت': 'Time', 'المستخدم': 'User', 'العملية': 'Action', 'الجدول': 'Table', 'رقم السجل': 'Record', 'التفاصيل': 'Details', 'الحالة': 'Status', 'العدد': 'Count',
  'القيمة SAR': 'Value SAR', 'المهندس': 'Engineer', 'الطلبات': 'RFQs', 'مفتوح': 'Open', 'قيمة مفتوحة': 'Open Value', 'مُرسى': 'Won', 'قيمة المُرسى': 'Won Value',
  'رقم الجوب': 'Job No.', 'العميل': 'Client', 'الموقع': 'Location', 'النطاق': 'Scope', 'تاريخ الاستلام': 'Received', 'موعد التسليم': 'Due', 'آخر Rev': 'Last Rev',
  'قيمة آخر عرض SAR': 'Last Quote SAR', 'الوزن t': 'Weight t', 'قبل الضريبة': 'Before VAT', 'الإجمالي شامل الضريبة': 'Total incl. VAT', 'الدفع': 'Payment',
  'بالعربي': 'Arabic Name', 'المدينة': 'City', 'المسؤول': 'Contact', 'الجوال': 'Mobile', 'الإيميل': 'Email', 'الرقم الضريبي': 'VAT No.', 'طلبات تسعير': 'RFQs',
  'الرصيد بعد الحركة': 'Running Bal.', 'الشهر': 'Month', 'رقم أمر الشراء': 'PO No.', 'رقم PR': 'PR No.', 'الإجمالي SAR': 'Total SAR', 'نسبة الاستلام': 'Received %',
  'التصنيف': 'Category', 'أوامر الشراء (عدد)': 'POs', 'قيمة المشتريات': 'Spend', 'الكمية': 'Qty', 'الوحدة': 'Unit', 'سعر الوحدة': 'Unit Price', 'الإجمالي': 'Amount',
  'المستلم سابقاً': 'Received', 'كمية الاستلام': 'Receive Qty', 'مطلوب في': 'Required by', 'الحالة التوريد': 'Delivery',
  'من تاريخ': 'From', 'إلى تاريخ': 'To', 'الحركة': 'Direction', 'بحث': 'Search', 'السيري': 'Series', 'كلمة المرور': 'Password', 'البريد الإلكتروني': 'Email',
  'بحث (كود، وصف، مورد، PR، ملاحظات)': 'Search', 'بحث بالكود أو الوصف': 'Search', 'بحث (رقم، عميل، مشروع، موقع)': 'Search', 'المصدر (إيميل، واتساب، مناقصة…)': 'Source',
  'رابط فولدر المشروع (Drive)': 'Drive Folder Link', 'موعد تسليم العرض': 'Quote Due Date', 'العميل *': 'Client', 'اسم المشروع *': 'Project Name', 'الموقع *': 'Location',
  'رقم الجوب (تلقائي — ممكن تعدله)': 'Job No.', 'قيمة العقد SAR (شامل الضريبة)': 'Contract Value', 'الكمية المطلوبة': 'Qty Ordered',
  'تاريخ أمر الشراء': 'PO Date', 'شروط الدفع': 'Payment Terms', 'مكان التسليم': 'Delivery Place', 'شروط التوريد': 'Delivery Terms', 'خصم SAR': 'Discount', 'الضريبة %': 'VAT %',
  'المورد *': 'Supplier', 'المشروع *': 'Project', 'تاريخ الاستلام المطلوب': 'Required Date', 'رقم DN / فاتورة المورد': 'DN / Invoice',
  // kpis
  'عدد الحركات': 'Movements', 'عدد الأصناف': 'Items', 'إجمالي الرصيد (قطعة)': 'Total Pieces', 'وزن الرصيد': 'Stock Weight', 'قيمة رصيد رافكو SAR': 'RAFCO Stock Value',
  'أصناف رصيدها سالب': 'Negative Balances', 'عدد طلبات PR': 'PRs', 'أصناف لم تُستلم بالكامل': 'Open Items', 'وزن المتبقي': 'Remaining Weight', 'طلبات مفتوحة': 'Open RFQs',
  'قيمة العروض المفتوحة SAR': 'Open Quotes SAR', 'نسبة الترسية': 'Win Rate', 'مطلوب تسليمها خلال 7 أيام': 'Due in 7 days', 'إجمالي الوزن': 'Total Weight',
  'التكلفة SAR': 'Cost SAR', 'سعر البيع SAR (بدون ضريبة)': 'Selling Price SAR', 'هامش الربح': 'Margin', 'سعر الطن SAR': 'Price / ton', 'قيمة الوارد SAR': 'Value In SAR',
  'أوامر شراء للاعتماد': 'POs to Approve', 'في انتظار التوريد': 'Awaiting Delivery', 'مشتريات الشهر SAR': 'Spend this Month', 'أصناف PR مفتوحة': 'Open PR Items',
  // buttons
  'حفظ': 'Save', 'حذف': 'Delete', 'إلغاء': 'Cancel', 'نعم': 'Yes', 'عرض': 'Show', 'تصدير Excel': 'Export', 'استيراد من Excel': 'Import', 'سند إضافة': 'Receipt',
  'سند صرف': 'Issue', 'سند ارتجاع': 'Return', 'PR جديد': 'New PR', 'طلب تسعير جديد': 'New RFQ', 'عميل': 'Client', 'مبنى': 'Building', 'بند': 'Line', 'سطر': 'Line',
  'مشروع': 'Project', 'قطاع': 'Section', 'حفظ وطباعة': 'Save & Print', 'حفظ وفتح': 'Save & Open', 'حفظ PDF': 'PDF', 'حفظ الاستيميشن': 'Save Estimation',
  'تحميل الأصناف من PR': 'Load from PR', 'بنود قياسية للمبنى': 'Standard Lines', 'إصدار وحفظ PDF': 'Issue PDF', 'تحويل لمشروع': 'Convert to Project',
  'كارت الصنف': 'Item Card', 'تسجيل الدخول': 'Sign in', 'إنشاء الحساب': 'Sign up', 'أمر شراء جديد': 'New PO', 'مورد': 'Supplier', 'اعتماد': 'Approve',
  'تم الإرسال للمورد': 'Mark Sent', 'استلام في المخزن': 'Receive', 'إغلاق': 'Close', 'إلغاء أمر الشراء': 'Cancel PO', 'تأكيد الاستلام': 'Confirm Receipt',
  'تعديل': 'Edit', 'تحميل من PR': 'Load from PR', 'مقبول': 'Accepted', 'مرفوض': 'Rejected', 'مُرسل': 'Sent', 'التالي': 'Next', 'السابق': 'Prev'
};
// more English labels (engineering, estimation, quotation, messages)
Object.assign(EN, {
  'الاستيميشن والكوتيشن': 'Estimation & Quotation', 'التصميم': 'Design', 'الديتيلنج': 'Detailing', 'سجل التصميم': 'Design Log', 'سجل الديتيلنج': 'Detailing Log',
  'الهندسة': 'Engineering', 'المبيعات': 'Sales', 'المخازن': 'Store', 'المشتريات': 'Procurement', 'الحسابات': 'Accounting', 'إدارة المشاريع': 'Project Management',
  'التصنيع': 'Fabrication', 'التركيب': 'Installation', 'الإدارة': 'Admin', 'هندسة': 'Engineering', 'مدير': 'Admin', 'مبيعات': 'Sales', 'مشتريات': 'Procurement',
  'أمين مخزن': 'Storekeeper', 'أمين المخزن': 'Storekeeper', 'مشاهد (الإدارة)': 'Viewer', 'بانتظار الموافقة': 'Pending',
  'عدد المباني المسعّرة': 'Buildings Priced', 'السعر شامل الضريبة': 'Price incl. VAT', 'السعر شامل الضريبة SAR': 'Price incl. VAT SAR', 'السعر قبل الضريبة SAR': 'Price before VAT SAR',
  'المفتوحة': 'Open', 'الكل': 'All', 'جديد': 'New', 'جاري التسعير': 'Estimating', 'تم إرسال العرض': 'Quoted', 'عرض معدّل': 'Revised', 'تمت الترسية': 'Won',
  'لم نُرسَ': 'Lost', 'ملغي': 'Cancelled', 'معلّق': 'On Hold', 'مسودة': 'Draft', 'تم استبداله': 'Superseded',
  'شيت الحصر (SUMMARY)': 'Quantities (SUMMARY)', 'التسعير (PRICING)': 'Pricing (PRICING)', 'النتيجة': 'Result', 'نسخة': 'Duplicate', 'حفظ الأسعار كافتراضية': 'Save Rates as Default',
  'تعديلات غير محفوظة': 'unsaved changes', '● تعديلات غير محفوظة': '● unsaved changes', 'الوزن الكلي (حديد + بيرلين)': 'Total weight (steel + purlins)', 'كجم/م²': 'kg/m²',
  'مساحة المبنى': 'Building Area', 'البند': 'Item', 'الحديد الرئيسي': 'Main Steel', 'البيرلين': 'Purlins', 'الرودز': 'Rods', 'تغطية السقف': 'Roof Cladding', 'تغطية الحوائط': 'Wall Cladding',
  'جاري تحميل شيت الاستيميشن…': 'Loading the estimate sheet…', 'اسم المبنى': 'Building name', 'اسم النسخة': 'Copy name', 'تم': 'OK', 'تم حفظ الاستيميشن': 'Estimation saved',
  'تم حفظ الأسعار الافتراضية': 'Default rates saved', 'مفيش تعديلات في شيت التسعير': 'No changes in the pricing sheet', 'المدير بس اللي يقدر يغير الأسعار الافتراضية': 'Only the admin can change default rates',
  'في تعديلات مش محفوظة. تكمل؟': 'There are unsaved changes. Continue?', 'بنود قديمة': 'Old Lines', 'فولدر المشروع': 'Project Folder', 'تمت الترسية — تحويل لمشروع': 'Won — Convert to Project',
  'الخانات الملونة = مدخلات (زي الخانات الملونة في شيت الإكسيل). الخانات الرمادي = معادلات بتتحسب لوحدها.': 'Yellow cells are inputs (like the coloured cells in the Excel sheet). Grey cells are formulas.',
  // quotation
  'بيانات العرض': 'Quotation Details', 'حفظ مسودة': 'Save Draft', 'حفظ وإصدار Word': 'Save & Issue Word', 'تحميل Word': 'Download Word', 'تم حفظ المسودة': 'Draft saved',
  'تم إصدار عرض السعر Word': 'Word quotation issued', 'خانات ناقصة في العرض': 'Missing fields', 'عروض قديمة (PDF)': 'Old Quotations (PDF)', '+ بند': '+ Line', '+ مبنى': '+ Building',
  'حذف المبنى': 'Delete Building', 'الملاحظات بعد جدول الأسعار (كل سطر = ملاحظة)': 'Notes after the price table (one per line)', 'شروط الدفع (كل سطر = بند)': 'Payment terms (one per line)',
  '✨ RAFCO AI — استنتاج المواصفات': '✨ RAFCO AI — Extract Specs', '✨ RAFCO AI — استنتاج مواصفات المشروع': '✨ RAFCO AI — Extract Project Specs', 'ابدأ': 'Start', 'اختار ملف على الأقل': 'Choose at least one file',
  'RAFCO AI ملأ المواصفات': 'RAFCO AI filled the specs', 'راجع الخانات قبل الإصدار.': 'Review the fields before issuing.', 'أسئلة / تعارضات لازم تتأكد منها': 'Questions / conflicts to confirm',
  'RAFCO AI بيقرأ الملفات… (ممكن ياخد دقيقة)': 'RAFCO AI is reading the files… (may take a minute)', 'الريفيجن الجديد بيبدأ من آخر عرض': 'The new revision starts from the last one',
  'العرض بيتملي من الاستيميشن والمباني وثوابت عروض رافكو': 'Filled from the estimation, buildings and RAFCO quotation constants', 'مطلوب قبل الإصدار': 'Required before issue',
  // logs
  'بند جديد': 'New Item', 'رقم المشروع والبند مطلوبين': 'Project no. and item are required', 'رقم غير صحيح': 'Invalid number', 'حذف البند؟': 'Delete item?', 'المصمم': 'Designer', 'الديتيلر': 'Detailer',
  'حالة التصميم': 'Design Status', 'تاريخ البدء': 'Start Date', 'تاريخ الانتهاء': 'Finish Date', 'تاريخ الانتهاء المخطط': 'Planned Finish', 'تاريخ الاعتماد': 'Approval Date', 'تاريخ الترسية': 'Award Date',
  'تاريخ الشوب دروينج': 'Shop Drawing Date', 'تاريخ اعتماد التصميم': 'Design Approval Date', 'شوب دروينج للاعتماد': 'Shop Drawings for Approval', 'طلب المواد': 'Material Order',
  'طلب المسامير': 'Bolts Order', 'طلب الأنكور': 'Anchor Order', 'طلب الدهان': 'Paint Order', 'طلب الصاج والإكسسوارات': 'Sheeting & Accessories Order', 'طلب الميتال ديك': 'Metal Deck Order',
  'باكدج GA': 'GA Package', 'باكدج الأنكور': 'Anchor Package', 'باكدج التصنيع': 'Fabrication Package', 'باكدج التركيب': 'Erection Package', 'موديل تكلا': 'Tekla Model',
  'الوزن التقديري t': 'Est. Weight t', 'الوزن الفعلي t': 'Actual Weight t', 'الساعات المتوقعة': 'Planned Hours', 'الساعات الفعلية': 'Actual Hours', 'المراجع': 'Checker',
  'بنود جارية': 'In Progress', 'متأخرة عن الموعد': 'Late', 'متأخر': 'Late', 'في انتظار اعتماد الاستشاري': 'Awaiting Consultant Approval', 'الشغل الجاري لكل مهندس': 'Open Work per Engineer',
  'الجاري (غير منتهي)': 'Open (not finished)', 'باكدج التصنيع لم ينتهي': 'Fab. package not finished', 'معتمد ولم يُطلب الحديد': 'Approved, steel not ordered', 'لم يُطلب الحديد': 'Steel not ordered',
  // common
  'تأكيد': 'Confirm', 'خروج': 'Sign out', 'تسجيل الخروج': 'Sign out', 'تغيير كلمة المرور': 'Change Password', 'تحديث': 'Update', 'رجوع': 'Back', 'لاحقاً': 'Later',
  'قريباً': 'Coming soon', 'لا توجد صلاحية': 'No access', 'ليس لديك صلاحية لهذا القسم': 'You have no access to this module', 'باقي الموديول قريباً': 'more coming soon',
  'تم الحفظ': 'Saved', 'تم الحذف': 'Deleted', 'تم تغيير الحالة': 'Status changed', 'تم حفظ التعديل': 'Saved', 'جاري التحميل…': 'Loading…', 'لا توجد بيانات': 'No data', 'خطأ': 'Error',
  'تعذر التحميل': 'Could not load', 'تشغيل التحديث الآن': 'Update now', 'البرنامج على آخر إصدار': 'The app is up to date', 'جاري البحث عن تحديث…': 'Checking for updates…',
  'إنشاء حساب جديد': 'Create account', 'نسيت كلمة المرور؟': 'Forgot password?', 'لدي حساب — تسجيل الدخول': 'I have an account — Sign in', 'إرسال رابط تغيير كلمة المرور': 'Send reset link',
  'إعدادات الاتصال بالسيرفر': 'Server settings', 'كلمة المرور (6 أحرف على الأقل)': 'Password (min 6 chars)', 'كلمة المرور الجديدة': 'New password', 'الاسم': 'Name',
  'RAFCO ERP — نظام إدارة رافكو': 'RAFCO ERP', 'مبنى جديد': 'New Building', 'تعديل مبنى': 'Edit Building', 'عميل جديد': 'New Client', 'تعديل عميل': 'Edit Client', 'مورد جديد': 'New Supplier',
  'تعديل مورد': 'Edit Supplier', 'مشروع جديد': 'New Project', 'تعديل مشروع': 'Edit Project', 'قطاع جديد': 'New Section', 'تعديل قطاع': 'Edit Section', 'سند جديد': 'New Voucher',
  'نوع الفريم': 'Frame Type', 'العرض m': 'Width m', 'الطول m': 'Length m', 'البحور (Spans)': 'Spans', 'تباعد البايات': 'Bay Spacing', 'ارتفاع الإيف m': 'Eave Height m', 'ميل السقف': 'Roof Slope',
  'الحمل الميت': 'Dead Load', 'الحمل الحي': 'Live Load', 'الحمل الإضافي': 'Collateral Load', 'سرعة الرياح': 'Wind Speed', 'الأوناش': 'Cranes', 'الحوائط الجانبية': 'Side Walls', 'الحوائط الطرفية': 'End Walls',
  'اسم المبنى *': 'Building', 'تكلفة الوحدة': 'Unit Cost', 'ربح %': 'Markup %', 'سعر المتر المربع SAR': 'Price / m² SAR', 'إصدار عرض سعر': 'Issue Quotation', 'عرض سعر': 'Quotation',
  'حذف طلب التسعير': 'Delete RFQ', 'العميل واسم المشروع والموقع مطلوبين': 'Client, project name and location are required', 'الصلاحية': 'Role', 'نشط': 'Active', 'تاريخ التسجيل': 'Registered',
  'السجل التجاري': 'CR No.', 'العنوان': 'Address', 'الشخص المسؤول': 'Contact Person', 'الشخص المسؤول (Attn)': 'Contact (Attn)', 'اسم العميل (English) *': 'Client Name', 'اسم العميل بالعربي': 'Arabic Name',
  'اسم المورد (English) *': 'Supplier Name', 'اسم المورد بالعربي': 'Arabic Name', 'الوزن kg': 'Weight kg', 'الوزن kg/m': 'Weight kg/m', 'السمك mm': 'Thk mm', 'الرتبة Grade': 'Grade',
  'الوارد': 'In', 'المنصرف': 'Out', 'الصافي': 'Net', 'استلام': 'Receive', 'استلام جزئي': 'Partly Received', 'معتمد': 'Approved', 'مغلق': 'Closed', 'مُرسل للمورد': 'Sent to Supplier',
  'مسودة — للاعتماد': 'Draft — to approve', 'مستلم بالكامل / مغلق': 'Received / Closed', 'مغلق / ملغي': 'Closed / Cancelled', 'حفظ (مسودة)': 'Save (Draft)', 'فاتورة': 'Invoice',
  'كل المشاريع': 'All Projects', 'كل الأنواع': 'All Types', 'الأرصدة السالبة فقط': 'Negative only', 'الأصناف التي لها رصيد فقط': 'In stock only', 'صنف له رصيد': 'items in stock',
  'سند إضافة مخزن': 'Store Receipt Voucher', 'سند صرف مخزن': 'Store Issue Voucher', 'سند ارتجاع مخزن': 'Store Return Voucher', 'حذف الحركة': 'Delete Movement', 'حذف السطر': 'Delete Line',
  'طلب شراء جديد PR': 'New Purchase Request', 'اختر المشروع': 'Select project', 'الكود والوصف': 'Code & Description', 'الوزن التقديري': 'Est. Weight', 'صنف من PR': 'item from PR',
  'لا يوجد استيميشن — اضغط "+ مبنى" لبدء شيت جديد': 'No estimation yet — click "+ Building" to start a sheet', 'م.': 'Eng.', 'تحميل البيانات': 'Load Data', 'إضافة': 'Add', 'يدوي': 'Manual', 'مطلوب': 'Required', 'من': 'From', 'حركة': 'Movement', 'رقم': 'No.', 'سجل': 'Records'
});
const AR_RE = /[؀-ۿ]/;
const PATTERNS = [
  [/^الإجمالي \((\d+)\)$/, 'Total ($1)'], [/^صفحة (\d+) من (\d+) — (\d+) سجل$/, 'Page $1 of $2 — $3 records'],
  [/^الرصيد الحالي:\s*$/, 'Current balance: '], [/^تم حفظ (\d+) سطر$/, 'Saved $1 lines'], [/^(\d+) طلب تسعير مفتوح$/, '$1 open RFQs'], [/^→ (.+)$/, m => '← ' + (EN[m.slice(2)] || m.slice(2))], [/^عرض سعر Word — Rev(\d+)$/, 'Word Quotation — Rev$1'], [/^\+ عرض سعر Word — Rev(\d+)$/, '+ Word Quotation — Rev$1'], [/^الإجمالي$/, 'Total']
];
function tr(text) {
  const t = text.trim(); if (!t || !AR_RE.test(t)) return null;
  const m = t.match(/^([^\p{L}\p{N}]*)(.*?)(\s*\*)?$/u);
  const core = m[2].replace(/\s*\((\d+)\)$/, ''), cnt = (m[2].match(/\s*\((\d+)\)$/) || [''])[0];
  for (const [re, rep] of PATTERNS) if (re.test(t)) return text.replace(t, t.replace(re, rep));
  let en = EN[core] || EN[m[2]];
  if (en) return text.replace(t, m[1] + en + (EN[m[2]] ? '' : cnt) + (m[3] || ''));
  return null;
}
function translate(root) {
  if (LANG !== 'en' || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n; const todo = [];
  while ((n = w.nextNode())) { if (n.parentNode && ['SCRIPT', 'STYLE', 'TEXTAREA'].includes(n.parentNode.nodeName)) continue; const r = tr(n.nodeValue); if (r !== null && r !== n.nodeValue) todo.push([n, r]); }
  todo.forEach(([n, r]) => { n.nodeValue = r; });
  if (root.querySelectorAll) root.querySelectorAll('[placeholder],[title]').forEach(el => { for (const at of ['placeholder', 'title']) { const v = el.getAttribute(at); const r = v && tr(v); if (r) el.setAttribute(at, r); } });
}
if (LANG === 'en') {
  new MutationObserver(ms => { for (const m of ms) { for (const n of m.addedNodes) { if (n.nodeType === 1) translate(n); else if (n.nodeType === 3) { const r = tr(n.nodeValue); if (r !== null && r !== n.nodeValue) n.nodeValue = r; } } if (m.type === 'characterData') { const r = tr(m.target.nodeValue); if (r !== null && r !== m.target.nodeValue) m.target.nodeValue = r; } } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
  translate(document.body);
}
// language switch in the sidebar
{
  const me = $('.me'); const a = document.createElement('div');
  a.innerHTML = `<span class="link lang-tg" id="lang-tg">${LANG === 'en' ? 'عربي' : 'English'}</span>`;
  me.appendChild(a);
  $('#lang-tg').onclick = () => { try { localStorage.setItem('lang', LANG === 'en' ? 'ar' : 'en'); } catch (e) {} location.reload(); };
}

