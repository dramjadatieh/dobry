const { lines: LINES, lessons: LESSONS, words: WORDS, letters: LETTERS } = DATA, C = Core;
const $ = s => document.querySelector(s), today = () => C.key(new Date());
const lesson = id => LESSONS.find(l => l.id === id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bold = s => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>');
const plain = s => s.normalize('NFC').replace(/\u0301/g, '');
const cyr = s => /[а-яё]/i.test(s);

// ---- saved progress (this device only) ----
const STORE = 'dobry.v1';
let P = C.fresh(), saveOk = true;
try { const old = JSON.parse(localStorage.getItem(STORE)); if (C.valid(old)) P = Object.assign(C.fresh(), old); else if (old) localStorage.setItem(STORE + '.old', JSON.stringify(old)); } catch (e) {}
let lastSession = JSON.stringify(P.session);
const save = () => { const j = JSON.stringify(P.session); if (j !== lastSession) { lastSession = j; P.sessionAt = Date.now(); } if (window.Sync) Sync.push(); try { localStorage.setItem(STORE, JSON.stringify(P)); saveOk = true; } catch (e) { if (saveOk) toast('ما قدرت أحفظ تقدمك على هالجهاز'); saveOk = false; } };
const S = { screen: 'home', lang: 'ru', word: 0, group: 0, show: null, ans: null, ask: null, toast: '', card: null, w: null, car: null, link: '', email: '', logErr: '', sure: false };

const known = p => { for (const k of Object.keys(p.cards)) if (!LINES[k.split(':')[1]]) delete p.cards[k]; return p; }; // drop sentences that no longer exist
known(P); if (P.session && !(P.session.fresh || []).every(id => LINES[id]) || P.session && !(P.session.q || []).every(x => LINES[x.k.split(':')[1]])) P.session = null;

// ---- the other device (sync.js) ----
let far = null; // the server's latest copy
const okSession = s => !!s && s.date === today() && ['talk', 'lesson', 'speak', 'write', 'done'].includes(s.stage) && Array.isArray(s.q) && s.q.length > 0 && s.q.every(x => x && LINES[String(x.k).split(':')[1]])
  && Number.isInteger(s.i) && Array.isArray(s.fresh) && s.fresh.every(id => LINES[id]) && (s.stage !== 'write' || Array.isArray(s.w) && typeof s.w[s.wi] === 'string') && (s.type !== 'test' || !!s.score);
function takeSession() { // continue here a lesson started there, but never replace a lesson that is open on this screen
  if (S.screen === 'lesson' || !far || !far.session || (P.session && (far.sessionAt || 0) <= (P.sessionAt || 0))) return;
  let x = null; try { x = JSON.parse(far.session); } catch (e) {}
  if (okSession(x)) { P.session = x; P.sessionAt = far.sessionAt; lastSession = JSON.stringify(x); S.w = null; newCard(); }
}
const typing = () => /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
const redraw = () => { if (!['lesson', 'car'].includes(S.screen) && !typing()) draw(); };
window.App = {
  progress: () => P,
  owner(uid) { // another account on this device: keep the old progress aside, don't mix
    if (P.uid && P.uid !== uid) { try { localStorage.setItem(STORE + '.' + P.uid, JSON.stringify(P)); } catch (e) {} quiet(); S.screen = 'home'; far = null; P = Object.assign(C.fresh(), { bg: P.bg, tr: P.tr, remind: P.remind }); lastSession = 'null'; }
    P.uid = uid; save();
  },
  take(r) { if (!C.readable(r)) return false; far = r; known(C.merge(P, r)); takeSession(); save(); remind(); redraw(); return true; },
  link(state, email) { if (email != null) S.email = email; if (S.link === state) return; S.link = state; if (state !== 'out') S.logErr = ''; redraw(); },
};

// ---- sound out ----
// Android app: the phone's own engines through Capacitor plugins. Browser: the Web Speech API.
const NAT = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() ? Capacitor.Plugins : null;
const swallow = p => p && p.catch && p.catch(() => {});
const synth = window.speechSynthesis; let natAr = false;
if (NAT) { const look = () => NAT.TextToSpeech.isLanguageSupported({ lang: 'ar' }).then(x => { natAr = !!x.supported; }).catch(() => {}); look(); setTimeout(look, 3000); }
let voices = [], talk = 0;
const langOf = v => v.lang.replace('_', '-').toLowerCase();
const voice = l => voices.find(v => langOf(v) === l.toLowerCase()) || voices.find(v => langOf(v).startsWith(l.slice(0, 2)));
const loadVoices = () => { voices = synth ? synth.getVoices() : []; };
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }
function hush() { talk++; if (NAT) swallow(NAT.TextToSpeech.stop()); else if (synth) synth.cancel(); }
async function sayNative(text, rate, lang, me) {
  const limit = new Promise(f => setTimeout(f, 2500 + text.length * 130 / rate)); // a stopped sound never answers
  for (let i = 0; i < 2 && me === talk; i++) {
    let err = null;
    await Promise.race([limit, NAT.TextToSpeech.speak({ text, lang, rate, pitch: 1, volume: 1, queueStrategy: 0 }).catch(e => { err = e; })]);
    if (!err || me !== talk) return;
    if (i === 0) await new Promise(f => setTimeout(f, 700)); // the engine may still be starting
    else toast(/language/i.test(err.message || '') ? (lang === 'ru-RU' ? 'الصوت الروسي مش منزّل على التلفون.' : 'صوت هاللغة مش منزّل على التلفون.') : 'ما طلع الصوت. جرّب كمان مرة.');
  }
}
function say(text, rate = 1, lang) { // resolves when the sound ends (or should have ended)
  hush(); const me = talk;
  text = plain(text).replace(/\*/g, ''); lang = lang || (cyr(text) ? 'ru-RU' : 'en-US');
  if (NAT) return sayNative(text, rate, lang === 'ar-SA' ? 'ar' : lang, me);
  if (!synth) { toast('المتصفح ما بيدعم الصوت. افتحه بـ Chrome.'); return Promise.resolve(); }
  return new Promise(f => {
    const u = new SpeechSynthesisUtterance(text), v = voice(lang); let t;
    const end = () => { clearTimeout(t); f(); };
    u.lang = lang; u.rate = rate; if (v) u.voice = v;
    u.onend = end;
    u.onerror = e => { end(); if (me === talk && !['canceled', 'interrupted'].includes(e.error)) toast('ما طلع الصوت. تأكد من الإنترنت.'); };
    t = setTimeout(end, 2500 + text.length * 130 / rate);
    window.lastU = u; synth.speak(u);
  });
}

// ---- microphone: speech to text (same way that passed the check page) ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const ERR = { 'not-allowed': 'الميكروفون مش مسموح. اسمحله من إعدادات المتصفح.', 'service-not-allowed': 'فهم الكلام مش مسموح على هالجهاز.', network: 'فهم الكلام بده إنترنت.', 'audio-capture': 'ما لقيت ميكروفون.', 'no-speech': 'ما سمعت إشي. جرّب كمان مرة.' };
let ear = null;
// The plugin reports errors only without partial results, so here the text shows after he finishes.
async function listenNative(target) {
  const R = NAT.SpeechRecognition; stopEar(true); hush();
  let give; const out = new Promise(f => { give = f; }), me = { stop: () => { swallow(R.stop()); setTimeout(() => end({ error: ERR['no-speech'] }), 4000); }, drop: () => { swallow(R.stop()); end({ dropped: true }); } };
  let done = false, limit; const end = x => { if (done) return; done = true; clearTimeout(limit); if (ear === me) ear = null; give(x); };
  ear = me;
  (async () => {
    try {
      if (!(await R.available()).available) return end({ error: ERR['service-not-allowed'], hard: true });
      let p = await R.checkPermissions(); if (p.speechRecognition !== 'granted') p = await R.requestPermissions();
      if (p.speechRecognition !== 'granted') return end({ error: 'الميكروفون مش مسموح. اسمحله من إعدادات التلفون: التطبيقات، دوبري دِن، الأذونات.', hard: true });
      if (done) return; await sleep(250); if (done) return; // let the sound finish first
      limit = setTimeout(me.stop, 12000);
      const x = await R.start({ language: cyr(target) ? 'ru-RU' : 'en-US', maxResults: 3, partialResults: false, popup: false });
      const options = ((x && x.matches) || []).filter(Boolean); end(options.length ? { options } : { error: ERR['no-speech'] });
    } catch (e) {
      const m = String(e && e.message);
      end(/no match|no speech/i.test(m) ? { error: ERR['no-speech'] } : /network|server/i.test(m) ? { error: ERR.network, hard: true } : /permission/i.test(m) ? { error: ERR['not-allowed'], hard: true }
        : /busy|client|audio/i.test(m) ? { error: 'الميكروفون مشغول. جرّب كمان مرة.' } : { error: 'ما زبط فهم الكلام. جرّب كمان مرة.', soft: true });
    }
  })();
  return out;
}
function listen(target, onText) {
  if (NAT) return listenNative(target);
  if (!SR) return Promise.resolve({ error: 'هالمتصفح ما بيفهم الكلام. افتحه بـ Chrome.', hard: true });
  stopEar(true); hush();
  return new Promise(f => {
    const r = new SR(); let options = [], done = false, asked = false, quiet, grace;
    const end = x => { if (done) return; done = true; [quiet, grace, limit].forEach(clearTimeout); if (ear === me) ear = null; try { r.abort(); } catch (e) {} f(x); };
    const give = () => end(options.length ? { options } : { error: ERR['no-speech'] });
    const stop = () => { if (done || asked) return; asked = true; if (options.length) return give(); grace = setTimeout(give, 2500); try { r.stop(); } catch (e) {} };
    const limit = setTimeout(stop, 12000), me = { stop, drop: () => end({ dropped: true }) };
    r.lang = cyr(target) ? 'ru-RU' : 'en-US'; r.interimResults = true; r.maxAlternatives = 3;
    r.onresult = e => {
      const all = [...e.results]; options = (all.length === 1 ? [...all[0]].map(x => x.transcript) : [all.map(x => x[0].transcript).join(' ')]).map(x => x.trim()).filter(Boolean);
      if (all.every(x => x.isFinal) || asked) return give();
      onText(options[0] || ''); clearTimeout(quiet); if (options.length) quiet = setTimeout(stop, 1800);
    };
    r.onerror = e => options.length ? give() : end({ error: ERR[e.error] || 'صار خطأ بالميكروفون. جرّب كمان مرة.', hard: !['no-speech', 'aborted'].includes(e.error) });
    r.onend = give; ear = me;
    try { r.start(); } catch (e) { end({ error: 'الميكروفون مشغول. جرّب كمان مرة.' }); }
  });
}
function stopEar(drop) { if (ear) drop ? ear.drop() : ear.stop(); }

// ---- record himself, then hear: model, then his voice. Nothing is saved. ----
let rec = null, player = null;
async function myVoice(text) {
  if (rec) return rec.stop && rec.stop();
  const mine = rec = {}; hush(); stopEar(true); if (player) player.pause();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (rec !== mine) return stream.getTracks().forEach(t => t.stop());
    const m = new MediaRecorder(stream), parts = [], off = () => stream.getTracks().forEach(t => t.stop());
    const t = setTimeout(() => m.state === 'recording' && m.stop(), 7000);
    m.ondataavailable = e => parts.push(e.data);
    m.onstop = async () => {
      clearTimeout(t); off(); if (rec !== mine) return; rec = null; draw();
      const url = URL.createObjectURL(new Blob(parts, { type: m.mimeType })), me = talk + 1;
      await say(text); if (me !== talk) return URL.revokeObjectURL(url);
      player = new Audio(url); player.onended = () => URL.revokeObjectURL(url); player.play().catch(() => toast('ما قدرت أشغّل تسجيلك'));
    };
    mine.stop = () => m.state === 'recording' && m.stop(); mine.drop = () => { rec = null; mine.stop(); };
    m.start(); draw();
  } catch (e) { if (rec === mine) rec = null; toast(ERR['not-allowed']); }
}
function quiet() { hush(); stopEar(true); if (rec) rec.drop ? rec.drop() : rec = null; if (player) { player.pause(); player = null; } stopCar(); }

// ---- hands-free listening ----
let carRun = 0, wake = null;
const sleep = ms => new Promise(f => setTimeout(f, ms));
function stopCar() { if (NAT && NAT.Screen && S.car) swallow(NAT.Screen.keepOn({ on: false })); carRun++; S.car = null; if (wake) { wake.release().catch(() => {}); wake = null; } }
async function startCar() {
  const known = LESSONS.filter(l => P.cards['ru:' + l.id]).slice(-10); if (!known.length) return toast('خلّص أول درس، وبعدها بيصير عندك جمل تسمعها.');
  quiet(); S.screen = 'car'; const me = ++carRun, on = () => me === carRun;
  S.car = { l: LINES[known[0].id], what: 'ask' }; if (NAT && NAT.Screen) swallow(NAT.Screen.keepOn({ on: true }));
  else try { const w = await navigator.wakeLock.request('screen'); on() ? wake = w : w.release(); } catch (e) {}
  const ar = NAT ? natAr : voice('ar-SA'); let heard = 0;
  const step = async (l, what, text, rate) => { if (!on()) return; S.car = { l, what }; draw(); if (text) await say(text, rate, what === 'ask' && ar ? 'ar-SA' : undefined); };
  for (let i = 0; on(); i++) {
    const l = LINES[known[i % known.length].id], ru = Math.floor(i / known.length) % 2 === 0, t = ru ? l.ru : l.en;
    if (!ru && !ar) { await step(l, 'model', t); await step(l, 'turn'); if (on()) await sleep(2500 + t.length * 60); await step(l, 'model', t); }
    else { await step(l, 'ask', ar ? l.ar : l.en); await step(l, 'turn'); if (on()) await sleep(3000 + t.length * 80); await step(l, 'model', t, .8); if (on()) await sleep(2500 + t.length * 60); await step(l, 'model', t); }
    if (on()) await sleep(1500);
    if (on() && ++heard === 5) { P.days[today()] = P.days[today()] || 'listen'; save(); remind(); }
  }
}

// ---- daily reminder, Android app only: the next 7 days, skipping today once he has studied ----
async function remind(ask) {
  if (!NAT || !NAT.LocalNotifications) return true; const LN = NAT.LocalNotifications;
  try {
    const old = (await LN.getPending()).notifications; if (old.length) await LN.cancel({ notifications: old.map(n => ({ id: n.id })) });
    if (!P.remind) return true;
    let p = await LN.checkPermissions(); if (p.display !== 'granted' && ask) p = await LN.requestPermissions(); if (p.display !== 'granted') return false;
    await LN.createChannel({ id: 'daily', name: 'تذكير يومي', importance: 3 });
    const [h, m] = P.remind.split(':').map(Number), now = Date.now(), list = [];
    for (let i = 0; i < 7; i++) { const at = new Date(); at.setDate(at.getDate() + i); at.setHours(h, m, 0, 0); if (at > now && !(i === 0 && P.days[today()])) list.push({ id: i + 1, title: 'دوبري دِن', body: i < 6 ? 'درس اليوم بيستناك. يوم صعب؟ 5 دقايق بتكفي.' : 'صارلك أسبوع. ارجع بدرس خفيف.', channelId: 'daily', schedule: { at, allowWhileIdle: true } }); }
    await LN.schedule({ notifications: list }); return true;
  } catch (e) { return false; }
}

// ---- session ----
const card = () => { const s = P.session, c = s && s.q[s.i]; if (!c) return null; const [t, id] = c.k.split(':'); return { ...c, t, id, line: LINES[id], text: t === 'ru' || t === 'hear' ? LINES[id].ru : LINES[id].en, hear: t.startsWith('hear') }; };
function start(type) {
  if (type !== 'new' && !Object.keys(P.cards).length) return toast('ابدأ بأول درس عادي، وبعدها بتقدر تراجع.');
  quiet(); P.session = type === 'test' ? C.test(P, today()) : C.build(P, LESSONS, type, today());
  if (!P.session.q.length) { P.session = null; return toast('ما في إشي للمراجعة هلأ.'); }
  P.session.asked = type; S.lang = 'ru'; openSession();
}
function openSession() { quiet(); S.screen = 'lesson'; S.word = 0; newCard(); save(); }
function newCard() {
  const c = card(); S.card = { tries: 0, state: 'idle', result: null, msg: '', live: '', graded: !!c && P.session.last === P.session.i };
  if (c && c.hear) S.card.opts = C.shuffle([c.line.ar, ...C.shuffle(Object.values(LINES).filter(l => l.who === 'patient' && l.ar !== c.line.ar).map(l => l.ar)).slice(0, 2)]);
}
function answer(result) { // the first grade of a card is the one that counts
  const s = P.session, c = card(); if (S.card.graded) return; S.card.graded = true;
  if (c.g && c.t !== 'hearen') C.grade(P, c.k, result, today());
  if (c.g) { s.count++; if (result === 'good') s.right++; }
  if (s.type === 'test') { s.score[c.t][1]++; if (result === 'good') s.score[c.t][0]++; }
  else if (result === 'bad' && c.g) s.q.push({ k: c.k, g: 0 });
  s.last = s.i; save();
}
function next() {
  const s = P.session; quiet();
  if (!S.card.graded) answer('bad');
  s.i++; newCard();
  if (s.i >= s.q.length) { if (s.type === 'new' || s.type === 'review') { s.stage = 'write'; s.w = pickWords(); s.wi = 0; S.w = { typed: '', msg: '' }; } else finish(); }
  save(); const c = s.stage === 'speak' && card();
  if (c && c.hear) say(c.text); else if (s.stage === 'write') say(s.w[0]);
}
function pickWords() {
  const s = P.session, ids = [...s.fresh, ...C.shuffle(LESSONS.filter(l => P.cards['ru:' + l.id] && !s.fresh.includes(l.id)).map(l => l.id))];
  const all = [...new Set(ids.flatMap(id => ruWords(LINES[id].ru).map(w => plain(w).toLowerCase())).filter(w => w.length > 2))];
  return [...C.shuffle(all.slice(0, 3)), ...C.shuffle(all.slice(3))].slice(0, 3);
}
function finish() {
  const s = P.session; quiet(); s.stage = 'done';
  if (s.type === 'test') { const x = s.score; P.tests.push({ date: today(), say: [x.ru[0] + x.en[0], x.ru[1] + x.en[1]], hear: [x.hear[0] + x.hearen[0], x.hear[1] + x.hearen[1]] }); }
  if (P.days[today()] !== 'new') P.days[today()] = s.type; save(); remind();
}
async function mic() {
  if (S.card.state === 'on') return stopEar();
  const c = card(), me = S.card; me.state = 'on'; me.live = ''; me.msg = ''; draw();
  const r = await listen(c.text, t => { me.live = t; const el = $('#live'); if (el && S.card === me) el.textContent = t; });
  if (S.card !== me) return;
  if (r.dropped) { me.state = me.result || me.shown ? 'done' : 'idle'; return draw(); }
  if (r.error) { me.msg = r.error; me.soft = (me.soft || 0) + (r.soft ? 1 : 0); me.broken = !!r.hard || me.soft > 1 || me.broken; me.state = 'idle'; return draw(); }
  me.tries++; me.result = C.best(c.text, r.options); me.state = 'done';
  if (me.result.ok) answer(me.shown || me.tries > 2 ? 'bad' : me.tries === 2 ? 'ok' : 'good');
  else if (P.session.type === 'test') { if (c.t === 'ru') answer('bad'); }
  else if (me.tries >= 3) answer('bad');
  draw();
}

// ---- screens ----
const I = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', lesson: '<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>',
  sheet: '<path d="M7 3h10v18H7zM10 8h4M10 12h4M10 16h2"/>', settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  play: '<path d="M5 9v6h4l5 4V5L9 9zM17.5 8.5a5 5 0 0 1 0 7"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', car: '<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' };
const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
const NAV = { home: 'الرئيسية', lesson: 'الدرس', sheet: 'ورقة الغش', settings: 'الإعدادات' };
const BGS = { auto: ['تلقائي', 'linear-gradient(90deg,#E6E2D6 50%,#0F2D4A 50%)'], beige: ['بيج', '#E6E2D6'], ivory: ['عاجي', '#F8F5EA'], sand: ['رملي ذهبي', '#EBDDAF'], sky: ['سماوي هادي', '#D9E2EB'], navy: ['كحلي', '#0F2D4A'], night: ['ليلي غامق', '#06131F'] };
const TAG = '<span class="tag">لسه ما تراجعت</span>';
const KEYS = ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбюё'];
const ANSWERS = [['Да', 'آه'], ['Нет', 'لأ'], ['Не зна́ю', 'ما بعرف']];
const DAY = { new: 'جديد', review: 'مراجعة', hard: 'خفيف', listen: 'سمع', test: 'اختبار' };
const SHEET = [...new Set(Object.values(LINES).filter(l => l.who === 'doctor').map(l => l.group))].map(g => [g, Object.keys(LINES).filter(id => LINES[id].who === 'doctor' && LINES[id].group === g && id !== 'pain-14')]); // a diagnosis is not a comfort sentence
const ruWords = s => s.split(/\s+/).map(w => w.replace(/[^\p{L}\u0301]/gu, '')).filter(Boolean);
const num = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n <= 10 ? n + ' ' + few : n + ' ' + many;
const playBtns = (t, extra = '') => `<div class="row" ${extra}><button class="btn" data-say="${esc(t)}">${ic('play')}اسمع</button><button class="btn line" data-say="${esc(t)}" data-slow>ببطء</button></div>`;
const seg = () => `<div class="seg"><button data-lang="ru" aria-pressed="${S.lang === 'ru'}">روسي</button><button data-lang="en" aria-pressed="${S.lang === 'en'}">إنجليزي</button></div>`;
const tr = l => P.tr && S.lang === 'ru' ? bold(l.say) : '';
const FLOW = { talk: ['حوار', 2], lesson: ['الجملة', 4], speak: ['جاوب', 7], write: ['اكتب', 2] };
function steps() {
  const s = P.session, f = s.type === 'new' ? ['talk', 'lesson', 'speak', 'write'] : s.type === 'review' ? ['speak', 'write'] : []; if (!f.length) return `<p class="mut c">${s.type === 'test' ? 'اختبار' : 'يوم خفيف'}: ${Math.min(s.i + 1, s.q.length)} من ${s.q.length}</p>`;
  const at = f.indexOf(s.stage); return `<div class="steps">${f.map((k, i) => `<span class="${i < at ? 'past' : ''}" ${i === at ? 'aria-current="step"' : ''}>${FLOW[k][0]} · ${FLOW[k][1]} د</span>`).join('')}</div>`;
}
function newLetters(id) {
  const seen = new Set(LESSONS.slice(0, LESSONS.findIndex(l => l.id === id)).flatMap(l => [...plain(LINES[l.id].ru).toLowerCase()]));
  return [...new Set(plain(LINES[id].ru).toLowerCase())].filter(c => LETTERS[c] && !seen.has(c));
}

const over = () => ['new', 'review', 'test'].includes(P.days[today()]); // the full lesson of today is finished

const LINK = { waiting: 'عم بربط...', saving: 'عم بحفظ...', on: 'مربوط، وكل إشي محفوظ ✓', offline: 'ما في إنترنت. تقدمك محفوظ هون، وبينبعت لما ترجع الشبكة.', error: 'ما قدرت أوصل لتقدمك المشترك. تقدمك محفوظ على هالجهاز.' };
const linkCard = () => `<section class="card"><h2>التلفون واللابتوب</h2>${S.link === 'out' ? `<p class="mut">ادخل بنفس حساب جيبتي ونفَس، على كل جهاز مرة وحدة.</p><form id="login" style="display:grid;gap:10px">
  <input class="field" id="aE" type="email" autocomplete="email" inputmode="email" placeholder="الإيميل" aria-label="الإيميل" style="font-size:17px"><input class="field" id="aP" type="password" autocomplete="current-password" placeholder="كلمة السر" aria-label="كلمة السر" style="font-size:17px">
  <p role="alert" id="aErr" style="margin:0;font-weight:700;color:var(--bad)">${S.logErr}</p><button class="btn" id="aGo">دخول</button></form><button class="link" data-reset style="width:100%">نسيت كلمة السر؟</button>`
  : S.link ? `<p><b>${LINK[S.link]}</b></p><p class="mut"><bdi>${esc(S.email)}</bdi></p><button class="btn line" data-logout>${S.sure ? 'متأكد؟ اكبس كمان مرة' : 'تسجيل خروج'}</button>${NAT ? '' : '<p class="mut" style="margin:8px 0 0">الخروج هون بيطلّعك كمان من تطبيقاتك الثانية على هالمتصفح.</p>'}` : '<p class="mut" style="margin:0">عم بفتح...</p>'}</section>`;

const V = {
  home() {
    const t = today(), pl = C.plan(P, LESSONS, t), d = P.days[t], s = P.session, live = s && s.date === t && s.stage !== 'done', left = C.testIn(P, t), last = P.tests[P.tests.length - 1];
    const main = live ? ['كمّل درسك', 'وقفت بنص الدرس. بتكمّل من نفس المكان.', 'resume', 'كمّل'] : over() ? ['خلصت درس اليوم', 'إذا إلك خلق، راجع كمان شوي.', 'review', 'راجع كمان']
      : pl.why ? ['يوم مراجعة', { all: 'خلصت كل جمل موقف الوجع. هلأ بنثبّتهم.', week: 'أخذت جديد 4 أيام هالأسبوع. اليوم بنثبّت اللي تعلمته.', pile: 'تجمّع كثير للمراجعة. بنخلّصه أول، وبعدها بنزيد جديد.' }[pl.why], 'review', 'ابدأ المراجعة (10 دقايق)']
      : ['مريض جاي بوجع', `${pl.fresh.length === 1 ? 'جملة جديدة' : 'جملتين جداد'}، بالروسي والإنجليزي${pl.due.length ? '، ومراجعة ' + num(Math.min(8, pl.due.length), 'بطاقة وحدة', 'بطاقتين', 'بطاقات', 'بطاقة') : ''}.`, 'new', 'ابدأ الدرس (15 دقيقة)'];
    const done = LESSONS.filter(l => P.cards['ru:' + l.id]).length;
    return `<div class="cols"><div><section class="card"><p class="mut">درس اليوم</p><h2 style="font-size:25px">${main[0]}</h2><p>${main[1]}</p><button class="btn" data-start="${main[2]}">${main[3]}</button></section>
      <div class="row" style="margin-bottom:14px"><button class="btn line" data-car>${ic('car')}سمع بالسيارة</button><button class="btn line" data-start="hard">يوم صعب؟ 5 دقايق</button></div>${S.link === 'out' ? '<section class="card"><p>التلفون واللابتوب لسه مش مربوطين.</p><button class="btn line" data-go="settings">اربطهم</button></section>' : ''}</div>
      <div><section class="card"><h2>أسبوعك</h2><div class="week">${C.week(t).map((k, i) => `<span class="${P.days[k] ? 'done' : ''} ${k === t ? 'now' : ''}"><b>${['إث', 'ثل', 'أر', 'خم', 'جم', 'سب', 'أح'][i]}</b>${DAY[P.days[k]] || '·'}</span>`).join('')}</div>
      <p class="mut" style="margin:12px 0 4px">تعلمت ${done} من ${LESSONS.length} جملة</p><div class="prog" style="margin:0"><i style="width:${done / LESSONS.length * 100}%"></i></div></section>
      <section class="card"><h2>الاختبار</h2>${last ? `<div class="row c"><div><b style="font-size:27px">${last.say[0]} من ${last.say[1]}</b><br><span class="mut">حكيت صح</span></div><div><b style="font-size:27px">${last.hear[0]} من ${last.hear[1]}</b><br><span class="mut">فهمت صح</span></div></div>` : ''}
      ${left === 0 && done >= 5 ? '<button class="btn" data-start="test" style="margin-top:8px">ابدأ الاختبار</button>' : `<p class="mut" style="margin:0">${left === null ? 'أول اختبار بعد أسبوعين من أول درس.' : left ? 'الاختبار الجاي بعد ' + num(left, 'يوم', 'يومين', 'أيام', 'يوم') + '.' : 'الاختبار بيفتح لما يصير عندك 5 جمل.'}</p>`}</section></div></div>`;
  },
  talk() {
    const s = P.session, ids = s.fresh;
    return `${steps()}${seg()}<p class="mut">اسمع كيف بيمشي الموقف. مش لازم تفهم كل كلمة هلأ.</p><div style="max-width:640px;margin:auto">
      ${ids.map((id, n) => `${ids.length > 1 ? `<p class="mut c">موقف ${n + 1}</p>` : ''}${lesson(id).d.map(x => { const l = LINES[x]; return `<button class="bub ${l.who === 'doctor' ? 'me' : ''}" data-say="${esc(l[S.lang])}"><span class="mut">${l.who === 'doctor' ? 'إنت' : 'المريض'}</span><b class="ltr" lang="${S.lang}">${esc(l[S.lang])}</b>${tr(l) ? `<span>${tr(l)}</span><br>` : ''}<span class="mut">${l.ar}</span></button>`; }).join('')}`).join('')}
      <button class="btn line" data-play-all style="margin-bottom:10px">${ic('play')}اسمع الحوار كامل</button><button class="btn" data-stage="lesson">التالي: نتعلم جملتك</button></div>`;
  },
  speak() {
    const s = P.session, c = card(), k = S.card; if (!c) return V.done(); const test = s.type === 'test', ru = c.t === 'ru' || c.t === 'hear', count = `<p class="mut c">${s.i + 1} من ${s.q.length}${s.type !== 'test' && !c.g ? ' · مرة ثانية للتثبيت' : ''}</p>`, nextBtn = t => `<button class="btn" data-next>${t || 'التالي'}</button>`;
    if (c.hear) return `${steps()}${['hard', 'test'].includes(s.type) ? '' : count}<section class="card c" style="max-width:640px;margin:auto"><p class="mut">المريض رد عليك ${ru ? 'بالروسي' : 'بالإنجليزي'}. شو قصده؟</p>${playBtns(c.text)}
      <div class="opts">${k.opts.map((o, i) => `<button data-opt="${i}" ${k.picked != null ? 'disabled style="opacity:1"' : ''} class="${k.picked == null ? '' : o === c.line.ar ? 'right' : i === k.picked ? 'wrong' : ''}">${o}</button>`).join('')}</div>
      ${k.picked != null ? `<p aria-live="polite" style="margin-top:12px"><b class="ltr" style="font-size:22px">${c.text}</b>${ru && P.tr ? '<br>' + bold(c.line.say) : ''}</p>${nextBtn()}` : ''}</section>`;
    const r = k.result, open = k.shown || (r && (r.ok || !test || k.graded)), last = k.graded;
    return `${steps()}${['hard', 'test'].includes(s.type) ? '' : count}<div class="cols"><section class="card c"><p class="mut">احكيها ${ru ? 'بالروسي' : 'بالإنجليزي'}، من راسك</p><h2 style="font-size:26px">${c.line.ar}</h2>
      <div style="min-height:62px">${open ? `<b class="ltr" lang="${c.t}" style="font-size:24px">${c.text}</b>${ru && P.tr ? '<br>' + bold(c.line.say) : ''}` : '<span class="hid" aria-label="الجواب مخفي">•••••</span><br><span class="mut">الجواب بيطلع بعد ما تحاول</span>'}</div>
      ${k.broken || (test && (last || r)) ? '' : `<button class="mic ${k.state === 'on' ? 'on' : ''}" data-mic aria-label="${k.state === 'on' ? 'خلصت' : 'احكي'}">${ic('mic')}</button><p>${k.state === 'on' ? 'عم بسمعك... <span id="live" class="ltr"></span>' : r ? 'اكبس لتحكي كمان مرة' : 'خذ وقتك، وبعدها اكبس واحكي'}</p>`}
      ${k.msg ? `<p role="alert" class="note">${k.msg}</p>` : ''}${open ? playBtns(c.text) : `<button class="btn line" data-reveal>ما عرفت، ورجيني الجواب</button>`}
      ${k.broken && !last && !k.shown ? '<button class="link" data-retry>جرّب الميكروفون كمان مرة</button>' : ''}</section>
      ${r || k.shown ? `<section class="card c">${r ? `<h2 aria-live="polite">${r.ok ? 'ممتاز، كلها صح' : r.bad ? 'قريب! صلّح ' + num(r.bad, 'كلمة وحدة', 'كلمتين', 'كلمات', 'كلمة') : 'كل كلماتك صح، بس زدت كلام'}</h2><div class="words ltr">${r.words.map(x => `<button class="word ${x.ok ? '' : 'bad'}" data-say="${esc(x.w)}"><b>${esc(x.w)}</b><small dir="rtl">${esc(C.hint(x))}</small></button>`).join('')}</div>${r.ok ? '' : `<p class="mut">سمعتك: <bdi>${esc(r.text)}</bdi></p>`}` : `<h2>${k.selfDone ? 'تمام' : 'اسمعها واحكيها وراه'}</h2>`}
      ${k.broken && !k.selfDone && k.shown && !k.graded ? '<p>الميكروفون مش زابط، فقيّم حالك بصراحة:</p><div class="row"><button class="btn" data-self="good">حكيتها صح</button><button class="btn line" data-self="bad">غلطت</button></div>'
        : `<button class="btn line" data-me style="margin-bottom:10px">${rec ? 'وقّف وسمّعني' : 'اسمع حالك ورا الأصل'}</button>
      ${c.t === 'en' && r && !r.ok && !k.shown && (!last || !k.selfDone) && !k.graded ? '<button class="btn line" data-self="good" style="margin-bottom:10px">حكيت جملة ثانية بنفس المعنى</button>' : ''}
      ${r && !r.ok && !k.graded && !test ? '<p class="mut">جرّب كمان مرة من الميكروفون.</p>' : ''}${nextBtn(r && r.ok || last || test ? 'التالي' : 'كمّل، وبرجعلها بعدين')}`}</section>` : `<section class="note"><b>ليش الجواب مخفي؟</b><br>بالعيادة لازم الجملة تطلع من راسك. المحاولة نفسها بتثبّتها، حتى لو غلطت.</section>`}</div>`;
  },
  write() {
    const s = P.session, w = s.w[s.wi], touch = matchMedia('(pointer:coarse)').matches; if (!S.w) S.w = { typed: '', msg: '' };
    return `${steps()}<section class="card c"><h2>اسمع واكتب</h2><p class="mut">كلمة ${s.wi + 1} من ${s.w.length}</p>${playBtns(w, 'style="max-width:420px;margin:0 auto 12px"')}
      <input class="field" id="typed" lang="ru" value="${esc(S.w.typed)}" ${touch ? 'inputmode="none"' : ''} aria-label="الكلمة اللي سمعتها" autocomplete="off" autocapitalize="off" spellcheck="false"><p aria-live="polite" style="min-height:26px;margin-top:8px;font-weight:700">${S.w.msg}</p>
      ${S.w.ok ? `<button class="btn" data-wnext style="max-width:420px;margin:auto">${s.wi + 1 < s.w.length ? 'التالي' : 'خلصت الدرس'}</button>` : `<button class="btn" data-check style="max-width:420px;margin:auto">افحص</button><button class="link" data-wshow>ورجيني الكلمة</button>`}</section>
      <div class="keys">${KEYS.map((r, i) => `<div>${[...r].map(k => `<button data-key="${k}">${k}</button>`).join('')}${i === 2 ? '<button data-key="del" aria-label="امسح">⌫</button>' : ''}</div>`).join('')}</div>`;
  },
  done() {
    const s = P.session, n = C.streak(P, today()), t = s.type === 'test' && P.tests[P.tests.length - 1];
    return `<section class="card c" style="max-width:560px;margin:auto"><h2 style="font-size:26px">يعطيك العافية!</h2>${t ? `<p>حكيت صح: <b>${t.say[0]} من ${t.say[1]}</b></p><p>فهمت صح: <b>${t.hear[0]} من ${t.hear[1]}</b></p>` : s.count ? `<p>من أول محاولة: <b>${s.right} من ${s.count}</b>. اللي غلطت فيه بيرجعلك بكرا.</p>` : ''}
      <p>${num(n, 'أول يوم', 'يومين ورا بعض', 'أيام ورا بعض', 'يوم ورا بعض')}</p><button class="btn" data-go="home">الرئيسية</button></section>`;
  },
  car() {
    const x = S.car; return `<section class="card c" style="max-width:640px;margin:auto"><h2>سمع بدون إيدين</h2><p class="mut">اسمع المعنى، احكي الجملة بصوتك، وبعدها بتسمع الجواب. شغّلها قبل ما تتحرك، وخلّي الشاشة مفتوحة.</p>
      <div style="min-height:170px;display:grid;place-content:center">${x ? `<p style="font-size:24px;font-weight:700">${x.l.ar}</p><p>${{ ask: 'اسمع السؤال', turn: 'دورك، احكي', model: 'الجواب' }[x.what]}</p>` : '<p>لحظة...</p>'}</div><button class="btn" data-go="home">وقّف</button></section>`;
  },
  sheet: () => `<div class="chips">${SHEET.map((g, i) => `<button data-group="${i}" aria-pressed="${S.group === i}">${g[0]}</button>`).join('')}</div>
      <section class="card sheet">${SHEET[S.group][1].map(id => { const x = LINES[id]; return `<div class="say"><span><b class="ltr" lang="ru">${x.ru}</b>${bold(x.say)}<br><span class="mut">${x.ar}<br><bdi>${esc(x.en)}</bdi></span></span><button data-show="${id}" aria-label="اعرضها كبيرة" style="padding:10px;min-width:46px;min-height:46px">${ic('eye')}</button><button data-ask="${id}" aria-label="شغّل الصوت" style="padding:12px;background:var(--act);color:var(--on);border-radius:12px">${ic('play')}</button></div>`; }).join('')}</section>
      <p class="note">الحساسية والأدوية والموافقة على العلاج: مع المترجم.</p>`,
  settings: () => `<div class="cols"><div><section class="card"><h2>الخلفية</h2><div class="bgs">${Object.entries(BGS).map(([k, b]) => `<button data-bgset="${k}" aria-pressed="${P.bg === k}"><i style="background:${b[1]}"></i>${b[0]}</button>`).join('')}</div><p class="mut" style="margin:10px 0 0">ورقة الغش بتضل دايماً على العاجي.</p></section></div>
      <div><section class="card"><h2>التعلم</h2><button class="set" role="switch" aria-checked="${P.tr}" data-tr>اللفظ بالعربي<span class="sw"></span></button>${NAT ? `<button class="set" role="switch" aria-checked="${!!P.remind}" data-remind>تذكير يومي<span class="sw"></span></button>${P.remind ? `<label class="set">الساعة<input type="time" id="rtime" value="${P.remind}" style="background:var(--card);border:1.5px solid var(--mut);border-radius:10px;min-height:44px;padding:4px 10px"></label>` : ''}` : ''}<p class="mut" style="margin:0">أول 8 دروس: جملة جديدة باليوم. بعدها: جملتين.</p></section>
      ${linkCard()}</div></div>`,
};
V.lessonStage = () => {
  const s = P.session, id = s.fresh[s.at], x = LINES[id], l = lesson(id), ru = S.lang === 'ru', w = ruWords(x.ru), sy = x.say.split(/\s+/), i = Math.min(S.word, w.length - 1), nl = newLetters(id);
  const lastOne = s.at + 1 >= s.fresh.length, after = ru ? 'نفسها بالإنجليزي' : lastOne ? 'جاوب من راسك' : 'الجملة الثانية';
  return `${steps()}${seg()}<div class="cols"><div><section class="card c">${ru ? TAG : ''}${ru ? `<div class="words ltr">${w.map((t, n) => `<button class="word" data-word="${n}" data-say="${esc(t)}" aria-pressed="${n === i}"><b lang="ru">${t}</b>${P.tr ? `<small dir="rtl">${bold(sy[n].replace(/[؟?!.،,]/g, ''))}</small>` : ''}</button>`).join('')}</div>` : `<p class="big ltr" lang="en" style="font-size:28px">${esc(x.en)}</p>`}
      <p style="font-size:20px">${x.ar}</p>${playBtns(x[S.lang])}</section>
      <div class="note" style="margin-bottom:14px">${ru ? `<b class="ltr">${w[i]}</b> = ${WORDS[plain(w[i]).toLowerCase()]}<br>` : ''}${esc(l[S.lang])}</div>
      ${ru && nl.length ? `<div class="note" style="margin-bottom:14px"><b>حروف جديدة عليك</b><div class="let">${nl.map(c => `<span><b lang="ru">${c}</b> = ${LETTERS[c]}</span>`).join('')}</div></div>` : ''}</div>
      <div>${l.r.length ? `<section class="card"><h2>شو ممكن يرد المريض؟</h2>${l.r.map(r => { const y = LINES[r]; return `<button class="say" data-say="${esc(y[S.lang])}">${ic('play')}<span><b class="ltr" lang="${S.lang}">${esc(y[S.lang])}</b><span class="mut">${tr(y) ? tr(y) + ' · ' : ''}${y.ar}</span></span></button>`; }).join('')}</section>` : ''}
      <button class="btn" data-fwd>التالي: ${after}</button><button class="link" data-stage="talk" style="width:100%">رجوع للحوار</button></div></div>`;
};
V.lesson = () => { const s = P.session; if (!s) return V.home(); return s.stage === 'lesson' ? V.lessonStage() : V[s.stage](); };

function draw(top) {
  const old = $('.view') ? $('.view').scrollTop : 0, dark = matchMedia('(prefers-color-scheme: dark)').matches, tab = S.screen === 'car' ? 'home' : S.screen, x = LINES[S.show], a = LINES[S.ask], n = C.streak(P, today());
  const kept = ['aE', 'aP'].map(id => [id, $('#' + id) ? $('#' + id).value : '']);
  document.body.dataset.bg = S.screen === 'sheet' ? 'ivory' : P.bg === 'auto' ? (dark ? 'navy' : 'beige') : P.bg;
  $('#app').innerHTML = `<div class="app"><header class="bar"><div><b>دوبري دِن</b><small lang="ru">Добрый день</small></div><span class="streak">${n ? num(n, 'يوم 1', 'يومين ورا بعض', 'أيام ورا بعض', 'يوم ورا بعض') : 'ابدأ اليوم'}</span></header>
    <main class="view">${V[S.screen]()}</main><nav class="nav">${Object.keys(NAV).map(k => `<button data-go="${k}" ${tab === k ? 'aria-current="page"' : ''}>${ic(k)}${NAV[k]}</button>`).join('')}</nav></div>
    ${x ? `<div class="over"><div role="dialog" aria-modal="true"><div class="big ltr" lang="ru">${x.ru}</div><p class="c mut">${x.ar}</p>${x.yesNo ? `<div class="row" style="margin-bottom:12px">${ANSWERS.map((b, i) => `<button class="btn ${S.ans === i ? '' : 'line'}" data-ans="${i}" style="min-height:84px;font-size:22px" lang="ru">${b[0]}</button>`).join('')}</div><p class="c" aria-live="polite" style="min-height:26px;font-weight:700">${S.ans === null ? 'المريض بيكبس جوابه' : 'المريض جاوب: ' + ANSWERS[S.ans][1]}</p>` : ''}<button class="btn line" data-close>سكّر</button></div></div>` : ''}
    ${a ? `<div class="over"><div role="dialog" aria-modal="true"><h2>هالجملة لسه ما تراجعت</h2><p>ما شافها حدا لغته روسي. بدك الجهاز يحكيها للمريض؟</p><p class="c ltr" style="font-size:22px;font-weight:700">${a.ru}</p><div class="row"><button class="btn" data-say="${a.ru}" data-close>آه، شغّلها</button><button class="btn line" data-close>لأ</button></div></div></div>` : ''}
    <div class="toast" role="status" ${S.toast ? '' : 'hidden'}>${S.toast}</div>`;
  $('.view').scrollTop = top ? 0 : old; kept.forEach(([id, v]) => { if ($('#' + id)) $('#' + id).value = v; });
}
let toastT;
function toast(t) { S.toast = t; draw(); clearTimeout(toastT); toastT = setTimeout(() => { S.toast = ''; const el = $('.toast'); if (el) el.hidden = true; }, 3500); }

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || b.disabled || b.id === 'aGo') return; const d = b.dataset, s = P.session; let top = false;
  if ('mic' in d) return mic();
  if ('me' in d) return myVoice(card().text);
  if ('car' in d) return startCar();
  if (ear && !('go' in d) && 'say' in d) stopEar(true);
  if ('say' in d) say(d.say, 'slow' in d ? .6 : 1);
  if ('playAll' in d) { const list = s.fresh.flatMap(id => lesson(id).d).map(id => LINES[id][S.lang]); for (const t of list) { const me = talk + 1; await say(t, .85); if (me !== talk) return; await sleep(500); if (me !== talk) return; } return; }
  if (d.start === 'resume') { openSession(); top = true; } else if (d.start) { start(d.start); top = true; }
  if (d.go) {
    quiet(); S.show = S.ask = null; top = true;
    if (S.screen === 'lesson') { S.screen = 'home'; takeSession(); } S.sure = false;
    if (d.go === 'lesson') { if (s && s.date === today() && s.stage !== 'done') openSession(); else { const pl = C.plan(P, LESSONS, today()); start(over() || pl.why ? 'review' : 'new'); } }
    else S.screen = d.go;
  }
  if (d.lang) { S.lang = d.lang; S.word = 0; }
  if (d.word) S.word = +d.word;
  if (d.stage) { quiet(); s.stage = d.stage; S.lang = 'ru'; S.word = 0; if (d.stage === 'lesson') s.at = 0; save(); top = true; }
  if ('fwd' in d) { quiet(); S.word = 0; top = true; if (S.lang === 'ru') S.lang = 'en'; else { S.lang = 'ru'; if (s.at + 1 < s.fresh.length) s.at++; else { s.stage = 'speak'; newCard(); } save(); } }
  if (d.opt) { const c = card(); S.card.picked = +d.opt; answer(S.card.opts[+d.opt] === c.line.ar ? 'good' : 'bad'); }
  if ('reveal' in d) { stopEar(true); S.card.shown = true; S.card.state = 'done'; if (!S.card.broken) answer('bad'); say(card().text); }
  if ('retry' in d) { S.card.broken = false; S.card.msg = ''; }
  if (d.self) { S.card.selfDone = true; answer(d.self === 'good' && S.card.tries > 1 ? 'ok' : d.self); }
  if ('next' in d) { next(); top = true; }
  if (d.key) { S.w.typed = d.key === 'del' ? S.w.typed.slice(0, -1) : S.w.typed + d.key; if (!S.w.ok) S.w.msg = ''; }
  if ('check' in d) checkWord();
  if ('wshow' in d) { S.w.msg = `<span class="ltr">${s.w[s.wi]}</span>`; }
  if ('wnext' in d) { s.wi++; S.w = { typed: '', msg: '' }; if (s.wi >= s.w.length) { s.wi--; finish(); } else { save(); say(s.w[s.wi]); } top = true; }
  if (d.bgset) { P.bg = d.bgset; save(); }
  if ('tr' in d) { P.tr = !P.tr; save(); }
  if ('remind' in d) { P.remind = P.remind ? '' : '20:00'; save(); const on = P.remind; if (!await remind(true) && on) { P.remind = ''; save(); return toast('الإشعارات مش مسموحة. اسمحها من إعدادات التلفون.'); } }
  if ('reset' in d) { const m = $('#aE').value.trim(); if (!m) { $('#aErr').textContent = 'اكتب إيميلك فوق أول'; return; } const bad = await Sync.reset(m); if (bad) $('#aErr').textContent = bad; else toast('بعتنالك إيميل لتغيير كلمة السر'); return; }
  if ('logout' in d) { if (S.sure) { S.sure = false; await Sync.logout(); } else S.sure = true; }
  if (d.group) { S.group = +d.group; top = true; }
  if (d.show) { S.show = d.show; S.ans = null; }
  if (d.ask) S.ask = d.ask;
  if (d.ans) S.ans = +d.ans;
  if ('close' in d) S.show = S.ask = null;
  draw(top);
});
function checkWord() {
  const s = P.session, t = S.w.typed.trim(), same = C.words(t).join(' ') === C.words(s.w[s.wi]).join(' ');
  S.w.ok = !!t && same; S.w.msg = !t ? 'اكتب الكلمة أول' : same ? '✓ صح' : 'مش هيك، اسمعها كمان مرة';
}
document.addEventListener('input', e => { if (e.target.id === 'typed') { S.w.typed = e.target.value; } });
document.addEventListener('submit', async e => {
  e.preventDefault(); if (e.target.id !== 'login') return; const b = $('#aGo'); b.disabled = true; $('#aErr').textContent = '';
  const bad = await Sync.login($('#aE').value.trim(), $('#aP').value); S.logErr = bad;
  if (bad) { if ($('#aErr')) { $('#aErr').textContent = bad; $('#aGo').disabled = false; } } else { if (document.activeElement) document.activeElement.blur(); draw(true); }
});
document.addEventListener('change', e => { if (e.target.id === 'rtime' && /^\d\d:\d\d$/.test(e.target.value)) { P.remind = e.target.value; save(); remind(); } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (S.show || S.ask)) { S.show = S.ask = null; draw(); }
  if (e.key === 'Enter' && e.target.id === 'typed') { e.preventDefault(); const b = $('[data-wnext],[data-check]'); b.click(); const f = $('#typed'); if (f) f.focus(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopEar(true); if (rec && rec.drop) { rec.drop(); draw(); } } });
if (P.session && P.session.date !== today()) { P.session = null; save(); }
newCard(); draw(true);
P.remind = /^\d\d:\d\d$/.test(P.remind || '') ? P.remind : ''; remind();
if (!NAT && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
