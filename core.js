// Pure logic: no screen, no sound. Tested by content/test.cjs
(function (root) {
  const MAP = { "you'll": 'you will', "i'm": 'i am', "we're": 'we are', "it's": 'it is', "don't": 'do not', "i'll": 'i will', "let's": 'let us', "what's": 'what is', 'x-ray': 'xray', 'x ray': 'xray', cant: 'can not', cannot: 'can not' };
  function words(s) {
    s = ' ' + s.normalize('NFC').toLowerCase().replace(/\u0301/g, '').replace(/ё/g, 'е').replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\s+/g, ' ') + ' ';
    for (const k in MAP) s = s.split(' ' + k + ' ').join(' ' + MAP[k] + ' ');
    return s.replace(/['-]/g, ' ').trim().split(/\s+/).filter(Boolean);
  }
  // compare word by word: for each shown word, is it right, and what was heard instead
  function compare(target, heard) {
    const shown = target.split(/\s+/).filter(w => /\p{L}/u.test(w)), t = [], own = [];
    shown.forEach((w, i) => words(w).forEach(x => { t.push(x); own.push(i); }));
    const h = words(heard), D = Array.from({ length: t.length + 1 }, (_, i) => Array.from({ length: h.length + 1 }, (_, j) => i ? (j ? 0 : i) : j));
    for (let i = 1; i <= t.length; i++) for (let j = 1; j <= h.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (t[i - 1] === h[j - 1] ? 0 : 1));
    const out = shown.map(w => ({ w, ok: true, heard: '' })); let extra = 0, i = t.length, j = h.length;
    while (i || j) {
      const o = i ? out[own[i - 1]] : null;
      if (i && j && t[i - 1] === h[j - 1] && D[i][j] === D[i - 1][j - 1]) { i--; j--; }
      else if (i && j && D[i][j] === D[i - 1][j - 1] + 1) { o.ok = false; o.heard = h[j - 1]; i--; j--; }
      else if (i && D[i][j] === D[i - 1][j] + 1) { o.ok = false; i--; }
      else { extra++; j--; }
    }
    return { words: out, bad: out.filter(x => !x.ok).length, extra, ok: extra === 0 && out.every(x => x.ok) };
  }
  function best(target, options) { return options.filter(Boolean).map(text => ({ text, ...compare(target, text) })).sort((a, b) => (a.bad + a.extra) - (b.bad + b.extra))[0] || null; }
  function hint(x) {
    if (x.ok) return '✓ صح';
    if (!x.heard) return 'ما سمعتها';
    const w = words(x.w)[0] || '', h = x.heard;
    if (w.replace(/б/g, 'п') === h.replace(/б/g, 'п')) return 'قوّي الباء: ب مش P';
    if (w.length > 4 && w.slice(0, -3) === h.slice(0, w.length - 3)) return 'انتبه لآخرها';
    return 'سمع: ' + h;
  }

  const pad = n => String(n).padStart(2, '0');
  const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const date = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const add = (k, n) => { const d = date(k); d.setDate(d.getDate() + n); return key(d); };
  const between = (a, b) => Math.round((date(b) - date(a)) / 864e5);
  const week = k => { const back = (date(k).getDay() + 6) % 7; return Array.from({ length: 7 }, (_, i) => add(k, i - back)); }; // Monday first

  const GAP = [1, 1, 3, 7, 14, 30, 60]; // days until the next review, by box
  const fresh = () => ({ v: 1, cards: {}, days: {}, tests: [], bg: 'beige', tr: true, session: null });
  function grade(p, k, result, today) { // good = first try, ok = second try, bad = needed the answer
    const old = p.cards[k], box = old ? old.box : 0;
    const n = result === 'good' ? Math.min(box + 1, GAP.length - 1) : result === 'ok' ? Math.min(box, 1) : 0;
    p.cards[k] = { box: n, due: add(today, GAP[n]), seen: (old ? old.seen : 0) + 1, at: Math.max(Date.now(), old && old.at ? old.at + 1 : 0) };
  }
  function streak(p, today) { let n = 0, k = p.days[today] ? today : add(today, -1); while (p.days[k]) { n++; k = add(k, -1); } return n; }
  const due = (p, today) => Object.keys(p.cards).filter(k => p.cards[k].due <= today).sort((a, b) => p.cards[a].box - p.cards[b].box || (p.cards[a].due < p.cards[b].due ? -1 : 1));
  const PILE = 24, MAX_REVIEW = 8, NEW_DAYS = 4; // a day without new sentences takes twice the reviews
  function plan(p, lessons, today) {
    const left = lessons.filter(l => !p.cards['ru:' + l.id]), d = due(p, today);
    const newDays = week(today).filter(k => k !== today && p.days[k] === 'new').length;
    const why = !left.length ? 'all' : newDays >= NEW_DAYS ? 'week' : d.length > PILE ? 'pile' : '';
    const started = Object.values(p.days).filter(x => x === 'new').length;
    return { why, due: d, fresh: why ? [] : left.slice(0, started < 8 ? 1 : 2).map(l => l.id) }; // first two weeks: one sentence a day
  }
  function build(p, lessons, type, today) {
    const pl = plan(p, lessons, today), q = [], ids = type === 'new' ? pl.fresh : [];
    const nu = lessons.filter(l => ids.includes(l.id));
    nu.forEach(l => q.push({ k: 'ru:' + l.id, g: 1 }));
    nu.flatMap(l => l.r).filter((r, i, a) => !p.cards['hear:' + r] && a.indexOf(r) === i).forEach(r => q.push({ k: 'hear:' + r, g: 1 }));
    nu.forEach(l => q.push({ k: 'en:' + l.id, g: 1 }));
    let rev = pl.due.slice(0, type === 'hard' ? 5 : type === 'new' ? MAX_REVIEW : MAX_REVIEW * 2).map(k => ({ k, g: 1 }));
    if (type !== 'new' && !rev.length) rev = Object.keys(p.cards).sort((a, b) => p.cards[a].box - p.cards[b].box).slice(0, 5).map(k => ({ k, g: 0 }));
    q.push(...rev); nu.forEach(l => q.push({ k: 'ru:' + l.id, g: 0 }));
    return { type, date: today, fresh: ids, q, i: 0, stage: type === 'new' ? 'talk' : 'speak', at: 0, right: 0, count: 0 };
  }
  function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor((rnd || Math.random)() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function test(p, today, rnd) {
    const of = t => shuffle(Object.keys(p.cards).filter(k => k.startsWith(t + ':')), rnd).slice(0, 5), hear = of('hear');
    const q = [...of('ru'), ...hear, ...of('en'), ...hear.map(k => k.replace('hear', 'hearen'))].map(k => ({ k, g: 1 }));
    return { type: 'test', date: today, fresh: [], q, i: 0, stage: 'speak', at: 0, right: 0, count: 0, score: { ru: [0, 0], en: [0, 0], hear: [0, 0], hearen: [0, 0] } };
  }
  function testIn(p, today) { // days until the next test, null before the first lesson
    const days = Object.keys(p.days).sort(), last = p.tests.length ? p.tests[p.tests.length - 1].date : days[0];
    return last ? Math.max(0, 14 - between(last, today)) : null;
  }
  const valid = p => !!p && p.v === 1 && [p.cards, p.days].every(x => x && typeof x === 'object' && !Array.isArray(x)) && Array.isArray(p.tests)
    && Object.entries(p.cards).every(([k, c]) => /^(ru|en|hear):[\w-]+$/.test(k) && c && Number.isInteger(c.box) && c.box >= 0 && c.box < GAP.length && /^\d{4}-\d\d-\d\d$/.test(c.due))
    && Object.keys(p.days).every(k => /^\d{4}-\d\d-\d\d$/.test(k))
    && p.tests.every(t => t && /^\d{4}-\d\d-\d\d$/.test(t.date) && [t.say, t.hear].every(a => Array.isArray(a) && a.length === 2 && a.every(Number.isInteger)));
  // ---- two devices: every card, day and test is compared on its own, so nothing learned on either is lost ----
  const RANK = { listen: 1, hard: 2, review: 3, test: 4, new: 5 };
  const newer = (a, b) => !b || (a.at || 0) > (b.at || 0) || ((a.at || 0) === (b.at || 0) && (a.seen || 0) > (b.seen || 0));
  const list = t => Object.entries(t || {}).map(([date, x]) => ({ date, ...x }));
  const readable = r => valid({ v: 1, cards: r.cards || {}, days: r.days || {}, tests: list(r.tests) });
  function merge(p, r) { // bring the other device's progress into p
    for (const k in r.cards) if (newer(r.cards[k], p.cards[k])) p.cards[k] = { ...r.cards[k] };
    for (const k in r.days) if ((RANK[r.days[k]] || 0) > (RANK[p.days[k]] || 0)) p.days[k] = r.days[k];
    for (const t of list(r.tests)) if (!p.tests.some(x => x.date === t.date)) p.tests.push(t);
    p.tests.sort((a, b) => a.date < b.date ? -1 : 1); return p;
  }
  function patch(p, r) { // only what p knows better than the server, or null
    const o = { cards: {}, days: {}, tests: {} };
    for (const k in p.cards) if (newer(p.cards[k], (r.cards || {})[k])) o.cards[k] = { ...p.cards[k] };
    for (const k in p.days) if ((RANK[p.days[k]] || 0) > (RANK[(r.days || {})[k]] || 0)) o.days[k] = p.days[k];
    for (const t of p.tests) if (!(r.tests || {})[t.date]) o.tests[t.date] = { say: t.say, hear: t.hear };
    for (const k in o) if (!Object.keys(o[k]).length) delete o[k];
    if (p.session && (p.sessionAt || 0) > (r.sessionAt || 0)) { o.session = JSON.stringify(p.session); o.sessionAt = p.sessionAt; }
    return Object.keys(o).length ? { v: 1, ...o } : null;
  }
  root.Core = { merge, patch, readable, words, compare, best, hint, key, add, between, week, fresh, grade, streak, due, plan, build, test, testIn, valid, shuffle, GAP };
})(typeof window === 'undefined' ? module.exports : window);
