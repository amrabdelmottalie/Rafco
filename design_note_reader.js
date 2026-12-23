/* RAFCO ERP — round 44 (TRIAL, not released): reads an engineer's note in Egyptian Arabic or English and turns it into change requests.
   Fixed rules only: no AI and nothing leaves the browser. It never sends anything itself: r43.js shows what was understood and the writer confirms.
   One entry point with a fixed output, so another reader can take its place:
     stReadNote(text, {members, marked, limit}) -> {items: [{members, change}], asks: [{q, opts: [{t, text}], num: {text}}], why: [reason], unknown: [word]}
       members  [{id, part: 'c' | 'r' | 'w' | 'b', side, kind, gl, ratio, sec: {d0, d1, bf1, tf1, tw, bf2, tf2} | null}],  marked  [id]
       asks     one detail is missing: picking a choice, or a number put in place of %, gives a new text to read again
       why      parts it did not understand. It never fills a gap by guessing. */
'use strict';

const stReadNote = (() => {
  const A = '(?:و|ف)?(?:ب|ل|ك)?(?:ال|ل)?', Z = '(?:ه|ها|هم|هن|هما)?', W = (ar, en) => new RegExp(`^(?:${A}(?:${ar || '(?!)'})${Z}|${en || '(?!)'})$`);
  const NEG = s => new RegExp(`^(?:ما|م)?(?:ت|ن|ي|ا)(?:${s})(?:ه|ها|هم|و|هو|ي|هاا?)*ش$`);
  const C = {
    COL: W('عمود|عمودين|عواميد|عمدان|عمد|اعمده|عمده|كولوم|كولومات', 'columns?|cols?'), RAF: W('رافتر|رافترين|رفاتر|رافترز|رافترات|رفتر|رفترات|رافطر', 'rafters?'), BEAM: W('كمره|كمرات|كمر|بيم', 'beams?|girders?'),
    ROD: W('سيخ|اسياخ|سترات|ستراتس|سترت|شداد|شدادات', 'struts?|rods?'), FRAME: W('فريم|فريمات|فريمين|محور|محاور|اكس|اكسات|جريد', 'gls?|grids?|gridlines?|frames?|axis'), MEM: W('عضو|اعضاء|عضوين|ممبر', 'members?|nos?'),
    DEPTH: W('عمق|عميق|عميقه|اعماق|غويط|غويطه|غميق|ديبث|دبث|اعمق', 'depths?|deep|deeper'), HEIGHT: W('ارتفاع|طول|بحر|سبان|ميل', 'heights?|length|span|slope'), FL: W('فلانشه|فلانش|فلانشات|فلانشتين|فلانجه|فلانج|فلانجات|فلانجتين|فلنشه|فلنش|فلنجه|فلنج|فلنشات|فلانشت|فلانجت|شفه|شفايف', 'flanges?|fl'),
    WEB: W('ويب|وب|ويبات|عصب|وتره', 'webs?'), THK: W('سمك|تخانه|تخانت|تخين|تخينه|سماكه|ثخانه|تخن|اتخن', 'thickness|thick|thicker|thk|thinner'), WID: W('عرض|عريض|عريضه|اعرض', 'width|wide|wider|narrower'), SEC: W('قطاع|قطاعات|سكشن|سيكشن|مقطع|بروفيل', 'sections?|profiles?|sizes?'),
    OUT: W('خارجي|خارجيه|بره|برا|برانيه', 'outer|outside|external'), IN: W('داخلي|داخليه|جوه|جوا|جوانيه', 'inner|inside|internal'), TOP: W('علوي|علويه|عليا|فوقانيه', 'top|upper'), BOT: W('سفلي|سفليه|سفلا|تحتانيه', 'bottom'),
    BRACE: W('تثبيت|تثبيته|مثبت|مثبته|مثبتات|تربيط|سند|مسنود|مسنوده|تحنيب|انبعاج|بريس|بريسنج|فلاي', 'unbraced|braced?|braces|bracing|restraints?|restrained|flybraces?|buckling'), PAR: /^(?:ly|lz|lx|unt|unb)$/, KPAR: /^(?:kx|ky|kz|cb|fyld|fy|fu)$/, WEAK: W('ضعيف|ضعيفه', 'weak|minor'), STRONGAX: /^(?:strong|major)$/,
    UP: W('زود|زودو|زودي|تزود|نزود|زياده|زيد|كبر|كبرو|كبري|تكبر|نكبر|اكبر|تخن|نتخن|اتخن|ارفع|نرفع', 'increase|raise|add|bigger|larger|thicker|wider|deeper|enlarge|upsize|thicken|widen|deepen|more'), DOWN: W('قلل|قللو|قللي|نقلل|تقلل|تقليل|صغر|صغرو|نصغر|تصغر|اصغر|نزل|ننزل|انزل|نقص|ننقص|انقص|خفض|اقل|ارفع2', 'reduce|decrease|lower|smaller|shallower|thinner|narrower|cut|less|drop|limit2'),
    SET: W('خلي|خليي|خليو|نخلي|تخلي|يبقي|تبقي|يبقو|نبقي|يكون|تكون|يكونو|اعمل|اعملو|نعمل|حط|حطو|نحط|استخدم|نستخدم|اجعل|غير|نغير|بدل|نبدل|عدل|عايز|عاوز|عايزين|عاوزين|محتاج|محتاجين|مطلوب', 'make|set|use|should|must|be|change|want|need|try'), KEEP: W('ثابت|ثابته|ثابتين|يفضل|تفضل|يفضلو|سيب|سيبو|سيبي|نسيب|حافظ|اترك|نترك|متسيب', 'keep|leave|hold|retain|freeze'), FIX: W('ثبت|ثبتو|نثبت', 'fix'),
    LIGHT: W('تتخفف|يتخفف|يتخففو|خفف|خففو|نخفف|تخفيف|اخف|وفر|نوفر|توفير|اوفر|اقتصادي|اقتصاديه', 'lighter|lighten|optimi[sz]e|economi[sz]e|economical|optimum'), HEAVY: W('تقيل|تقيله|ثقيل|ثقيله|اوفر2', 'heavy|overdesigned|oversized'), WEIGHT: W('وزن|اوزان', 'weight'), WEAKM: W('خفيف|خفيفه|رفيع|رفيعه|صغير|صغيره|ضيق', 'thin|small|undersized|narrow'),
    SAME: W('وحد|وحدو|نوحد|توحيد|موحد|موحده|نفس', 'unify|uniform|identical|same|equal'), ALL: W('كل|جميع|كله|كافه', 'all|every|each|entire|whole'), THIS: W('ده|دي|دول|دا|هذا|هذه|هادي|متعلم|متعلمه|متعلمين|محدد|محدده|محددين', 'this|these|those|that|it|them|selected|marked'),
    OVER: W('احمر|حمر|حمرا|حمراء|راسب|راسبه|فاشل|فاشله', 'red|overstressed|failed|failing|over'), LEFT: W('شمال|يسار|شمالي', 'left'), RIGHT: W('يمين|يمني|يمنه', 'right'), ENDF: W('اطراف|طرفيه|نهايه|طرف|جمالون|جمالونات', 'end|ends|gable'), WALL: W('حيطه|حيطان|حائط|حوائط|وول', 'wall|endwall|gable|wind'), MIDF: W('داخلي|داخليه|وسط|نص2|نمطي|نمطيه', 'interior|middle|typical|intermediate'), FIRST: W('اول|اولاني', 'first'), LAST: W('اخر|اخير|اخراني', 'last'),
    Q: W('ليه|لماذا|هل|ازاي|كيف|امتي|ايه|فين|مين', 'why|how|what|where|which|is|are|does|did'), POL: W('ممكن|ياريت|نقدر|تقدر|رجاء|سمحت|فضلك', 'please|can|could|pls|kindly|would'), COND: W('لو|اذا|عندما|لما', 'if|unless|when|maybe'), MAYBE: W('يمكن|غالبا|تقريبا|حوالي|شويه|شوي|حاجه2', 'maybe|perhaps|about|around|approximately|roughly|slightly|bit|little'), PAST: W('كان|كانت|كانو|اتغير|اتعمل|عملنا|غيرنا|زودنا|قللنا', 'was|were|had|did|changed|made'),
    OR: W('او|ولا', 'or'), EXC: W('الا|ماعدا|عدا|باستثناء', 'except|excluding|besides'), NEGW: W('محدش|مش|بلاش|بدون|لا|ما|ممنوع|اوعي|غيرما', 'no|not|never|without|dontx|avoid'), TO: /^(?:ل|لل|الي|لحد|to|عن|than|into|بقي|=)$/, BY: /^(?:ب|بمقدار|by|كمان|plus|extra|اضافي|اضافيه|زياده)$/, FROM: /^(?:من|from)$/, EACH: W('كل', 'every|each|at'), PCT: /^(?:%|بالميه|percent|في الميه)$/,
    PLACE: W('كامبر|ترخيم|حمل|احمال|طن|كجم|هونش|هانش|قمه|كورنيش|سبلايس|وصله|وصلات|قاعده|قواعد|مسامير|مسمار|بولت|بولتات|ونش|كرين|براكت|ستيفنر|لحام|دهان|مداده|مدادات|بيرلن|جيرت|كلادينج|اساس|اساسات|خرسانه|ميزانين|كانوبي|باب|شباك', 'camber|deflections?|loads?|tons?|kn|kg|haunch|ridge|eave|splices?|connections?|baseplates?|bolts?|cranes?|brackets?|stiffeners?|welds?|weld|paint|purlins?|girts?|cladding|foundations?|footings?|mezzanine|canopy|doors?|base|plate2'), DOUBLE: W('ضعف|ضاعف|ضاعفو|نضاعف|دوبل|مرتين', 'double|twice|half') };
  const NCHG = NEG('غير|تغير|لعب|لمس|عدل|بدل|حرك'), NUP = NEG('زود|كبر|تخن|عرض|عمق'), NDN = NEG('قلل|صغر|نقص|نزل'), NMAX = NEG('زيد|عدي|تعدي|كبر2'), NMIN = NEG('قل|نقص2');
  const STOP = new RegExp(`^(?:${A}(?:في|علي|من|عن|مع|قوي|اوي|جدا|خالص|بس|كده|كدا|برضه|برضو|يا|يعني|طيب|تمام|هو|هي|هم|هما|اللي|ان|انه|انها|علشان|عشان|لان|بحيث|حاجه|رقم|عند|بتاع|بتاعه|بتاعت|بتوع|واحد|دلوقتي|حالا|لازم|احنا|انا|هنا|هناك|حد|شكل|شكله|زي|ما|كمان|بعض|سمحت|فضلك|م|مهندس|الاوناش2)${Z}|و|ف|ل|ب|ال|a|an|the|of|on|in|at|for|to|is|so|very|too|much|and|also|then|now|here|with|by|its|their|they|we|i|you|as|please|only|just|mm|cm|m|than|will|t|s|x)$`);
  const NW = { صفر: 0, اتنين: 2, اثنين: 2, تلاته: 3, تلات: 3, ثلاثه: 3, تلت: 3, اربعه: 4, اربع: 4, خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, تمانيه: 8, تمن: 8, تمان: 8, ثمانيه: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10, اتناشر: 12, اثناعشر: 12, اربعتاشر: 14, خمستاشر: 15, ستاشر: 16, تمنتاشر: 18, تمانتاشر: 18, عشرين: 20, تلاتين: 30, اربعين: 40, خمسين: 50, ميه: 100, ميتين: 200, تلتميه: 300, تلاتميه: 300, ربعميه: 400, اربعميه: 400, خمسميه: 500, ستميه: 600, ستمايه: 600, سبعميه: 700, تمنميه: 800, تمانميه: 800, ثمانمايه: 800, تسعميه: 900, الف: 1000,
    two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12, sixteen: 16, twenty: 20 };
  const UN = { مم: 'mm', ملي: 'mm', ملم: 'mm', مللي: 'mm', ملليمتر: 'mm', مليمتر: 'mm', مليم: 'mm', mm: 'mm', mms: 'mm', millimeters: 'mm', millimeter: 'mm', سم: 'cm', سنتي: 'cm', سنتيمتر: 'cm', cm: 'cm', cms: 'cm', م: 'm', متر: 'm', امتار: 'm', مترا: 'm', m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm', mt: 'm' }, KU = { mm: 1, cm: 10, m: 1000 };
  const is = (t, ...k) => typeof t === 'string' && k.some(x => C[x].test(t));

  // same letters for every way of writing them, Western digits, numbers with their unit as one token {v, u}
  function tokens(raw) {
    let s = String(raw).toLowerCase().replace(/[\u064b-\u0652\u0670\u0640\u200e\u200f]/g, '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 1776).replace(/٫/g, '.').replace(/٬/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d{1,2})(?=\s*(?:م|متر|m)(?![a-z\u0621-\u064a]))/g, '$1.$2').replace(/don['’]?t|do not/g, ' dontx ').replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 × ').replace(/(\d{3})\s*في\s*(\d{1,2})(?![\d.])/g, '$1 × $2').replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1 to ').replace(/فى/g, 'في')  .replace(/(\d)\s*:\s*(?=\d)/g, '$1 / ').replace(/ما عدا/g, 'ماعدا').replace(/لو سمحت|من فضلك/g, ' ')
      .replace(/اند ?وول|end[ -]?wall/g, ' endwall ').replace(/fly[ -]?brac/g, 'flybrac').replace(/base[ -]plate/g, 'baseplate').replace(/m\.?m\.?(?![a-z])/g, 'mm').replace(/في الميه|بالميه/g, '%');
    const q = s.match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|[\u0621-\u064a]+|[%×/=+?؟.,،؛;:\n]/g) || [], o = [];
    for (let i = 0; i < q.length; i++) {
      let t = q[i], pre = ''; if (/^[\d.]*\d$/.test(t)) { o.push({ v: +t }); continue; }
      if (!(t in NW) && !(t in UN) && /^[ولب]/.test(t) && (t.slice(1) in NW || /^(?:متر|مترين|نص)$/.test(t.slice(1)))) { pre = t[0]; t = t.slice(1); } const P = o[o.length - 1];
      if (t in NW && !(t === 'ست' && !/^(?:م|مم|ملي|متر|امتار)$/.test(q[i + 1] || ''))) { if (pre === 'و' && P && P.w && P.v >= 100 && NW[t] < 100) { P.v += NW[t]; continue; } if (pre) o.push(pre); o.push({ v: NW[t], w: 1 }); continue; }
      if (t === 'مترين') { if (pre) o.push(pre); o.push({ v: 2, u: 'm' }); continue; }
      if (t === 'نص' && /^(?:متر|م)$/.test(q[i + 1] || '')) { if (pre && pre !== 'و') o.push(pre); o.push({ v: .5, u: 'm' }); i++; continue; }
      if (/^(?:نص|ربع|تلت)$/.test(t) && pre === 'و' && P && P.v != null && P.u) { P.v += t === 'نص' ? .5 : t === 'ربع' ? .25 : 1 / 3; continue; }
      if (t === 'و' && /^(?:نص|ربع)$/.test(q[i + 1] || '') && P && P.v != null && P.u) { P.v += q[i + 1] === 'نص' ? .5 : .25; i++; continue; }
      if (UN[t] && P && P.v != null && !P.u) { P.u = UN[t]; continue; }
      if (/^(?:متر|meter|metre)$/.test(t)) { if (pre) o.push(pre); o.push({ v: 1, u: 'm' }); continue; }
      o.push(pre + t);
    }
    return o;
  }
  const str = ts => ts.map(t => (typeof t === 'string' ? t : `${+t.v.toFixed(3)}${t.u ? ' ' + t.u : ''}`)).join(' ');
  const VERB = t => is(t, 'SET', 'UP', 'DOWN', 'KEEP', 'FIX', 'LIGHT', 'SAME') || NCHG.test(t) || NUP.test(t) || NDN.test(t), TOPIC = t => is(t, 'DEPTH', 'FL', 'WEB', 'THK', 'WID', 'BRACE', 'PAR', 'COL', 'RAF');

  function clauses(ts) {
    const o = [[]]; const cut = () => { if (o[o.length - 1].length) o.push([]); };
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i], c = o[o.length - 1], n = ts[i + 1], num = c.some((x, k) => x.v != null && !(k && is(c[k - 1], 'FRAME', 'MEM'))), verb = c.some(x => VERB(x) && !is(x, 'SET'));
      // a second kind of member shares the order before it unless an order of its own follows
      const own = (x, k) => num || (verb && (!is(x, 'COL', 'RAF') || ts.slice(k + 1, (ts.findIndex((y, j) => j > k && /^[.,،؛;:\n]$/.test(y)) + 1 || ts.length + 1) - 1).some(y => y.v != null || VERB(y))));
      if (typeof t !== 'string') { c.push(t); continue; }
      if (/^[,،]$/.test(t) && c.length && c[c.length - 1].v != null && !c[c.length - 1].u && n && n.v != null) { c.push('و'); continue; }
      if (/^[.,،؛;:\n]$/.test(t)) { cut(); continue; }
      if (/^(?:و?كمان|وبعدين|وبعد|also|then|وبرضه|بس|لكن|but|و?ايضا)$/.test(t) && !(is(n, 'BY') || (n && n.v != null))) { cut(); continue; }
      const w = /^و/.test(t) ? t.slice(1) : null, nx = /^(?:و|and|&)$/.test(t) ? n : null;
      if ((w && ((VERB(w) || NMAX.test(w) || NMIN.test(w)) || (TOPIC(w) && own(w, i)))) || (nx && typeof nx === 'string' && (VERB(nx) || (TOPIC(nx) && own(nx, i + 1))))) { cut(); o[o.length - 1].push(...(w ? [w] : [])); continue; }
      c.push(t);
    }
    return o.filter(c => c.length);
  }

  // which members the words name; the numbers used for it are taken out of the clause
  function target(ts, X, prev) {
    const all = X.members, mk = new Set(X.marked), use = ts.map(() => false), has = k => ts.some(t => is(t, k)), nums = (i, a) => { let j = i + 1; const o = []; while (j < ts.length) { const t = ts[j]; if (t.v != null && !t.u) { o.push(t.v); use[j] = true; if (/^(?:to|ل|لحد|لغايه|الي|-)$/.test(ts[j + 1]) && ts[j + 2]?.v != null && !ts[j + 2].u && a.has(ts[j + 2].v) && ts[j + 2].v > t.v) { for (let k = t.v + 1; k <= ts[j + 2].v; k++) o.push(k); use[j + 1] = use[j + 2] = true; j += 2; } } else if (/^(?:رقم|no|number|و|and|gl|من|from|line|#)$/.test(t) && (ts[j + 1]?.v != null || /^(?:رقم|من|from)$/.test(ts[j + 1]))) { use[j] = true; } else break; j++; } return o; };
    const gls = new Set(all.map(m => m.gl).filter(v => v != null)), ids = new Set(all.map(m => m.id)); let G = null, I = null, bad = '', ex = null; const xi = ts.findIndex(t => is(t, 'EXC'));
    ts.forEach((t, i) => { if (use[i] || typeof t !== 'string') return; const fr = is(t, 'FRAME'), me = is(t, 'MEM'); if (!fr && !me) return; const l = nums(i, fr ? gls : ids); if (!l.length) return; use[i] = true; const bd = l.filter(v => !(fr ? gls : ids).has(v)); if (bd.length) bad = `${fr ? L('مفيش فريم رقم', 'There is no frame') : L('مفيش عضو رقم', 'There is no member')} ${bd.join(', ')}`; if (xi >= 0 && i > xi) { ex = ex || []; ex.push(m => (fr ? l.includes(m.gl) : l.includes(m.id))); } else if (fr) G = [...(G || []), ...l]; else I = [...(I || []), ...l]; });
    // a member number written right after the word column or rafter
    ts.forEach((t, i) => { if (!use[i] && is(t, 'COL', 'RAF') && /^(?:رقم|no|number)$/.test(ts[i + 1]) && ids.has(ts[i + 2]?.v)) { use[i + 2] = true; I = [...(I || []), ts[i + 2].v]; } else if (!use[i] && is(t, 'COL', 'RAF') && ts[i + 1]?.v != null && !ts[i + 1].u && !/^(?:x|×)$/.test(ts[i + 2]) && ids.has(ts[i + 1].v) && !ts.slice(0, i + 1).some(x => is(x, 'FRAME')) && ts.some((x, k) => k > i + 1 && x.v != null)) { use[i + 1] = true; I = [...(I || []), ts[i + 1].v]; } });
    if (bad) return { bad };
    const wall = has('COL') && (ts.some((t, i) => is(t, 'WALL') && !(is(t, 'ENDF') && !/endwall|gable|جمالون/.test(t))) || ts.includes('ewc')) || ts.includes('ewc'), col = has('COL') && !wall, raf = has('RAF'), rod = has('ROD'), every = ts.some((t, i) => is(t, 'ALL') && !(ts[i + 1]?.v != null)), dem = has('THIS');
    const over = has('OVER') || ts.some((t, i) => /^فوق$/.test(t) && (is(ts[i + 1], 'ALL') || /حد|نسبه/.test(ts[i + 1] || '') || ts[i + 1]?.v === 1)); ts.forEach((t, i) => { if (/^فوق$/.test(t) && ts[i + 1]?.v === 1) use[i + 1] = true; });
    const inOrFl = ts.some(t => is(t, 'FL')), endf = has('ENDF') && !wall && ts.some(t => is(t, 'FRAME')) , midf = ts.some((t, i) => is(t, 'MIDF') && (is(ts[i - 1], 'FRAME') || (is(ts[i - 1], 'COL', 'RAF') && !inOrFl) || /^[a-z]/.test(t))), fst = has('FIRST') && has('FRAME'), lst = has('LAST') && has('FRAME'), lf = has('LEFT'), rt = has('RIGHT');
    const parts = [col && 'c', raf && 'r', wall && 'w', rod && 'b'].filter(Boolean), geo = G || I || endf || midf || fst || lst || lf || rt || over, any = parts.length || geo;
    if (!any && has('BEAM')) return { beam: true };
    let base; const plural = ts.some(t => /^(?:و|ف)?(?:ب|ل)?(?:ال|ل)?(?:عواميد|عمدان|عمد|اعمده|رفاتر|رافترات|رافترز|columns|rafters)$/.test(t));
    if (geo || (every && (any || has('MEM'))) || wall || rod) base = all; else if (prev && !any && !every) base = prev; else if (mk.size) base = all.filter(m => mk.has(m.id)); else if (prev && (!any || dem) && !every) base = prev; else if (any && (plural || every || wall || rod) && !dem) base = all; else if (every && !any) base = all; else return { none: true };
    if (every && !any && !has('SEC') && !has('MEM') && mk.size) base = all.filter(m => mk.has(m.id));
    const g0 = Math.min(...gls), g1 = Math.max(...gls);
    let r = base.filter(m => (!parts.length || parts.includes(m.part)) && (!G || G.includes(m.gl)) && (!I || I.includes(m.id)) && (!endf || m.kind === 'end') && (!midf || /^interior/.test(m.kind || '')) && (!(fst || lst) || (fst && m.gl === g0) || (lst && m.gl === g1)) && (!lf || m.side === 'l') && (!rt || m.side === 'r') && (!over || (m.ratio != null && m.ratio > (m.part === 'b' ? 1 : X.limit))));
    if (xi >= 0) { if (!ex) return { bad: L('الاستثناء مش واضح. اكتب رقم الفريم أو العضو', 'The exception is not clear. Write the frame or member number') }; r = r.filter(m => !ex.some(f => f(m))); }
    if (!r.length) return parts.length && mk.size && base !== all ? { mismatch: parts, all: all.filter(m => parts.includes(m.part)).length } : { bad: L('مفيش أعضاء بالوصف ده في الموديل', 'No members in the model fit this description') };
    return { list: r, use, named: !!any, dem };
  }

  const L1 = { mm: [100, 2000] }, inR = (v, r) => v >= r[0] - 1e-9 && v <= r[1] + 1e-9, r1 = v => +v.toFixed(2);
  const DIM = { depth: [L('العمق', 'depth'), L1.mm], bf: [L('عرض الفلانشة', 'flange width'), ST_LIM.bf], tf: [L('سمك الفلانشة', 'flange thickness'), ST_LIM.tf], tw: [L('سمك الويب', 'web thickness'), ST_LIM.tw], len: [L('المسافة بين المثبتات', 'distance between braces'), [100, 100000]] };

  return function read(text, X) {
    const out = { items: [], asks: [], why: [], unknown: [] }, ts = tokens(text), cs = clauses(ts); if (!cs.length) return out;
    const full = (i, extra) => cs.map((c, k) => (k === i ? extra : str(c))).join('. '), polite = ts.some(t => is(t, 'POL')), hasNum = ts.some(t => t.v != null), mem = { t: null, dim: null, part: {}, verb: '', hang: null }; let marks = 0;
    const why = t => { if (!out.why.includes(t)) out.why.push(t); }, add = (list, change) => { const ids = list.map(m => m.id); if (ids.length) out.items.push({ members: ids, change }); };
    const question = ts.some(t => /^[?؟]$/.test(t)) || ts.some((t, i) => is(t, 'Q') && !(/^(?:is|are|what|which|did|does|ايه)$/.test(t) && i > 0));
    if (question && !(ts.some(t => is(t, 'OR')) && ts.filter(t => t.v != null).length > 1) && !(polite && hasNum && ts.some(VERB))) { why(L('دي سؤال، فهتروح لمهندس يرد عليه', 'This is a question, so an engineer will answer it')); return out; }

    cs.forEach((c0, ci) => {
      const c = c0.filter(t => !/^[?؟+]$/.test(t)), here = str(c), ask = (q, opts, num) => out.asks.push({ q, opts: (opts || []).map(([t, x]) => ({ t, text: full(ci, x) })), ...(num ? { num: { text: full(ci, num) } } : {}) }), has = (...k) => c.some(t => is(t, ...k)), say = t => why(`«${here}»: ${t}`);
      // what this reader must not touch
      if (has('COND')) return say(L('ده شرط أو احتمال، مش طلب محدد', 'this is a condition, not a definite request'));
      if (has('PAST')) return say(L('ده وصف لحاجة حصلت، مش طلب', 'this describes something that happened, not a request'));
      if (c.some(t => is(t, 'PLACE'))) return say(L('ده بيتعمل في RAFCO-Frame أو محتاج مهندس، مش تعديل قطاع', 'this belongs to RAFCO-Frame or to an engineer, it is not a section change'));
      if (c.some(t => /^%$/.test(t)) || has('DOUBLE')) return say(L('اكتب القيمة بالمم بدل النسبة', 'write the value in mm instead of a proportion'));
      if (has('KPAR') || has('KPAR')) return say(L('المعامل ده مش من الطلبات المتاحة', 'this parameter is not one of the available requests'));
      if (c.some(t => is(t, 'MAYBE') && !/^(?:شويه|شوي|slightly|bit|little)$/.test(t)) && c.some(t => t.v != null)) return say(L('القيمة تقريبية. اكتب رقم محدد', 'the value is approximate. Write a definite number'));

      const T = target(c, X, mem.t); if (T.bad) return say(T.bad);
      if (T.beam) return ask(L('تقصد أنهي أعضاء بكلمة كمرة؟', 'Which members do you mean by beam?'), [[L('الرافتر', 'The rafters'), c.map(t => (is(t, 'BEAM') ? L('الرافترات', 'rafters') : str([t]))).join(' ')]]);
      if (T.mismatch && !c.some(t => VERB(t) || t.v != null) && !has('DEPTH', 'FL', 'WEB', 'THK', 'HEAVY', 'WEAKM')) return;
      if (T.mismatch) { const nm = T.mismatch.includes('c') ? L('الأعمدة', 'columns') : T.mismatch.includes('r') ? L('الرافترات', 'rafters') : L('الأعضاء دي', 'these'); return ask(L('اللي متعلّم مش من النوع اللي كتبته. تقصد إيه؟', 'The marked members are not of the kind you wrote. What do you mean?'), T.mismatch.length === 1 && 'cr'.includes(T.mismatch[0]) ? [[`${L('كل', 'All')} ${nm}`, `${L('كل', 'all')} ${nm} ${c.filter(t => !is(t, 'COL', 'RAF', 'THIS')).map(t => str([t])).join(' ')}`], [L('المتعلّم', 'The marked members'), c.filter(t => !is(t, 'COL', 'RAF')).map(t => str([t])).join(' ')]] : []); }
      const N = []; c.forEach((t, i) => { if (t.v == null || (T.use && T.use[i])) return; N.push({ v: t.v, u: t.u, i, to: C.TO.test(c[i - 1] || '') || /^ل/.test(c[i - 1] || '') && c[i - 1] === 'ل', by: C.BY.test(c[i - 1] || '') || C.BY.test(c[i + 1] || ''), from: C.FROM.test(c[i - 1] || '') && !/(?:اكتر|اكبر|اعلي|ازيد|اقل|اصغر)$/.test(c[i - 2] || '') || /^(?:بدل|مش|instead|not|كان)$/.test(c[i - 1] || '') || (c[i - 1] === 'of' && c[i - 2] === 'instead'), pair: c[i + 1] === '×' ? 1 : c[i - 1] === '×' ? 2 : 0 }); });
      // the words nobody explained
      for (const t of c) if (typeof t === 'string' && !/^[×/=%]$/.test(t) && !STOP.test(t) && !Object.values(C).some(r => r.test(t)) && !NCHG.test(t) && !NUP.test(t) && !NDN.test(t) && !NMAX.test(t) && !NMIN.test(t) && !/^(?:maximum|max|minimum|min|most|least|exceed|أقصي|اقصي|ماكس|ماكسيمم|ادني|بالكتير|حد|يزيد|يقل|تزيد|تقل|اقل|لحد|لغايه|ewc|فوق|محور|زي|ضلع|نسبه)$/.test(t.replace(/^(?:و|ب|ال|بال|علي)/, '')) && !/^(?:و?الا(?:قصي|دني|قل)|علي)$/.test(t)) out.unknown.push(t); else marks++;

      const J = ' ' + here + ' ', part = { fl: has('FL'), web: has('WEB'), out: has('OUT'), in: has('IN') && has('FL'), top: has('TOP') && has('FL'), bot: has('BOT') && has('FL') };
      const more0 = c.some(t => is(t, 'NEGW') && !is(t, 'OR')), over0 = / عن \d/.test(J), max = (more0 && /(?:اكتر|اكبر|اعلي|ازيد|زياده) (?:من|عن) \d/.test(J)) || (!more0 && /(?:اقل|اصغر) (?:من|عن) \d/.test(J)) || (over0 && c.some(t => NUP.test(t))) || c.some(t => NMAX.test(t)) || /(?:^|\s)(?:و?(?:ال)?(?:اقصي|ماكس|ماكسيمم)|بالكتير|maximum|max|at most|up to|(?:not|no) (?:more|exceed|deeper|thicker|wider)|exceed|لا (?:يزيد|تزيد)|ما (?:يزيد|تزيد)|لا (?:يتعدي|تتعدي))/.test(J), min = (more0 && /(?:اقل|اصغر) (?:من|عن) \d/.test(J)) || (over0 && c.some(t => NDN.test(t))) || c.some(t => NMIN.test(t)) || /(?:^|\s)(?:و?(?:ال)?ادني|minimum|min|at least|(?:not|no) (?:less|thinner)|لا (?:يقل|تقل)|ما (?:يقل|تقل)|علي الاقل|اقل (?:سمك|عمق|عرض|تخانه|حاجه))(?=\s)/.test(J);
      const no = c.some((t, i) => is(t, 'NEGW') && !is(t, 'OR') && c[i + 1]?.v == null), nUp = c.some(t => NUP.test(t)), nDn = c.some(t => NDN.test(t)), neg = no && !max && !min, dUp = c.some((t, i) => is(t, 'UP') && !(is(t, 'DEPTH', 'WID') && !/er$|en$/.test(t))), dDn = has('DOWN') && !/اقل (?:سمك|عمق|عرض|تخانه|حاجه)|علي الاقل/.test(J);
      let dim = has('DEPTH') || (/ارتفاع (?:ال)?(?:قطاع|ويب|سكشن)/.test(J)) ? 'depth' : has('WID') && !part.web ? 'bf' : has('THK') ? 't' : '', brace = has('BRACE', 'PAR') || (has('FIX') && N.length && c.some((t, i) => is(t, 'EACH') && c[i + 1]?.v != null));
      if (has('HEIGHT') && dim !== 'depth' && !brace) return say(L('أبعاد المبنى بتتغير في بيانات المبنى، مش من الملاحظات', 'building dimensions change in the building data, not in notes'));
      if (dim === '' && part.web) dim = 't'; if (dim === '' && !part.fl && !brace && N.length && mem.dim) { dim = mem.dim; if (!part.fl && !part.web) Object.assign(part, { ...mem.part }); } else if (dim === 't' && !part.fl && !part.web && (mem.part.fl || mem.part.web)) Object.assign(part, mem.part);
      const verb = dUp ? 'up' : dDn ? 'down' : has('SET') ? 'set' : ''; let dir = verb === 'up' || verb === 'down' ? verb : verb === '' ? mem.verb : '';
      if (T.list && (T.named || !mem.t)) mem.t = T.list;
      const whole = T.none ? null : T.list, need = () => { if (whole) return true; say(L('علّم الأعضاء في الموديل الأول، أو اكتب اسمهم زي "كل الأعمدة" أو "فريم 5"', 'mark the members in the model first, or name them, such as "all columns" or "frame 5"')); return false; };
      const built = () => { const l = whole.filter(m => m.sec); if (!l.length) say(L('الـ struts والأسياخ قطاعها بيتغير في RAFCO-Frame بس', 'struts and rods change in RAFCO-Frame only')); return l; };
      const nums = N.filter(n => !n.from); mem.hang = null;
      if (mem.brace && nums.length && c.some((t, i) => is(t, 'EACH') && c[i + 1]?.v != null)) brace = true; mem.brace = brace;
      if (N.length && !c.some(VERB) && !max && !min && (/ (?:ال)?(?:حالي|حاليه|دلوقتي|حاليا|now|currently|current) /.test(J) || / (?:is|are) /.test(J))) return say(L('ده وصف للوضع الحالي، مش طلب', 'this describes the present state, not a request'));

      if (has('WEIGHT') && (has('KEEP') || nUp || nDn || neg)) return say(L('الوزن بيطلع من القطاعات. اكتب المطلوب في القطاع نفسه', 'the weight follows from the sections. Write what the section should be'));
      // keep it as it is
      const keepW = has('KEEP') || /زي ما (?:هو|هي|هم|هما)|as (?:it )?is(?=\s)|as they are/.test(J) || (has('FIX') && !brace), keepN = c.some(t => NCHG.test(t)) || (neg && (nUp || nDn || has('UP', 'DOWN') || c.some(t => /^(?:change|تغير|نغير|تغيير|تعديل|تعدل|تلمس|يلمس|يغير|يعدل|نعدل|نلمس|touch|modify|غير)$/.test(t)))) || nUp || nDn;
      if ((keepW || keepN) && !N.length) {
        if (!need()) return; const l = built(); if (!l.length) return; const only = []; if (dim === 'depth') only.push('depth'); if (dim === 'bf') only.push('width'); if (part.fl && dim !== 'bf') only.push('flange'); if (part.web) only.push('web'); if (dim === 't' && !part.fl && !part.web) only.push('flange', 'web');
        return add(l, only.length ? { type: 'keep', only: [...new Set(only)] } : { type: 'keep' });
      }
      if (N.length && !nums.length) return say(L('الرقم مكتوب كقيمة قديمة أو مرفوضة. اكتب القيمة المطلوبة', 'the number reads as an old or unwanted value. Write the value you want'));
      if ((keepN || neg) && nums.length && !max && !min) return say(L('مش واضح المطلوب بالظبط مع النفي والرقم. اكتبها زي "العمق ما يزيدش عن 800"', 'the negative and the number together are not clear. Write it like "depth no more than 800"'));
      if (has('SAME') || /زي بعض/.test(J)) { if (nums.length || dim || part.fl || part.web) return say(L('أقدر أوحّد القطاع كله بس، مش جزء منه', 'only the whole section can be made the same, not one part of it')); if (!need()) return; const l = built(); if (!l.length) return; if (l.length < 2) return say(L('محتاج أكتر من عضو عشان أوحّدهم', 'more than one member is needed')); return add(l, { type: 'same_section' }); }
      if (!nums.length && (has('LIGHT') || (has('WEIGHT') && dDn))) { if (!need()) return; const l = built(); if (l.length) add(l, { type: 'lighter' }); return; }
      if (!nums.length && has('HEAVY') && ts.some(t => is(t, 'LIGHT'))) return;
      if (!nums.length && has('HEAVY')) return ask(L('العضو تقيل. تحب أعمل إيه؟', 'The member is heavy. What should be done?'), [[L('خففه لأقل وزن آمن', 'Make it as light as is safe'), `${here} ${L('خففه', 'lighter')}`]]);
      if (has('OR') && nums.length > 1) return ask(L('كتبت أكتر من قيمة. أنهي واحدة؟', 'You wrote more than one value. Which one?'), nums.map(n => [str([n]), c.filter((t, i) => !(is(t, 'OR') || (nums.some(k => k.i === i) && i !== n.i))).map(t => str([t])).join(' ')]));

      // a full section: 200x12 / 8 / 200x14
      const tri = here.match(/(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?)(?: mm)? \/ (\d+(?:\.\d+)?)(?: mm)? \/ (\d+(?:\.\d+)?) × (\d+(?:\.\d+)?)/);
      if (tri) { const [b1, t1, w, b2, t2] = tri.slice(1).map(Number); if (!inR(b1, ST_LIM.bf) || !inR(b2, ST_LIM.bf) || !inR(t1, ST_LIM.tf) || !inR(t2, ST_LIM.tf) || !inR(w, ST_LIM.tw)) return say(L('القطاع بره حدود الألواح المعتمدة', 'the section is outside the approved plate limits')); if (b1 !== b2) return say(L('RAFCO-Frame بياخد عرض واحد للفلانشتين', 'RAFCO-Frame takes one width for both flanges')); if (!need()) return; const l = built(); if (l.length) add(l, { type: 'section', outer_flange: [b1, t1], web: w, inner_flange: [b2, t2] }); return; }

      // distance between braces
      if (brace) {
        const P = c.filter(t => is(t, 'PAR')).map(t => t.toUpperCase()); if (has('WEAK')) P.push('LY'); if (has('STRONGAX')) P.push('LZ'); if (part.fl || has('OUT', 'IN', 'TOP', 'BOT')) { if (has('OUT', 'TOP')) P.push('UNT'); if (has('IN', 'BOT')) P.push('UNB'); if (part.fl && !has('OUT', 'TOP', 'IN', 'BOT')) P.push('UNT', 'UNB'); }
        if (!nums.length) return ask(L('المسافة بين المثبتات كام متر؟', 'What is the distance between braces, in metres?'), [], `${here} ${L('كل', 'every')} % m`);
        if (nums.length > 1) return say(L('فيه أكتر من رقم للتثبيت. اكتب كل واحد في سطر', 'there is more than one brace distance. Write each on its own line'));
        const n = nums[0]; let v = n.u ? n.v * KU[n.u] / 1000 : n.v <= 20 ? n.v : n.v >= 500 ? n.v / 1000 : null; if (n.by || dUp || dDn && !n.to) return say(L('اكتب المسافة نفسها، مش الزيادة أو النقص', 'write the distance itself, not the difference'));
        if (v == null) return ask(`${n.v}: ${L('الوحدة إيه؟', 'which unit?')}`, [[`${n.v} ${L('سم', 'cm')}`, here.replace(String(n.v), n.v + ' cm')], [`${n.v} ${L('مم', 'mm')}`, here.replace(String(n.v), n.v + ' mm')]]); if (!inR(v, [.1, 100])) return say(L('المسافة مش منطقية', 'the distance is not reasonable'));
        if (!P.length) return ask(`${L('التثبيت كل', 'Braces every')} ${r1(v)} ${L('متر، لإيه؟', 'm, for what?')}`, [[L('المحور الضعيف والفلانشتين', 'Weak axis and both flanges'), `ly unt unb ${here}`], [L('المحور الضعيف بس', 'Weak axis only'), `ly ${here}`], [L('الفلانشة الداخلية بس', 'Inner flange only'), `unb ${here}`]]);
        if (!need()) return; const l = whole.filter(m => m.sec); if (!l.length) return built(); return add(l, { type: 'unbraced', ...Object.fromEntries([...new Set(P)].map(k => [k, r1(v)])) });
      }

      // nothing to set yet: remember the subject, a later part of the note may give the number
      const subj = dim || part.fl || part.web;
      if (!nums.length) {
        if (!subj && !has('UP', 'DOWN', 'WEAKM') && !(ci === 0 && /^قوي/.test(here) && c.length > 1)) { if (has('SET') && !T.list) say(L('محتاج تفاصيل أكتر', 'more detail is needed')); else mem.hang = null; if (has('SET')) mem.open = here; return; }
        mem.dim = dim || (part.fl || part.web ? 't' : null); mem.part = { ...part }; mem.verb = dir; mem.hang = { ci, here, dim, part, dir: dUp || has('WEAKM') || /^قوي/.test(here) ? 'up' : dDn ? 'down' : dim === 'depth' ? 'max' : '' }; mem.wait = mem.hang; return;
      }
      mem.wait = null; mem.open = null;
      if (!need()) return; const l = built(); if (!l.length) return;

      // flange written as width x thickness
      const pr = N.filter(n => n.pair); if (pr.length) {
        if (pr.length !== 2 || part.web || N.some(n => !n.pair && !n.from)) return say(L('المقاس مش واضح. اكتبه زي 200×12 / 8 / 200×12', 'the size is not clear. Write it like 200×12 / 8 / 200×12')); const [b, t] = [pr[0].v, pr[1].v];
        if (!part.fl) return ask(`${b}×${t}: ${L('ده مقاس الفلانشة؟', 'is this the flange size?')}`, [[L('أيوه، الفلانشتين', 'Yes, both flanges'), `${L('الفلانشة', 'flange')} ${here}`]]);
        if (!inR(b, ST_LIM.bf) || !inR(t, ST_LIM.tf)) return say(L('المقاس بره حدود الألواح المعتمدة', 'the size is outside the approved plate limits')); const sd = side(l, part); if (sd === null) return; return plates(l, sd === 'both' ? { bf: b, tf_outer: t, tf_inner: t } : { bf: b, ['tf_' + sd]: t });
      }
      if (nums.length > 1) return say(L('فيه أكتر من رقم. اكتب كل طلب في سطر', 'there is more than one number. Write each request on its own line'));
      const n = nums[0], cap = max ? 'max' : min ? 'min' : '';
      let mm = n.u ? n.v * KU[n.u] : n.v;
      // which dimension
      let D = dim === 'depth' ? 'depth' : dim === 'bf' ? 'bf' : part.web && !part.fl ? 'tw' : part.fl && !part.web ? (dim === 't' ? 'tf' : '') : '';
      if (part.fl && part.web && dim !== 'depth' && dim !== 'bf') D = 'both';
      if (!D && dim === 't') return ask(L('سمك إيه؟', 'Thickness of what?'), [[L('الفلانشة', 'Flange'), `${L('سمك الفلانشة', 'flange thickness')} ${here}`], [L('الويب', 'Web'), `${L('سمك الويب', 'web thickness')} ${here}`]]);
      const delta = (dUp || dDn || dir) && !n.to && !cap;
      if (!D && part.fl) { if (mm <= (delta && !n.by ? 50 : n.by ? 10 : 50) && !(delta && mm > 10 && mm < 125 && !inR(mm, ST_LIM.tf))) D = 'tf'; else if (mm >= 125 || (delta && mm >= 25)) D = 'bf'; else if (!inR(mm, ST_LIM.tf) && !inR(mm, ST_LIM.bf)) return say(L('الرقم مش سمك ولا عرض مسموح للفلانشة', 'the number is neither an allowed flange thickness nor an allowed width')); else return ask(L('الرقم ده سمك ولا عرض الفلانشة؟', 'Is this the flange thickness or its width?'), [[L('السمك', 'Thickness'), `${L('سمك', 'thickness')} ${here}`], [L('العرض', 'Width'), `${L('عرض', 'width')} ${here}`]]); }
      if (!D && c.some(t => out.unknown.includes(t))) return say(L('فيه رقم مش عارف هو لإيه', 'there is a number whose meaning is not clear'));
      if (!D) return ask(`${str([n])}: ${L('ده إيه؟', 'what is this?')}`, [[L('أقصى عمق', 'Maximum depth'), `${L('العمق', 'depth')} ${here}`, L1.mm], [L('سمك الفلانشة', 'Flange thickness'), `${L('سمك الفلانشة', 'flange thickness')} ${here}`, ST_LIM.tf], [L('عرض الفلانشة', 'Flange width'), `${L('عرض الفلانشة', 'flange width')} ${here}`, ST_LIM.bf], [L('سمك الويب', 'Web thickness'), `${L('سمك الويب', 'web thickness')} ${here}`, ST_LIM.tw]].filter(o => inR(mm, o[2])));
      const R = D === 'both' ? ST_LIM.tw : DIM[D][1], cur = m => (D === 'depth' ? Math.max(m.sec.d0, m.sec.d1) : D === 'bf' ? m.sec.bf1 : D === 'tw' ? m.sec.tw : Math.max(m.sec.tf1, m.sec.tf2));
      const swap = u => here.replace(new RegExp(`(^|\\s)${String(+n.v.toFixed(3)).replace('.', '\\.')}(?: (?:mm|cm|m))?(?=\\s|$)`), `$1${n.v} ${u}`);
      mem.dim = D === 'depth' ? 'depth' : D === 'bf' ? 'bf' : 't'; mem.part = { ...part }; mem.verb = dir;

      // to a value, or by a difference?
      let rel = false;
      if (delta || (n.by && !cap)) {
        const up = dir !== 'down' && !dDn, v2 = l.map(m => cur(m) + (up ? mm : -mm)), okR = v2.every(v => inR(v, R)) && mm <= (D === 'depth' ? 600 : D === 'bf' ? 300 : 12), okA = inR(mm, R) && l.every(m => (up ? mm > cur(m) : mm < cur(m)));
        if (n.by || (dUp && /^(?:add|زياده)$/.test(c.find(t => is(t, 'UP')) || ''))) { if (!okR) return say(L('النتيجة هتبقى بره الحدود', 'the result would be outside the limits')); rel = true; }
        else if (okR && okA) return ask(`${str([n])}: ${L('القيمة الجديدة ولا فرق على الحالي؟', 'the new value, or a difference from the present one?')}`, [[`${L('تبقى', 'Becomes')} ${str([n])}`, here.replace(str([n]), `${L('ل', 'to')} ${str([n])}`)], [`${up ? L('تزيد', 'Increase by') : L('تقل', 'Reduce by')} ${str([n])}`, here.replace(str([n]), `${L('ب', 'by')} ${str([n])}`)]]);
        else if (okR) rel = true; else if (!okA) return say(inR(mm, R) ? L('الرقم عكس الاتجاه المطلوب بالنسبة للقطاع الحالي', 'the number goes against the requested direction for the present section') : `${DIM[D === 'both' ? 'tw' : D][0]} ${L('لازم يبقى من', 'must be from')} ${R[0]} ${L('لـ', 'to')} ${R[1]} ${L('مم', 'mm')}`);
      }
      if (!rel && !inR(mm, R)) { // a unit slip gets a question, never a silent correction
        const alt = ['mm', 'cm', 'm'].filter(u => u !== n.u && inR(n.v * KU[u], R)); if (alt.length) return ask(`${str([n])}: ${L('تقصد إيه؟', 'what do you mean?')}`, alt.map(u => [`${r1(n.v * KU[u])} ${L('مم', 'mm')}`, swap(u)]));
        return say(`${DIM[D === 'both' ? 'tw' : D][0]} ${L('لازم يبقى من', 'must be from')} ${R[0]} ${L('لـ', 'to')} ${R[1]} ${L('مم', 'mm')}`);
      }
      if (dir && n.to && !cap && l.every(m => (dir === 'up' ? mm <= cur(m) : mm >= cur(m)))) return say(L('القطاع الحالي وصل للقيمة دي أو عدّاها، فالاتجاه عكس المطلوب', 'the present section is already at or past this value, so the direction does not fit'));

      if (D === 'depth') {
        if (rel) { if (l.some(m => Math.abs(m.sec.d0 - m.sec.d1) > 1)) return say(L('فيهم أعضاء متدرجة العمق. اكتب أقصى عمق بدل الفرق', 'some of these members are tapered. Write a maximum depth instead of a difference')); const g = group(l, m => r1(Math.round(cur(m)) + (dir === 'down' || dDn ? -mm : mm))); return add(l, { type: 'set_depth', sets: g.map(([v, ids]) => ({ members: ids, mm: v })) }); }
        if (cap === 'min') return add(l, { type: 'min_depth', mm }); if (cap !== 'max' && dir === 'up') return add(l, { type: 'set_depth', sets: [{ members: l.map(m => m.id), mm }] });
        return add(l, { type: 'max_depth', mm });
      }
      if (cap) { if (D === 'bf') return add(l, { type: cap + '_width', mm }); return add(l, { type: cap + '_thickness', ...(D !== 'tw' ? { flange: mm } : {}), ...(D !== 'tf' ? { web: mm } : {}) }); }
      const s = rel ? (dir === 'down' || dDn ? -mm : mm) : 0;
      if (D === 'bf') return plates(l, { bf: mm }, rel ? m => ({ bf: m.sec.bf1 + s }) : null);
      const sd = D === 'tw' ? '' : side(l, part); if (sd === null) return; const f = (o, i, w) => ({ ...(D !== 'tw' && sd !== 'inner' ? { tf_outer: o } : {}), ...(D !== 'tw' && sd !== 'outer' ? { tf_inner: i } : {}), ...(D !== 'tf' ? { tw: w } : {}) });
      return plates(l, f(mm, mm, mm), rel ? m => f(m.sec.tf1 + s, m.sec.tf2 + s, m.sec.tw + s) : null);

      function side(l2, p) { const o = p.out || p.top && l2.every(m => m.part === 'r'), i = p.in || p.bot && l2.every(m => m.part === 'r'); if ((p.top || p.bot) && !o && !i) { ask(L('أنهي فلانشة في العمود؟', 'Which flange of the column?'), [[L('الخارجية', 'Outer'), here.replace(/\S*(?:علوي|عليا|سفلي|فوقاني|تحتاني|top|upper|bottom)\S*/, L('الخارجية', 'outer'))], [L('الداخلية', 'Inner'), here.replace(/\S*(?:علوي|عليا|سفلي|فوقاني|تحتاني|top|upper|bottom)\S*/, L('الداخلية', 'inner'))]]); return null; } return o && !i ? 'outer' : i && !o ? 'inner' : 'both'; }
      function group(l2, k) { const g = new Map(); for (const m of l2) { const v = k(m); g.set(v, [...(g.get(v) || []), m.id]); } return [...g]; }
      function plates(l2, v, each) {
        const g = each ? group(l2, m => JSON.stringify(each(m))).map(([k, ids]) => ({ members: ids, ...JSON.parse(k) })) : [{ members: l2.map(m => m.id), ...v }];
        for (const x of g) for (const [k, r] of [['bf', ST_LIM.bf], ['tf_outer', ST_LIM.tf], ['tf_inner', ST_LIM.tf], ['tw', ST_LIM.tw]]) if (x[k] != null && !inR(x[k], r)) return say(L('النتيجة هتبقى بره حدود الألواح المعتمدة', 'the result would be outside the approved plate limits'));
        const ids = l2.map(m => m.id), old = !each && out.items.find(i => i.change.type === 'plates' && i.change.sets.length === 1 && String(i.members) === String(ids)); if (old) { if (Object.keys(v).some(k => k in old.change.sets[0] && old.change.sets[0][k] !== v[k])) return clash(old); Object.assign(old.change.sets[0], v); return; } out.items.push({ members: ids, change: { type: 'plates', sets: g } }); }
      function clash(old) { out.items.splice(out.items.indexOf(old), 1); say(L('فيه قيمتين مختلفتين لنفس الحاجة', 'two different values for the same thing')); }
    });
    if (out.why.length && out.items.length && question) out.items = [];
    // a subject with no number: ask for it
    const w = mem.wait; if (w && !out.items.length) { const f = (t, x) => ({ t, text: full(w.ci, x) }), nm = w.dim === 'depth' ? DIM.depth[0] : w.dim === 'bf' ? DIM.bf[0] : w.part.web ? DIM.tw[0] : DIM.tf[0];
      if (!w.dim && !w.part.fl && !w.part.web) out.asks.push({ q: w.dir === 'down' ? L('تصغّر إيه؟', 'Make what smaller?') : L('تكبّر إيه؟', 'Make what bigger?'), opts: w.dir === 'down' ? [f(L('خففه لأقل وزن آمن', 'As light as is safe'), `${w.here} ${L('خففه', 'lighter')}`), f(L('أقلل سمك الفلانشة 2 مم', 'Flange thickness by 2 mm'), `${w.here} ${L('قلل سمك الفلانشة ب 2 مم', 'reduce flange thickness by 2 mm')}`)] : [f(L('أزوّد سمك الفلانشة 2 مم', 'Flange thickness by 2 mm'), `${w.here} ${L('زود سمك الفلانشة ب 2 مم', 'increase flange thickness by 2 mm')}`), f(L('أزوّد سمك الويب 2 مم', 'Web thickness by 2 mm'), `${w.here} ${L('زود سمك الويب ب 2 مم', 'increase web thickness by 2 mm')}`)] });
      else out.asks.push({ q: `${nm}: ${L('كام مم؟', 'how many mm?')}`, opts: [], num: { text: full(w.ci, `${w.here} ${L('ل', 'to')} % mm`) } }); }
    else if (w) why(`«${w.here}»: ${L('محتاج رقم', 'a number is needed')}`);
    // two orders that cannot both be done on the same members
    for (const a of [...out.items]) for (const b of out.items) if (a !== b && a.members.some(x => b.members.includes(x)) && ((a.change.type === b.change.type && ['max_depth', 'min_depth', 'section', 'set_depth'].includes(a.change.type) && JSON.stringify(a.change) !== JSON.stringify(b.change)) || (a.change.type === 'keep' && !a.change.only && b.change.type !== 'keep' && b.change.type !== 'unbraced'))) { why(L('فيه طلبين عكس بعض على نفس الأعضاء', 'two requests contradict each other on the same members')); out.items = []; break; }
    if (mem.open && !out.items.length && !out.asks.length) why(L('محتاج تفاصيل أكتر: إيه اللي يتغير وبكام؟', 'More detail is needed: what should change, and to what value?'));
    if (out.unknown.length > marks) { out.items = []; out.asks = []; why(L('معظم الكلام مش من الطلبات اللي أعرفها', 'Most of the words are not requests I know')); }
    if (!out.items.length && !out.asks.length && !out.why.length) why(L('ما لقيتش طلب تعديل محدد', 'No definite change request was found'));
    return out;
  };
})();
