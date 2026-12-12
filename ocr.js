/* RAFCO ERP — note 19: offline document reading (iqama / licence / istimara) with the RAFCO Gate Pass engine: Tesseract ara+eng, face-api, pdf.js,
   rotation fix, Arabic ↔ English names, Hijri → Gregorian expiry. ~17 MB, loaded only when a document is read. RAFCO AI is the fallback. */
'use strict';
(function () {
const NAMES=`mohamed,muhammad,mohammed,mohammad,mohamad,muhammed|محمد
ahmed,ahmad|أحمد
ali|علي
hassan,hasan|حسن
hussein,hussain,husain,hosain|حسين
abdullah,abdalla,abdallah,abdulla|عبدالله
abdelrahman,abdulrahman,abdurrahman,abdelrahmaan,abd elrahman|عبدالرحمن
abdelaziz,abdulaziz,abdelazeez|عبدالعزيز
abdelfattah,abdulfattah,abdelfatah|عبدالفتاح
abdelmottalie,abdelmotaal,abdelmoteleb,abdelmotaleb,abdulmutaal|عبدالمتعال
abdelmoneim,abdulmunim,abdelmonem|عبدالمنعم
abdelhamid,abdulhamid,abdelhameed|عبدالحميد
abdelkarim,abdulkarim,abdelkareem|عبدالكريم
abdelghani,abdulghani|عبدالغني
abdelhady,abdulhadi|عبدالهادي
abdelsalam,abdulsalam|عبدالسلام
abdelnasser,abdulnasser,abdelnaser|عبدالناصر
abdelwahab,abdulwahab|عبدالوهاب
abdelmajeed,abdulmajeed,abdelmagid|عبدالمجيد
abdelmohsen,abdulmohsen|عبدالمحسن
abdelmalek,abdulmalik|عبدالملك
abdelsattar,abdulsattar|عبدالستار
abdelhalim,abdulhalim|عبدالحليم
abdelqader,abdulqader,abdelkader|عبدالقادر
abdellatif,abdullatif,abdelatif|عبداللطيف
amr,amro,amru|عمرو
omar,umar|عمر
osama,usama|أسامة
ibrahim,ebrahim|إبراهيم
ismail,ismael,esmail|إسماعيل
youssef,yousef,yusuf,yousuf,youssif|يوسف
khaled,khalid|خالد
mahmoud,mahmood,mahmud|محمود
mostafa,mustafa,moustafa,mustapha|مصطفى
saeed,said,saied|سعيد
salem|سالم
sami|سامي
samir,sameer|سمير
sayed,sayyid,elsayed,alsayed,elsayyed|السيد
sherif,sharif,shereef|شريف
tarek,tariq,tarik|طارق
taha|طه
waleed,walid|وليد
yasser,yasir|ياسر
zaid,zayd|زيد
zayed|زايد
fahad,fahd|فهد
faisal,faysal,feisal|فيصل
nasser,naser,nasir|ناصر
majed,majid,maged|ماجد
rashed,rashid,rashad|راشد
sultan|سلطان
turki|تركي
nawaf|نواف
saud,saoud|سعود
hamed,hamid,hameed|حامد
hamad|حمد
hamdy,hamdi|حمدي
kamal,kamel|كمال
gamal,jamal|جمال
magdy,majdi,magdi|مجدي
medhat,midhat|مدحت
nabil|نبيل
nour,noor|نور
adel,adil|عادل
ashraf|أشرف
atef,atif|عاطف
ayman|أيمن
bilal|بلال
emad,imad|عماد
essam,isam|عصام
ezzat,izzat|عزت
fathy,fathi|فتحي
hany,hani|هاني
hisham,hesham|هشام
hossam,husam,hosam|حسام
karim,kareem|كريم
lotfy,lotfi|لطفي
maher,mahir|ماهر
mohsen,muhsin|محسن
mourad,murad|مراد
nader,nadir|نادر
rami|رامي
ramadan|رمضان
reda,rida,ridha|رضا
saad,sad|سعد
saber,sabir|صابر
salah|صلاح
shaban|شعبان
tamer,tamir|تامر
wael|وائل
yahya,yehia|يحيى
zakaria,zakariya|زكريا
ziad,ziyad|زياد
eid|عيد
gaber,jaber,jabir|جابر
hamza|حمزة
idris,edris|إدريس
khamis|خميس
mansour,mansoor|منصور
moataz,mutaz|معتز
nasr|نصر
qasem,kassem,qasim|قاسم
radwan,ridwan|رضوان
sabry,sabri|صبري
shehata|شحاتة
soliman,sulaiman,suleiman,sulayman|سليمان
taher,tahir|طاهر
talaat|طلعت
tawfik,tawfiq,tawfeek|توفيق
anwar|أنور
farouk,faruk|فاروق
fouad,fuad|فؤاد
galal,jalal|جلال
hosni,husni|حسني
mamdouh,mamdoh|ممدوح
mounir,munir|منير
refaat,rifaat|رفعت
sameh,sameh|سامح
sobhi,subhi|صبحي
wagdy,wagdi|وجدي
mohab|مهاب
hatem,hatim|حاتم
haitham,haytham|هيثم
mazen|مازن
bassem,basem|باسم
tamim|تميم
fadi|فادي
fares,faris|فارس
firas|فراس
jihad|جهاد
raed,raid|رائد
rayan,ryan|ريان
saleh,salih|صالح
shaker,shakir|شاكر
sufian,sofian|سفيان
suhail,sohail|سهيل
usman,othman,osman|عثمان
bakr|بكر
anas|أنس`;
const EN2AR={},AR2EN={};
const nrmAr=s=>s.replace(/[ً-ٟـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه");
NAMES.split("\n").forEach(l=>{const[e,a]=l.split("|");const ens=e.split(",");ens.forEach(x=>{EN2AR[x.trim()]=a});AR2EN[nrmAr(a)]=ens[0].trim().replace(/^./,c=>c.toUpperCase())});
const AR_LET={"ا":"a","ب":"b","ت":"t","ث":"th","ج":"j","ح":"h","خ":"kh","د":"d","ذ":"dh","ر":"r","ز":"z","س":"s","ش":"sh","ص":"s","ض":"d","ط":"t","ظ":"z","ع":"a","غ":"gh","ف":"f","ق":"q","ك":"k","ل":"l","م":"m","ن":"n","ه":"h","و":"w","ي":"y","ة":"a","ى":"a","ء":"","أ":"a","إ":"i","آ":"a","ئ":"y","ؤ":"w"};
const AR_VOW=new Set(["ا","أ","إ","آ","و","ي","ى","ة","ع","ء","ئ","ؤ"]);
function ar2enWord(w){
  const n=nrmAr(w);
  if(AR2EN[n])return AR2EN[n];
  let m=n.match(/^عبدال(.+)$/);if(m)return "Abdel"+ar2enWord("ال"+m[1]).replace(/^Al-?/,"").toLowerCase();
  m=n.match(/^ال(.{2,})$/);if(m)return "Al-"+ar2enWord(m[1]);
  let o="",prev="";
  for(const ch of n){
    let t=AR_LET[ch];if(t===undefined)continue;
    if(ch==="ا"&&o!=="")t="a";
    if(ch==="و"&&prev&&!AR_VOW.has(prev))t="o";
    if(ch==="ي"&&prev&&!AR_VOW.has(prev))t="i";
    if(prev&&!AR_VOW.has(prev)&&!AR_VOW.has(ch)&&ch!=="ا")o+="a";
    o+=t;prev=ch;
  }
  return o.replace(/aa+/g,"a").replace(/^./,c=>c.toUpperCase());
}
function arToEn(s){return s.trim().split(/\s+/).filter(Boolean).map(ar2enWord).join(" ")}
const EN_DI=[["sh","ش"],["kh","خ"],["gh","غ"],["th","ث"],["dh","ذ"],["ch","تش"],["ph","ف"],["aa","ا"],["oo","و"],["ou","و"],["ee","ي"],["ei","ي"],["ai","ي"],["ay","ي"]];
const EN_C={b:"ب",c:"ك",d:"د",f:"ف",g:"ج",h:"ه",j:"ج",k:"ك",l:"ل",m:"م",n:"ن",p:"ب",q:"ق",r:"ر",s:"س",t:"ت",v:"ف",w:"و",x:"كس",y:"ي",z:"ز"};
function en2arWord(w){
  const k=w.toLowerCase().replace(/[^a-z]/g,"");
  if(!k)return "";
  if(EN2AR[k])return EN2AR[k];
  let m=k.match(/^abd[eu]l(.+)$/);
  if(m)return "عبد"+(EN2AR[m[1]]||"ال"+en2arWord(m[1]));
  m=k.match(/^[ae]l(.{3,})$/);
  if(m&&w.match(/^[AaEe]l[-']/))return "ال"+en2arWord(m[1]);
  let i=0,o="";
  while(i<k.length){
    const two=k.substr(i,2),di=EN_DI.find(d=>d[0]===two);
    if(di){o+=di[1];i+=2;continue}
    const c=k[i];
    if("aeiou".includes(c)){
      if(i===0)o+=(c==="a"||c==="o"||c==="u")?"أ":"إ";
      else if(i===k.length-1&&c==="a")o+="ا";
      else if(c==="o"&&i<k.length-1&&false)o+="و";
      i++;continue;
    }
    o+=EN_C[c]||"";i++;
  }
  return o;
}
function enToAr(s){return s.trim().split(/\s+/).filter(Boolean).map(en2arWord).join(" ")}

// ===================== engine (from the RAFCO Gate Pass app, adapted) =====================
const OCR_BASE = 'ocr/';
const RD = window.RAFCO_DATA = window.RAFCO_DATA || {};
function ocrLoad(src) { return new Promise((res, rej) => { src = OCR_BASE + src; if (document.querySelector('script[data-s="' + src + '"]')) return res();
  const s = document.createElement('script'); s.src = src; s.dataset.s = src; s.onload = res; s.onerror = () => rej(new Error('OCR: ' + src)); document.head.appendChild(s); }); }
const simdOK = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } })();
const b64u8 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const absU = p => new URL(OCR_BASE + p, location.href).href;
async function makeWorker(lang) {   // real files (the ERP security policy does not allow code inside blob workers)
  await ocrLoad('tesseract.min.js');
  // 2.23.2: the OCR engine (4 MB) and language data (4.6 MB) are not in every update any more: they come from
  // app-updates/assets once; the language data is kept in the worker's IndexedDB, the engine in the HTTP cache.
  const RA = window.REMOTE_ASSETS, core = simdOK ? 'core-simd.js' : 'core-plain.js';
  if (RA && RA.core && RA.lang && window.assetUrl) { try {
    return await Tesseract.createWorker(lang, 1, { workerPath: absU('worker.min.js'), corePath: assetUrl(RA.core + '/' + core), langPath: assetUrl(RA.lang), workerBlobURL: false, cacheMethod: 'write' });
  } catch (e) { console.warn('OCR remote assets', e); } }
  return Tesseract.createWorker(lang, 1, { workerPath: absU('worker.min.js'), corePath: absU(core), langPath: absU('lang'), workerBlobURL: false, cacheMethod: 'none' });
}
let OCR_W = null, OCR_WA = null;
const getW = async () => OCR_W || (OCR_W = await makeWorker('eng'));
const getWA = async () => OCR_WA || (OCR_WA = await makeWorker('ara'));
const AR_SKIP = /المملكة|العربية|السعودية|وزارة|الداخلية|هوية|مقيم|الجنسية|المهنة|تاريخ|الميلاد|الانتهاء|الاصدار|الإصدار|صاحب|العمل|الديانة|الاسم|رقم|الاقامة|الإقامة|جواز|سفر|هجري|ميلادي|الجهة|مكان|الجنس|ذكر|انثى|أنثى|مسلم|المصدر|بطاقة|عمل|وظيفة|الحالة|رخصة|قيادة|المرور|استمارة|تسجيل|مركبة/;
function parseArName(t) {
  const rev = s => [...s].reverse().join(''); const clean = raw => raw.replace(/[ً-ٟ]/g, '').replace(/[^؀-ۿ ]/g, ' ').replace(/\s+/g, ' ').trim();
  let lines = t.split(/\n/).map(clean).filter(l => l.length > 3);
  if (lines.filter(l => AR_SKIP.test(rev(l))).length > lines.filter(l => AR_SKIP.test(l)).length) lines = lines.map(rev);
  let labeled = '', best = '';
  for (const ln0 of lines) { const isLab = /^(ا{1,2}ل?اسم|اسم)\s/.test(ln0); const ln = ln0.replace(/^(ا{1,2}ل?اسم|اسم)\s*/, '').trim(); const words = ln.split(' ').filter(w => w.length > 1);
    if (words.length < 2 || words.length > 6 || AR_SKIP.test(ln)) continue; if (isLab && !labeled) labeled = words.join(' '); if (ln.length > best.length) best = words.join(' '); }
  return labeled || best;
}
const COUNTRIES = { SAU: 'Saudi', EGY: 'Egyptian', YEM: 'Yemeni', SYR: 'Syrian', JOR: 'Jordanian', PAK: 'Pakistani', IND: 'Indian', BGD: 'Bangladeshi', PHL: 'Filipino', SDN: 'Sudanese', NPL: 'Nepalese', LKA: 'Sri Lankan', IDN: 'Indonesian', ETH: 'Ethiopian', KEN: 'Kenyan', TUR: 'Turkish', PSE: 'Palestinian', LBN: 'Lebanese', IRQ: 'Iraqi', MAR: 'Moroccan', TUN: 'Tunisian', DZA: 'Algerian', USA: 'American', GBR: 'British', CHN: 'Chinese', NGA: 'Nigerian', UGA: 'Ugandan', ERI: 'Eritrean', SOM: 'Somali' };
const NATWORDS = ['EGYPTIAN', 'INDIAN', 'PAKISTANI', 'BANGLADESHI', 'FILIPINO', 'SUDANESE', 'YEMENI', 'SYRIAN', 'JORDANIAN', 'NEPALESE', 'NEPALI', 'SRI LANKAN', 'INDONESIAN', 'ETHIOPIAN', 'KENYAN', 'TURKISH', 'PALESTINIAN', 'LEBANESE', 'IRAQI', 'MOROCCAN', 'TUNISIAN', 'ALGERIAN', 'CHINESE', 'NIGERIAN', 'UGANDAN', 'ERITREAN', 'SOMALI', 'EGYPT', 'INDIA', 'PAKISTAN', 'BANGLADESH', 'PHILIPPINES', 'SUDAN', 'YEMEN', 'SYRIA', 'JORDAN', 'NEPAL', 'SRI LANKA', 'INDONESIA', 'ETHIOPIA', 'KENYA', 'TURKEY', 'PALESTINE', 'LEBANON', 'IRAQ', 'MOROCCO', 'TUNISIA', 'ALGERIA', 'CHINA', 'NIGERIA', 'UGANDA', 'ERITREA', 'SOMALIA'];
const SKIP = /KINGDOM|SAUDI|ARABIA|RESIDENT|IDENTITY|CARD|MINISTRY|INTERIOR|NATIONALITY|OCCUPATION|EMPLOYER|DATE|BIRTH|EXPIRY|ISSUE|PLACE|RELIGION|MUSLIM|PASSPORT|SURNAME|GIVEN|SEX|AUTHORITY|NUMBER|SPONSOR|PERMIT|DRIVING|LICENSE|LICENCE|VEHICLE|REGISTRATION|TRAFFIC|PRIVATE|PUBLIC|HEAVY/;
function validEnName(u) { const w = u.split(' ').filter(Boolean); if (w.length < 2 || w.length > 6 || w.some(x => x.length < 2) || w.join('').length / w.length < 3.5 || /(.)\1\1/.test(u)) return false; return true; }
function parseMRZ(t) { const L2 = t.split(/\n/).map(s => s.replace(/\s/g, '').toUpperCase().replace(/«/g, '<')).filter(s => s.length >= 30 && /^[A-Z0-9<]+$/.test(s));
  for (let i = 0; i < L2.length - 1; i++) { const a = L2[i], b = L2[i + 1]; if (/^[PV]/.test(a) && a.length >= 40) { const nm = a.slice(5).split('<<'); const sur = nm[0].replace(/</g, ' ').trim(), giv = (nm[1] || '').replace(/</g, ' ').trim(); const cc = b.slice(10, 13).replace(/</g, '') || a.slice(2, 5);
    return { id: b.slice(0, 9).replace(/</g, ''), name: (giv + ' ' + sur).replace(/\s+/g, ' ').trim(), nat: COUNTRIES[cc] || cc }; } } return null; }
function enNameOf(t) {
  for (const ln of t.split(/\n/)) { const lab = ln.match(/name\s*[:\-]?\s*([A-Za-z][A-Za-z ]{4,})$/i); if (lab && !SKIP.test(lab[1].toUpperCase())) return lab[1].trim().toUpperCase(); }
  let best = ''; for (const ln of t.split(/\n/)) { if (ln.includes('<')) continue; const u = ln.replace(/[^A-Za-z ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (/^[A-Z ]{8,}$/.test(u) && u.split(' ').length >= 2 && !SKIP.test(u) && u.length > best.length) best = u; }
  return validEnName(best) ? best : '';
}
const tenDigit = t => { const runs = t.replace(/(\d)\s+(?=\d)/g, '$1').match(/\d+/g) || []; const r = runs.find(x => (x.length === 10 || x.length === 11) && /^[12]/.test(x)); return r ? r.slice(0, 10) : ''; };
// ---------- dates: Hijri → Gregorian (Umm al-Qura) ----------
function jdToG(jd) { let l = jd + 68569, n = Math.floor(4 * l / 146097); l -= Math.floor((146097 * n + 3) / 4); const i = Math.floor(4000 * (l + 1) / 1461001); l = l - Math.floor(1461 * i / 4) + 31;
  const j = Math.floor(80 * l / 2447), d = l - Math.floor(2447 * j / 80); l = Math.floor(j / 11); return new Date(Date.UTC(100 * (n - 49) + i + l, j + 2 - 12 * l - 1, d)); }
function hijriToG(y, m, d) {
  const jd = Math.floor((11 * y + 3) / 30) + 354 * y + 30 * m - Math.floor((m - 1) / 2) + d + 1948440 - 385; const g = jdToG(jd);
  try { const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
    for (let k = 0; k <= 6; k++) for (const s of k ? [k, -k] : [0]) { const c = new Date(g); c.setUTCDate(c.getUTCDate() + s); const p = Object.fromEntries(f.formatToParts(c).map(x => [x.type, x.value]));
      if (Number(p.year) === y && Number(p.month) === m && Number(p.day) === d) return c.toYMD(); } } catch (e) { /* */ }
  return g.toYMD();
}
function datesOf(t) { const out = []; const s = t.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  for (const m of s.matchAll(/(\d{4})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})/g)) out.push([+m[1], +m[2], +m[3]]);
  for (const m of s.matchAll(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})/g)) out.push([+m[3], +m[2], +m[1]]);
  return out.filter(([y, mo, d]) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31).map(([y, mo, d]) => ({ y, mo, d, hijri: y >= 1380 && y <= 1499, greg: y >= 1900 && y <= 2100 })); }
function expiryOf(t) { const ds = datesOf(t), g = ds.filter(x => x.greg).map(x => `${x.y}-${String(x.mo).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`).sort(), h = ds.filter(x => x.hijri).sort((a, b) => (a.y - b.y) || (a.mo - b.mo) || (a.d - b.d));
  const hl = h.at(-1), gl = g.at(-1), hg = hl ? hijriToG(hl.y, hl.mo, hl.d) : null;
  return { expiry: [gl, hg].filter(Boolean).sort().at(-1) || null, expiry_hijri: hl ? `${hl.y}-${String(hl.mo).padStart(2, '0')}-${String(hl.d).padStart(2, '0')}` : null, birth: g[0] && g[0] < `${new Date().getFullYear() - 15}` ? g[0] : null }; }
// ---------- image handling ----------
async function toCanvas(blob, name) {
  const type = blob.type || (/\.pdf$/i.test(name || '') ? 'application/pdf' : '');
  if (/pdf/.test(type)) { await ocrLoad('pdf.min.js'); const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = OCR_BASE + 'pdf.worker.min.js';
    const pdf = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise, pg = await pdf.getPage(1), vp = pg.getViewport({ scale: 2.2 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return c; }
  const img = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); return c;
}
function rotCanvas(src, deg, maxSide) { const sw = src.width, sh = src.height, m = maxSide ? Math.min(1, maxSide / Math.max(sw, sh)) : 1; const w = sw * m, h = sh * m, sw2 = (deg % 180) ? h : w, sh2 = (deg % 180) ? w : h;
  const c = document.createElement('canvas'); c.width = sw2; c.height = sh2; const g = c.getContext('2d'); g.translate(sw2 / 2, sh2 / 2); g.rotate(deg * Math.PI / 180); g.drawImage(src, -w / 2, -h / 2, w, h); return c; }
function prep(src, f, maxSide) { const m = Math.min(2.5, maxSide / Math.max(src.width, src.height)); const c = document.createElement('canvas'); c.width = Math.round(src.width * m); c.height = Math.round(src.height * m);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.filter = f; g.drawImage(src, 0, 0, c.width, c.height); return c; }
let faceReady = null;
function initFace() { if (!faceReady) faceReady = (async () => { await ocrLoad('face-api.js'); try { await faceapi.tf.setBackend('webgl'); } catch (e) { /* */ } if (faceapi.tf.getBackend() !== 'webgl') await faceapi.tf.setBackend('cpu'); await faceapi.tf.ready();
    await ocrLoad('data.face.js'); const wm = faceapi.tf.io.decodeWeights(b64u8(RD.face.bin).buffer, RD.face.manifest[0].weights); await faceapi.nets.tinyFaceDetector.loadFromWeightMap(wm); return true; })().catch(e => { console.warn('face', e); return false; });
  return faceReady; }
async function detectFace(c) { if (!(await initFace())) return null; let best = null;
  for (const size of [416, 608]) { const r = await faceapi.detectAllFaces(c, new faceapi.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: .35 }));
    for (const d of r) { const b = d.box, a = b.width * b.height * d.score; if (!best || a > best.a) best = { a, score: d.score, box: { x: b.x, y: b.y, w: b.width, h: b.height } }; } if (best && best.score > .7) break; }
  return best; }
async function bestRotation(src) {   // the reading with the most real words wins (upright vs upside down first, then sideways)
  const w = await getW(), sc = {};
  const score = async deg => { const r = await w.recognize(rotCanvas(src, deg, 1100)); const words = (r.data.words || []).filter(x => x.confidence > 75 && /^[A-Za-z0-9\/.:-]{3,}$/.test(x.text.trim()) && /[AEIOUaeiou0-9]/.test(x.text));
    return sc[deg] = r.data.confidence + words.length * 4; };
  await score(0); await score(180);
  if (Math.max(sc[0], sc[180]) < 90) { await score(90); await score(270); }
  return Number(Object.entries(sc).sort((a, b) => b[1] - a[1])[0][0]);
}
async function readTexts(src) { const w = await getW(), out = [];
  for (const [f, psm, side] of [['grayscale(1) contrast(1.3)', '3', 2200], ['grayscale(1) contrast(1.3)', '11', 2200], ['none', '6', 2600]]) {
    try { await w.setParameters({ tessedit_pageseg_mode: psm }); const c = prep(src, f, side); const r = await w.recognize(await new Promise(res => c.toBlob(res, 'image/png'))); out.push(r.data.text || ''); } catch (e) { console.warn(e); } }
  return out; }
async function arText(src) { try { const wa = await getWA(); await wa.setParameters({ tessedit_pageseg_mode: '6' }); const c = prep(src, 'grayscale(1) contrast(1.3)', 2200); return (await wa.recognize(await new Promise(res => c.toBlob(res, 'image/png')))).data.text || ''; } catch (e) { return ''; } }
const MAKES = ['TOYOTA', 'NISSAN', 'HYUNDAI', 'ISUZU', 'MITSUBISHI', 'FORD', 'CHEVROLET', 'MERCEDES', 'HINO', 'VOLVO', 'KIA', 'GMC', 'DODGE', 'HONDA', 'MAN', 'SCANIA', 'DAF', 'MAZDA', 'LEXUS', 'JEEP', 'RAM', 'IVECO', 'FUSO', 'CHANGAN', 'GEELY', 'MG', 'JAC', 'FOTON', 'SINOTRUK', 'SHACMAN'];
const COLORS = { WHITE: 'White', BLACK: 'Black', SILVER: 'Silver', GREY: 'Grey', GRAY: 'Grey', RED: 'Red', BLUE: 'Blue', GREEN: 'Green', YELLOW: 'Yellow', BROWN: 'Brown', GOLD: 'Gold', BEIGE: 'Beige', 'أبيض': 'White', 'ابيض': 'White', 'أسود': 'Black', 'اسود': 'Black', 'فضي': 'Silver', 'رمادي': 'Grey', 'أحمر': 'Red', 'احمر': 'Red', 'أزرق': 'Blue', 'ازرق': 'Blue' };
// ---------- the public reader: same JSON shape as RAFCO AI (ai-read) ----------
async function ocrRead(kind, blob, name, onStep) {
  const step = t => onStep && onStep(t);
  step(L('بحضّر الصورة…', 'Preparing the image…')); let src = await toCanvas(blob, name);
  step(L('بظبط اتجاه الصورة…', 'Fixing the orientation…')); const deg = await bestRotation(src).catch(() => 0); if (deg) src = rotCanvas(src, deg);
  step(L('بقرا النص (أوفلاين)…', 'Reading the text (offline)…')); const texts = await readTexts(src), all = texts.join('\n'), up = all.toUpperCase();
  const ex = expiryOf(all);
  if (kind === 'istimara') {
    const plate = (up.match(/\b([A-Z]{1,3})\s?[-\s]?\s?(\d{1,4})\b/) || []), vin = up.replace(/\s/g, '').match(/[A-HJ-NPR-Z0-9]{17}/), ser = all.replace(/(\d)\s+(?=\d)/g, '$1').match(/\b\d{9}\b/);
    const year = (all.match(/\b(19[89]\d|20[0-4]\d)\b(?![\/\-.]\d)/) || [])[1], make = MAKES.find(mk => new RegExp('\\b' + mk + '\\b').test(up)), color = Object.keys(COLORS).find(c => all.includes(c) || up.includes(c));
    const x = { found: !!(plate[0] || ser || vin), plate: plate[0] ? `${plate[1]} ${plate[2]}` : null, plate_ar: null, serial_no: ser ? ser[0] : null, make: make ? make[0] + make.slice(1).toLowerCase() : null, model: null, year: year ? Number(year) : null,
      color: color ? COLORS[color] : null, body_type: null, owner: null, chassis_no: vin ? vin[0] : null, expiry_hijri: ex.expiry_hijri, expiry: ex.expiry, notes: 'offline' };
    x._ok = !!(x.plate || x.serial_no) && !!x.expiry; return x; }
  const mrz = parseMRZ(all), id = tenDigit(all), name_en = (mrz?.name || enNameOf(texts[0] || '') || enNameOf(all) || '').toUpperCase() || null;
  step(L('بقرا الاسم العربي…', 'Reading the Arabic name…')); let name_ar = parseArName(await arText(src)) || null;
  if (name_ar && name_en && typeof simAr === 'function' && simAr(name_ar, enToAr(name_en)) < 0.55) name_ar = null; if (!name_ar && name_en) name_ar = enToAr(name_en);
  let face = null; if (kind !== 'istimara' && !deg) { try { step(L('بدوّر على الصورة الشخصية…', 'Finding the face photo…')); const f = await detectFace(rotCanvas(src, 0, 1600)), k = Math.min(1, 1600 / Math.max(src.width, src.height));
    if (f) face = { x: f.box.x / k / src.width, y: f.box.y / k / src.height, w: f.box.w / k / src.width, h: f.box.h / k / src.height }; } catch (e) { /* */ } }
  if (kind === 'licence') { const lt = /ثقيل|HEAVY/.test(all + up) ? 'heavy' : /عمومي|عام|PUBLIC/.test(all + up) ? 'public' : /دراج|MOTOR/.test(all + up) ? 'motorcycle' : /خاص|PRIVATE/.test(all + up) ? 'private' : null;
    const x = { found: !!(id || name_en), name_ar, name_en, licence_no: id || null, id_no: id || null, licence_type: lt, licence_type_text: lt, expiry_hijri: ex.expiry_hijri, expiry: ex.expiry, face, notes: 'offline' };
    x._ok = !!x.licence_no && !!x.expiry; return x; }
  const ADJ = { EGYPT: 'Egyptian', INDIA: 'Indian', PAKISTAN: 'Pakistani', BANGLADESH: 'Bangladeshi', PHILIPPINES: 'Filipino', SUDAN: 'Sudanese', YEMEN: 'Yemeni', SYRIA: 'Syrian', JORDAN: 'Jordanian', NEPAL: 'Nepalese', NEPALI: 'Nepalese', 'SRI LANKA': 'Sri Lankan', INDONESIA: 'Indonesian', ETHIOPIA: 'Ethiopian', KENYA: 'Kenyan', TURKEY: 'Turkish', PALESTINE: 'Palestinian', LEBANON: 'Lebanese', IRAQ: 'Iraqi', MOROCCO: 'Moroccan', TUNISIA: 'Tunisian', ALGERIA: 'Algerian', CHINA: 'Chinese', NIGERIA: 'Nigerian', UGANDA: 'Ugandan', ERITREA: 'Eritrean', SOMALIA: 'Somali' };
  const nw = NATWORDS.find(w => up.includes(w)), nat = mrz?.nat || (nw ? (ADJ[nw] || nw).toUpperCase() : null);
  const x = { found: !!(id || name_en || mrz), name_ar, name_en, id_no: mrz?.id || id || null, nationality: nat ? nat[0] + nat.slice(1).toLowerCase() : null, employer: null, occupation: null, birth_date: ex.birth, expiry_hijri: ex.expiry_hijri, expiry: ex.expiry, face, notes: 'offline' };
  x._ok = !!x.id_no && !!(x.name_en || x.name_ar) && !!x.expiry; return x;
}
function simAr(a, b) { a = nrmAr(a).replace(/\s/g, ''); b = nrmAr(b).replace(/\s/g, ''); if (!a || !b) return 0; const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length); }

// ---------- inside the ERP: read offline first, RAFCO AI only when the offline read is incomplete (or asked for) ----------
const OCR_KINDS = ['iqama', 'licence', 'istimara'];
{ const base = aiRead; aiRead = async function (kind, items, hint) {
    const it = items?.[0]; const blob = it?.blob || it, name = it?.name || blob?.name || '';
    if (!OCR_KINDS.includes(kind) || S._forceAI || !blob || !/pdf|image\//.test(mimeOf(name, blob.type))) { S._forceAI = false; S._lastOffline = false; return base(kind, items, hint); }
    const stEl = [...document.querySelectorAll('.ai-st')].pop(), step = t => { if (stEl) stEl.textContent = '🔎 ' + t; };
    try { const x = await ocrRead(kind, blob, name, step); if (x._ok) { delete x._ok; S._lastOffline = true; return x; }
      step(L('القراءة الأوفلاين ما كملتش — RAFCO AI بيقرا…', 'The offline read is incomplete — RAFCO AI is reading…')); S._lastOffline = false;
      try { return await base(kind, items, hint); } catch (e) { delete x._ok; if (x.found) { S._lastOffline = true; return x; } throw e; }
    } catch (e) { console.warn('ocr', e); S._lastOffline = false; return base(kind, items, hint); } }; }
// after an offline read: offer "read with RAFCO AI"
new MutationObserver(() => { $$('.ai-st').forEach(st => { if (!S._lastOffline || st.querySelector('[data-aiforce]') || !/اتقرت|Read from/.test(st.textContent)) return;
  st.insertAdjacentHTML('beforeend', ` <span class="muted">(${L('أوفلاين', 'offline')})</span> <span class="link" data-aiforce>✨ ${L('اقرأ بـ RAFCO AI', 'Read with RAFCO AI')}</span>`); }); }).observe(document.body, { childList: true, subtree: true, characterData: true });
document.addEventListener('click', e => { const a = e.target.closest('[data-aiforce]'); if (!a) return; const st = a.closest('.ai-st'), inp = st?.previousElementSibling; if (!inp || inp.tagName !== 'INPUT') return;
  S._forceAI = true; S._lastOffline = false; inp.dispatchEvent(new Event('change')); });
window.ocrRead = ocrRead; window.hijriToG = hijriToG;
})();
