/* RAFCO ERP — Estimation: the prices beside the BOQ of RAFCO-Frame, and weights that can't be put in the price because the building is approved (Amro, 2 Jan 2027).
   1. The BOQ card has its prices under it. A changed price counts at once, without a new design, and goes with the next design too (inputs._rframe.rates_over, as on the form).
      The price of the quotation is still the one of the Pricing tab; the card says so and opens it.
   2. An approved building says why the button that puts the weights in the price is missing, and unlocks it from there.
   No SQL. */
'use strict';
const PX_ADD = { erect: ['Site', 'Erection', 'all steel'], trans: ['Site', 'Transport', 'all steel'] };   // the engine writes these lines only when they have a price
/** the BOQ of the engine with other prices: the same quantities, nothing designed again */
function pxPrice(pr, over) {
  const o = Object.fromEntries(Object.entries(over || {}).filter(([, v]) => v !== '' && v != null && isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
  const rates = { ...(pr.rates || {}), ...o }; if (!Object.keys(o).length || !(pr.lines || []).length) return pr;
  const r2 = v => Math.round(v * 100) / 100, lines = pr.lines.map(l => { const r = o[l.rate_key]; return r == null || r === Number(l.rate) ? l : { ...l, rate: r, amount: r2(nz(l.qty) * r) }; });
  for (const [k, [group, item, section]] of Object.entries(PX_ADD)) if (o[k] > 0 && !lines.some(l => l.rate_key === k)) lines.push({ group, item, section, qty: nz(pr.steel_t), unit: 't', rate: o[k], rate_key: k, amount: r2(nz(pr.steel_t) * o[k]) });
  const sub = lines.reduce((a, l) => a + nz(l.amount), 0), mk = sub * nz(rates.markup) / 100, ex = sub + mk, vat = ex * nz(rates.vat) / 100;
  return { ...pr, rates, lines, rates_given: [...new Set([...(pr.rates_given || []), ...Object.keys(o)])], subtotal: r2(sub), markup: r2(mk), total_excl_vat: r2(ex), vat: r2(vat), total: r2(ex + vat), price_per_m2: Math.round(ex / Math.max(nz(pr.area), 1) * 10) / 10 };
}
const pxCard = out => $$('.rf75-card', out).find(c => /\(BOQ\)/.test(c.querySelector('h4')?.textContent || ''));
function pxDraw(root, ctx, pr) {
  const out = $('#rf-out', root), old = out && pxCard(out); if (!old) return;
  const over = () => ctx.est().inputs?._rframe?.rates_over || {}, open = ctx.ed && ctx.est().status !== 'approved', now = pxPrice(pr, over());
  const box = document.createElement('div'); box.innerHTML = rf75Cards({ pricing: now, summary: {} }, {}).join(''); const card = box.firstElementChild; if (!card) return;
  if ($('details', old)?.open) $('details', card).open = true;
  const keys = new Set([...now.lines.map(l => l.rate_key), 'erect', 'trans', 'markup', 'vat']), ov = over();
  $('.rf75-qs', card).insertAdjacentHTML('afterend', `<div class="px-box" style="margin:8px 0;padding:8px 10px;border:1px solid var(--line);border-radius:8px"><b>✎ ${L('عدّل الأسعار', 'Edit the prices')}</b>
      <div class="muted">${L('اكتب السعر والإجمالي بيتغير على طول من غير تصميم جديد. الأسعار دي لجدول RAFCO-Frame ده بس.', 'Type a price and the total changes at once, without a new design. These prices are for this RAFCO-Frame table only.')}</div>
      <div class="efs" style="margin-top:6px">${RF75_RK.filter(([k]) => keys.has(k)).map(([k, t, u]) => `<div class="ef"><label>${esc(t)} <span class="muted ltr">${esc(u)}</span></label><input class="num ${ov[k] != null ? 'ed' : ''}" inputmode="decimal" data-px="${k}" aria-label="${esc(t)}" value="${esc(now.rates?.[k] ?? '')}" ${open ? '' : 'disabled'}>${ov[k] != null && open ? ` <span class="link" data-pxx="${k}" title="${L('رجّع السعر اللي التصميم اتحسب بيه', 'Back to the price the design was counted with')}">↺</span>` : ''}</div>`).join('')}</div>
      <div style="margin-top:8px">${L('سعر الكوتيشن بيتعدل من تاب التسعير.', 'The price of the quotation is edited in the Pricing tab.')}${ctx.show ? ` <button type="button" class="btn sm" data-pxp>💰 ${L('افتح أسعار الكوتيشن', 'Open the quotation prices')}</button>` : ''}</div>
      ${!open && ctx.ed ? `<div class="msg wait" style="margin-top:6px">🔒 ${L('المبنى معتمد، فالأسعار مقفولة. فك الاعتماد الأول.', 'The building is approved, so the prices are locked. Unlock it first.')}</div>` : ''}</div>`);
  old.replaceWith(card);
  const set = (k, v) => { const o = { ...over() }; if (v == null) delete o[k]; else o[k] = v; rf75Save(ctx, { rates_over: o });
    const f = $(`#rf-form [data-rt="${k}"]`, root); if (f) f.value = v ?? { ...rf75SheetRates(ctx.eng), ...o }[k] ?? ''; pxDraw(root, ctx, pr); };
  $$('[data-px]', card).forEach(i => i.onchange = () => { const t = i.value.trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬]/g, '').replace(/٫/g, '.');
    if (t === '') return set(i.dataset.px, null); if (!(Number(t) >= 0)) { toast(L('رقم بس', 'Numbers only'), true); return pxDraw(root, ctx, pr); } set(i.dataset.px, Number(t)); });
  $$('[data-pxx]', card).forEach(x => x.onclick = () => set(x.dataset.pxx, null));
  const p = $('[data-pxp]', card); if (p) p.onclick = () => ctx.show('pricing');
  const R = ctx.est().inputs?._rframe; if (R?.pricing) Object.assign(R.pricing, { total_excl_vat: now.total_excl_vat, price_per_m2: now.price_per_m2 });
}
/** approved with the weights of this design not in the price: say it where the button would be */
function pxLocked(root, ctx, j) {
  const e = ctx.est(), R = e.inputs?._rframe || {}; if (e.status !== 'approved' || !ctx.ed || $('#rf-apply', root) || (R.applied_at && !(new Date(R.at) > new Date(R.applied_at)))) return;
  const p = $$('#rf-out .panel.wide:not(.rf75-card)', root).find(x => x.querySelector('h4')?.textContent.trim().startsWith('💰')); if (!p) return;
  const may = ctx.unlock && canUnapprove();
  p.insertAdjacentHTML('beforeend', `<div class="msg neg" data-px-lock style="margin-top:6px">⚠ ${L(`المبنى اتعمد من غير أوزان التصميم ده، فالوزن (${fmt(nz(j.result?.summary?.total_kg) / 1000, 2)} طن من غير الوصلات) مش داخل في السعر.`, `The building was approved without the weights of this design, so the weight (${fmt(nz(j.result?.summary?.total_kg) / 1000, 2)} t without connections) is not in the price.`)}
    ${may ? `<div style="margin-top:6px"><button type="button" class="btn" data-px-unlock>🔓 ${L('فك الاعتماد عشان تحط الأوزان', 'Unlock to put the weights in')}</button></div>` : ` ${L('اطلب من رئيس القسم يفك الاعتماد.', 'Ask the head of the department to unlock it.')}`}</div>`);
  const b = $('[data-px-unlock]', p); if (b) b.onclick = () => Promise.resolve(ctx.unlock()).catch(fail);
}
{ const base = rfResult; rfResult = function (root, ctx, j) {
  const x = base(root, ctx, j); if (ctx.design) return x;
  try { if (j?.result?.pricing) pxDraw(root, ctx, j.result.pricing); pxLocked(root, ctx, j); } catch (e) { console.warn('boq prices', e); }
  return x;
}; }
