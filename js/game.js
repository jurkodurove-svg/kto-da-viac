// Pravidlá hry. Žiadne DOM, žiadna sieť: stav beží iba na TV a mobily dostávajú pub().
export const DEFAULTS = { who: 'mix', where: 'mix', time: 15, mystery: true, water: true, auto: false, sound: true, voice: true, midnight: true, lang: 'sk' };
export const OPTIONS = { who: ['mix', 'F', 'M'], where: ['mix', 'home', 'world'], time: [10, 15, 20, 30], mystery: [true, false], water: [true, false], auto: [false, true], sound: [true, false], voice: [true, false], midnight: [true, false], lang: ['sk', 'en'] };
export const T = { look: 3600, gavel: 3000, lateVote: 700, allIn: 700, autoNext: 14000, offline: 35000, bossLost: 90000, water: 15000, midnightLead: 60000 };
export const WATER_EVERY = 12;
export const MAX_PLAYERS = 30;
export const SUPER_EVERY = 20; // superlike = 11, raz za 20 kôl
export const GUESS_EVERY = 8; // každé 8. kolo jeden hráč hodnotí naostro a ostatní hádajú jeho číslo
export const MYSTERY = ['low', 'far', 'near', 'twins', 'even', 'odd', 'gift'];

// Koľko trvá otáčanie tabuliek na TV. Mobil prezradí výsledok až potom.
export const flipStep = n => Math.min(230, 2300 / Math.max(1, n));
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
// Skupina osoby podľa povolania; rozhoduje slovo, ktoré je v popise skôr ('herečka a speváčka' je herečka).
const CATS = [['music', /spev|rap|\bdj\b/i], ['act', /here[cč]|komik|režis/i], ['model', /model|miss/i], ['sport', /tenis|futbal|hokej|lyžiar|biatlon|atlét|šprint|basketbal|cyklist|mma|zápas|pilot|gymnast|snoubord|korčul|strel|slalom|lezec|chod|plav|golf|volejbal|pretek|skokan|box|oštep/i], ['tv', /moder|reality|celebr|spisov/i], ['web', /influenc|youtub|tiktok|stream|blog/i], ['porn', /porno/i]];
export const catOf = sk => { let best = 'tv', at = 1e9; for (const [k, re] of CATS) { const m = re.exec(sk || ''); if (m && m.index < at) { at = m.index; best = k; } } return best; };
const shuffle = (a, rnd) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Poradie ľudí: 7 žien a 3 muži v každej desiatke, známejší skôr.
const deckOk = (p, set) => (set.who === 'mix' || p.g === set.who) && (set.where === 'mix' || (set.where === 'home') === (p.r !== 'world'));
export function buildDeck(people, seen, set, rnd = Math.random) {
  const ok = p => deckOk(p, set);
  let pool = people.filter(p => ok(p) && !seen.has(p.id));
  if (!pool.length) pool = people.filter(ok);
  const weigh = list => list.map(p => [rnd() + (p.top ? 0 : 0.5), p.id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const f = weigh(pool.filter(p => p.g === 'F')), m = weigh(pool.filter(p => p.g === 'M')), out = [];
  while (f.length || m.length) {
    if (!f.length || !m.length) { out.push(...f.splice(0), ...m.splice(0)); break; }
    for (const g of shuffle(['F', 'F', 'F', 'F', 'F', 'F', 'F', 'M', 'M', 'M'], rnd)) { const x = (g === 'F' ? f : m).shift(); if (x) out.push(x); }
  }
  return out;
}

// Kto pije. votes = { pid: 0..10 }
export function drinkers(rule, votes) {
  const ids = Object.keys(votes); if (!ids.length) return [];
  const v = ids.map(i => votes[i]), max = Math.max(...v), min = Math.min(...v), avg = mean(v);
  const by = f => ids.filter(i => f(votes[i]));
  const dist = x => Math.round(Math.abs(x - avg) * 1e6);
  switch (rule) {
    case 'low': return by(x => x === min);
    case 'far': { const d = Math.max(...v.map(dist)); return by(x => dist(x) === d); }
    case 'near': { const d = Math.min(...v.map(dist)); return by(x => dist(x) === d); }
    case 'twins': return by(x => v.filter(y => y === x).length > 1);
    case 'even': return by(x => x % 2 === 0);
    case 'odd': return by(x => x % 2 === 1);
    default: return by(x => x === max); // 'high' aj 'gift'
  }
}

export class Game {
  constructor({ people, code, saved = null, seen = [], now = Date.now, rnd = Math.random, midnightAt = null }) {
    this.people = people; this.byId = new Map(people.map(p => [p.id, p])); this.now = now; this.rnd = rnd; this.midnightAt = midnightAt;
    this.seen = new Set(seen); this.dirty = true;
    this.s = saved && saved.code ? saved : { code, ph: 'lobby', r: 0, players: {}, boss: null, set: { ...DEFAULTS }, deck: [], cur: null, hist: [], until: 0, sinceMystery: 0, sinceWater: 0, back: null, didMidnight: false };
    this.s.set = { ...DEFAULTS, ...this.s.set };
    this.s.deck = this.s.deck.filter(id => this.byId.has(id));
    // Nové osoby v databáze sa zamiešajú do rozohraného balíčka, viac dopredu, aby prišli na rad ešte dnes.
    if (this.s.deck.length) {
      const known = new Set([...this.s.deck, ...this.seen, this.s.cur?.id]), fresh = shuffle(people.filter(p => !known.has(p.id) && deckOk(p, this.s.set)).map(p => p.id), rnd);
      const span = Math.min(this.s.deck.length, fresh.length * 3);
      for (const id of fresh) this.s.deck.splice(Math.floor(rnd() * (span + 1)), 0, id);
    }
    // Hra uložená pred striedaním hodnotiacich: kto už hodnotil, sa zistí z hádacích kôl (ukladá sa v nich len jeho hlas).
    if (!this.s.guessed) this.s.guessed = [...new Set([...this.s.hist.filter(h => Object.keys(h.v).length === 1).map(h => Object.keys(h.v)[0]), this.s.lastGuess].filter(id => id && this.s.players[id]))];
    // Databáza sa mohla medzitým zmeniť: na človeka, ktorý v nej už nie je, sa nič nesmie odvolávať.
    if (this.s.cur && !this.byId.has(this.s.cur.id)) { this.s.cur = null; if (this.s.ph === 'result') this.go('lobby'); if (this.s.back) this.s.back = 'lobby'; }
    // Obnovenie TV uprostred kola: kolo sa zopakuje, nikto nepríde o hlas potichu.
    if (saved) { for (const p of Object.values(this.s.players)) p.seen = this.now(); if (['look', 'vote', 'gavel'].includes(this.s.ph)) { if (this.s.cur && this.byId.has(this.s.cur.id)) this.look(); else this.s.ph = 'lobby'; } }
  }
  mark() { this.dirty = true; }
  get list() { return Object.values(this.s.players).filter(p => !p.gone); }
  online(p) { return this.now() - p.seen < T.offline; }
  playing(p) { return !p.gone && !p.away && this.online(p); }
  get active() { return this.list.filter(p => this.playing(p)); }
  // O koľko kôl môže hráč znova dať superlike (0 = môže teraz).
  slIn(p) { return p.sl == null ? 0 : Math.max(0, SUPER_EVERY - (this.s.r - p.sl)); }

  handle(pid, m) {
    if (typeof pid !== 'string' || !/^[\w-]{4,40}$/.test(pid) || !m || typeof m !== 'object') return;
    const s = this.s; let p = Object.hasOwn(s.players, pid) ? s.players[pid] : null;
    if (m.t === 'join') {
      const name = this.uniqueName(String(m.name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) || '???', pid);
      const av = String(m.av ?? '').replace(/[^a-z]/g, '').slice(0, 12);
      if (!p) { if (this.list.length >= MAX_PLAYERS) return; p = s.players[pid] = { id: pid, votes: 0, sum: 0, drinks: 0, joined: this.now() }; }
      Object.assign(p, { name, av, gone: false, away: false, seen: this.now() });
      if (!s.boss || !s.players[s.boss] || s.players[s.boss].gone) s.boss = pid;
      return this.mark();
    }
    if (!p || p.gone) return;
    const was = this.online(p); p.seen = this.now(); if (!was) this.mark();
    const boss = s.boss === pid;
    switch (m.t) {
      case 'vote': {
        const inTime = s.ph === 'vote' || (s.ph === 'gavel' && this.now() - s.cur.gavelAt < T.lateVote);
        if (!inTime || m.r !== s.r || !Number.isInteger(m.v) || m.v < 0 || m.v > 11) return;
        const v = m.v === 11 && s.cur.rule === 'guess' ? 10 : m.v; // v hádacom kole superlike neplatí, starší mobil s 11 nesmie prísť o hlas
        if (v === 11 && this.slIn(p) > 0) return;
        const n = +m.n || 0; if (n < (s.cur.vn[pid] || 0)) return; s.cur.vn[pid] = n; // oneskorený starší hlas neprepíše novší
        p.away = false; s.cur.votes[pid] = v; return this.mark();
      }
      case 'away': p.away = !!m.on; return this.mark();
      case 'leave': p.gone = true; if (boss) this.passBoss(); return this.mark();
      case 'next': if (boss && (m.r === undefined || (m.r === s.r && m.ph === s.ph))) this.next(); return;
      case 'set': if (boss) this.setOpt(m.k, m.v); return;
      case 'boss': if (boss && s.players[m.to] && !s.players[m.to].gone) { s.boss = m.to; this.mark(); } return;
      case 'end': if (boss) this.finish(); return;
      case 'skip': if (boss) this.skip(); return;
    }
  }
  uniqueName(name, pid) { const used = new Set(this.list.filter(p => p.id !== pid).map(p => p.name.toLowerCase())); let n = name, i = 2; while (used.has(n.toLowerCase())) n = `${name.slice(0, 12)} ${i++}`; return n; }
  passBoss() { const c = this.active.filter(p => p.id !== this.s.boss).sort((a, b) => a.joined - b.joined)[0]; if (c) this.s.boss = c.id; else if (this.s.players[this.s.boss]?.gone) this.s.boss = null; this.mark(); }
  kick(pid) { const p = this.s.players[pid]; if (!p) return; p.gone = true; if (this.s.cur) delete this.s.cur.votes[pid]; if (this.s.boss === pid) this.passBoss(); this.mark(); }
  setOpt(k, v) {
    if (!Object.hasOwn(OPTIONS, k) || !OPTIONS[k].includes(v) || this.s.set[k] === v) return;
    this.s.set[k] = v; if (k === 'who' || k === 'where') this.s.deck = []; this.mark();
  }

  // Jediné tlačidlo „ďalej“ pre celú hru.
  next() {
    const s = this.s;
    if (s.ph === 'lobby') { if (this.active.length >= 2) this.newRound(); }
    else if (s.ph === 'look') this.vote();
    else if (s.ph === 'vote') { if (Object.keys(s.cur.votes).length) this.gavel(); }
    else if (s.ph === 'result') (s.set.water && s.sinceWater >= WATER_EVERY) ? this.water() : this.newRound();
    else if (s.ph === 'water' || s.ph === 'final') this.newRound();
    else if (s.ph === 'midnight' && this.now() > s.zero + 4000) this.leaveMidnight();
  }
  fill() { const s = this.s; if (s.deck.length) return; s.deck = buildDeck(this.people, this.seen, s.set, this.rnd); if (s.deck.every(id => this.seen.has(id))) for (const id of s.deck) this.seen.delete(id); }
  peek(n = 3) { this.fill(); return this.s.deck.slice(0, n).map(id => this.byId.get(id)); }
  skip() { if (['look', 'vote'].includes(this.s.ph)) { this.s.r--; this.newRound(true); } }
  newRound(keepKind = false) {
    const s = this.s; this.fill();
    const id = s.deck.shift(); this.seen.add(id); s.r++;
    let mystery = keepKind && !!s.cur?.mystery, guess = keepKind && s.cur?.rule === 'guess' ? s.cur.guess : null;
    if (guess && !this.active.some(p => p.id === guess)) guess = this.pickGuess(); // preskočená tvár: hádanie zostáva, kým ten hráč hrá
    if (!keepKind) { s.sinceMystery++; s.sinceWater++; if (s.r % GUESS_EVERY === 0) guess = this.pickGuess(); mystery = !guess && s.set.mystery && s.r > 2 && s.sinceMystery > 2 && (this.rnd() < 0.3 || s.sinceMystery > 6); if (mystery) s.sinceMystery = 0; }
    s.cur = { id, mystery, rule: guess ? 'guess' : mystery ? MYSTERY[Math.floor(this.rnd() * MYSTERY.length)] : 'high', guess, votes: {}, vn: {} };
    this.look();
  }
  // Kto hodnotí v hádacom kole. Pri menej ako 3 hráčoch sa nehádá.
  // Postupne každý, kto hrá, v náhodnom poradí: nikto nehodnotí druhýkrát, kým sa nevystriedajú všetci.
  pickGuess() {
    const s = this.s, a = this.active; if (a.length < 3) return null;
    s.guessed ??= []; let pool = a.filter(p => !s.guessed.includes(p.id));
    if (!pool.length) { s.guessed = []; pool = a.filter(p => p.id !== s.lastGuess); if (!pool.length) pool = a; }
    const t = pool[Math.floor(this.rnd() * pool.length)]; s.guessed.push(t.id); s.lastGuess = t.id; return t.id;
  }
  go(ph, ms) { this.s.ph = ph; this.s.total = ms || 0; this.s.until = ms ? this.now() + ms : 0; this.mark(); }
  look() { this.s.cur.votes = {}; this.s.cur.vn = {}; this.go('look', T.look); }
  vote() { this.s.cur.allAt = 0; this.go('vote', this.s.set.time * 1000); }
  gavel() { this.s.cur.gavelAt = this.now(); this.go('gavel', T.gavel); }
  result() {
    const s = this.s, c = s.cur, votes = {};
    for (const [id, v] of Object.entries(c.votes)) if (s.players[id] && !s.players[id].gone) votes[id] = v;
    const ids = Object.keys(votes), vals = ids.map(i => votes[i]);
    c.asleep = this.active.filter(p => !(p.id in votes)).map(p => p.id); // kto nehlasoval, pije tiež
    // Hádacie kolo: hodnotiaci odišiel bez hlasu, tak sa kolo vyhodnotí normálne.
    if (c.rule === 'guess' && !(c.guess in votes) && !c.asleep.includes(c.guess)) { c.rule = 'high'; c.guess = null; }
    const guess = c.rule === 'guess', tv = guess ? votes[c.guess] : undefined;
    c.same = !guess && ids.length > 1 && new Set(vals).size === 1; c.allRight = false;
    let lucky;
    if (!guess) lucky = c.same ? ids : drinkers(c.rule, votes);
    else if (tv === undefined) lucky = []; // hodnotiaci nehlasoval: je medzi spáčmi a pije
    else { const gs = ids.filter(i => i !== c.guess), d = gs.map(i => Math.abs(votes[i] - tv)), m = Math.max(0, ...d); c.allRight = gs.length > 0 && m === 0; lucky = !gs.length ? [] : c.allRight ? [c.guess] : gs.filter((_, k) => d[k] === m); }
    c.drink = [...lucky, ...c.asleep]; c.avg = guess ? (tv ?? null) : vals.length ? mean(vals) : null;
    // Tipy nie sú hodnotenia: do štatistík ide iba číslo toho, kto hodnotil.
    for (const i of ids) { if (guess && i !== c.guess) continue; const p = s.players[i]; p.votes++; p.sum += votes[i]; if (votes[i] === 11) p.sl = s.r; }
    c.sup = guess ? [] : ids.filter(i => votes[i] === 11);
    if (c.rule !== 'gift' || c.same) for (const i of c.drink) s.players[i].drinks++;
    else for (const i of c.asleep) s.players[i].drinks++;
    const hv = guess ? (tv === undefined ? {} : { [c.guess]: tv }) : votes;
    if (Object.keys(hv).length) s.hist.push({ id: c.id, v: hv, avg: c.avg });
    this.go('result', s.set.auto ? T.autoNext : 0);
  }
  water() { this.s.sinceWater = 0; this.go('water', this.s.set.auto ? T.water : 0); }
  finish() { if (this.s.hist.length) this.go('final'); }
  toMidnight() { const s = this.s; s.back = s.ph; s.zero = this.midnightAt; s.didMidnight = true; this.go('midnight'); }
  leaveMidnight() { const b = this.s.back; if (['look', 'vote', 'gavel'].includes(b)) this.look(); else this.go(b || 'lobby'); }
  restart() { const s = this.s; for (const p of Object.values(s.players)) { p.votes = p.sum = p.drinks = 0; delete p.sl; if (p.gone) delete s.players[p.id]; } Object.assign(s, { r: 0, cur: null, hist: [], sinceMystery: 0, sinceWater: 0, lastGuess: null, guessed: [] }); this.go('lobby'); }

  tick() {
    const s = this.s, t = this.now();
    if (this.midnightAt && s.set.midnight && !s.didMidnight && s.ph !== 'midnight' && t >= this.midnightAt - T.midnightLead && t < this.midnightAt) return this.toMidnight();
    // zmena online/offline musí prekresliť zoznam hráčov
    const sig = this.list.map(p => +this.online(p)).join(''); if (sig !== this.sig) { this.sig = sig; this.mark(); }
    const b = s.players[s.boss]; if (b && t - b.seen > T.bossLost && this.active.length) this.passBoss();
    if (s.ph === 'vote') {
      const act = this.active, all = act.length > 0 && act.every(p => p.id in s.cur.votes);
      if (all) { if (!s.cur.allAt) s.cur.allAt = t; else if (t - s.cur.allAt >= T.allIn) return this.gavel(); } else s.cur.allAt = 0;
    }
    if (!s.until || t < s.until) return;
    if (s.ph === 'look') this.vote(); else if (s.ph === 'vote') this.gavel(); else if (s.ph === 'gavel') this.result();
    else if (s.ph === 'result' || s.ph === 'water') { if (s.set.auto && this.active.length) this.next(); else s.until = 0; }
  }

  stats() {
    const s = this.s, pl = Object.values(s.players).filter(p => p.votes > 0);
    const generous = pl.map(p => ({ id: p.id, avg: p.sum / p.votes, n: p.votes, drinks: p.drinks })).sort((a, b) => b.avg - a.avg || b.n - a.n);
    const pairs = [], rebel = {};
    for (const h of s.hist) for (const [i, v] of Object.entries(h.v)) { const o = Object.entries(h.v).filter(([k]) => k !== i).map(x => x[1]); if (o.length) (rebel[i] ??= []).push(Math.abs(v - mean(o))); }
    for (let a = 0; a < pl.length; a++) for (let b = a + 1; b < pl.length; b++) {
      const d = s.hist.filter(h => pl[a].id in h.v && pl[b].id in h.v).map(h => Math.abs(h.v[pl[a].id] - h.v[pl[b].id]));
      if (d.length >= 3) pairs.push({ a: pl[a].id, b: pl[b].id, match: Math.round(100 - mean(d) * 10) });
    }
    pairs.sort((x, y) => y.match - x.match);
    const stars = s.hist.filter(h => this.byId.has(h.id) && Object.keys(h.v).length > 1).sort((a, b) => b.avg - a.avg).map(h => ({ id: h.id, avg: h.avg }));
    return { generous, thirsty: [...generous].sort((a, b) => b.drinks - a.drinks), twins: pairs[0] || null, foes: pairs.length > 1 ? pairs[pairs.length - 1] : null,
      rebel: Object.entries(rebel).filter(([i, d]) => d.length >= 3 && s.players[i]).map(([id, d]) => ({ id, d: mean(d) })).sort((a, b) => b.d - a.d)[0] || null, stars };
  }
  // Aký typ má kto: priemery podľa pohlavia, odkiaľ sú, čím sú a koľko majú rokov, obľúbenec, najmenej obľúbený,
  // najviac 3 výrazné vlastnosti (Česi alebo Slováci, hviezdy, štýl hlasovania, superlike) a najväčší úlet oproti ostatným.
  types() {
    const s = this.s, out = {}, r1 = x => x == null ? null : Math.round(x * 10) / 10, yr = new Date(this.now()).getFullYear();
    const ageOf = p => !p.b ? null : yr - p.b < 35 ? 'y' : yr - p.b < 50 ? 'm' : 'o';
    for (const id of Object.keys(s.players)) {
      const hs = s.hist.filter(h => id in h.v && this.byId.has(h.id)), vs = hs.map(h => ({ p: this.byId.get(h.id), v: h.v[id] }));
      if (vs.length < 4) continue;
      const grp = f => { const m = {}; for (const x of vs) { const k = f(x.p); if (k != null) (m[k] ??= []).push(x.v); } return Object.fromEntries(Object.entries(m).map(([k, a]) => [k, { a: mean(a), n: a.length }])); };
      const ok = o => Object.entries(o).filter(([, x]) => x.n >= 2).sort((a, b) => b[1].a - a[1].a || b[1].n - a[1].n);
      const gap = o => { const e = ok(o); return e.length >= 2 ? [e[0][0], e[0][1].a - e[e.length - 1][1].a] : [null, 0]; };
      const g = grp(p => p.g), r = grp(p => p.r === 'world' ? 'w' : 'h'), c = grp(p => catOf(p.sk)), ag = grp(ageOf), gs = ok(g), rs = ok(r), cat = ok(c)[0]?.[0] || catOf(vs[0].p.sk);
      let sex = gs.length === 2 && gs[0][1].a - gs[1][1].a >= 0.5 ? gs[0][0] : null;
      if (!sex) { const inC = vs.filter(x => catOf(x.p.sk) === cat), f = inC.filter(x => x.p.g === 'F').map(x => x.v), m = inC.filter(x => x.p.g === 'M').map(x => x.v); sex = f.length && m.length ? (mean(f) >= mean(m) ? 'F' : 'M') : m.length ? 'M' : 'F'; }
      const from = rs.length === 2 && rs[0][1].a - rs[1][1].a >= 1 ? rs[0][0] : null;
      const [aBest, aGap] = gap(ag), age = aGap >= 1.2 ? aBest : null;
      const top = vs.reduce((a, b) => b.v >= a.v ? b : a), low = vs.reduce((a, b) => b.v < a.v ? b : a);
      // výrazné vlastnosti so silou, ukážu sa 3 najsilnejšie
      const tr = [], add = (k, a, w) => tr.push([k, a, w]), vals = vs.map(x => x.v);
      if (age === 'm') add('m', null, aGap);
      const [czB, czG] = gap(grp(p => p.r === 'world' ? null : p.r)); if (czG >= 1.2) add(czB, null, czG);
      const [stB, stG] = gap(grp(p => p.top ? 'star' : 'unk')); if (stG >= 1.2) add(stB, null, stG);
      const sd = Math.sqrt(mean(vals.map(v => (v - mean(vals)) ** 2)));
      if (vals.length >= 5 && sd >= 3.2) add('wild', null, 1 + sd - 3.2); else if (vals.length >= 5 && sd <= 1.2) add('flat', null, 2.2 - sd);
      const tens = vals.filter(v => v >= 10).length, zeros = vals.filter(v => v === 0).length;
      if (tens >= 3) add('tens', tens, tens / 3); if (zeros >= 2) add('zeros', zeros, zeros / 2);
      const dif = hs.map(h => { const o = Object.entries(h.v).filter(([k]) => k !== id).map(x => x[1]); return o.length >= 2 ? { id: h.id, v: h.v[id], o: mean(o), d: Math.abs(h.v[id] - mean(o)), k: o.length } : null; }).filter(Boolean), dif3 = dif.filter(x => x.k >= 3);
      if (dif3.length >= 6) { const md = mean(dif3.map(x => x.d)); if (md <= 1) add('crowd', null, 2 - md); else if (md >= 2.3) add('own', null, md - 1.3); }
      const sl = hs.filter(h => h.v[id] === 11).pop(); if (sl) add('sl', sl.id, 99);
      const odd = dif.reduce((a, b) => (!a || b.d > a.d ? b : a), null);
      out[id] = { n: vs.length, cat, sex, from, age, F: r1(g.F?.a), M: r1(g.M?.a), h: r1(r.h?.a), w: r1(r.w?.a), A: { y: r1(ag.y?.a), m: r1(ag.m?.a), o: r1(ag.o?.a) },
        top: top.p.id, tv: top.v, low: top.v > low.v ? low.p.id : null, lv: low.v, tr: tr.sort((a, b) => b[2] - a[2]).slice(0, 3).map(([k, a]) => [k, a]),
        odd: odd && odd.d >= 3 ? { id: odd.id, v: odd.v, o: r1(odd.o) } : null };
    }
    return out;
  }
  // To isté s menami osôb namiesto id, pre mobil aj telku.
  typesPub() {
    const nm = i => this.byId.get(i)?.name || '';
    return Object.fromEntries(Object.entries(this.types()).map(([i, t]) => [i, { ...t, top: nm(t.top), low: t.low && nm(t.low), tr: t.tr.map(([k, a]) => [k, k === 'sl' ? nm(a) : a]), odd: t.odd && { ...t.odd, id: nm(t.odd.id) } }]));
  }
  pub() {
    const s = this.s, c = s.cur, person = c && this.byId.get(c.id), t = this.now(), inRound = ['look', 'vote', 'gavel', 'result'].includes(s.ph);
    const o = { ph: s.ph, r: s.r, boss: s.boss, set: s.set, left: s.until ? Math.max(0, s.until - t) : 0, total: s.total || 0,
      pl: this.list.map(p => [p.id, p.name, p.av, (c && s.ph !== 'result' && p.id in c.votes ? 1 : 0) | (p.away ? 2 : 0) | (this.online(p) ? 0 : 4), p.votes ? +(p.sum / p.votes).toFixed(1) : null, p.drinks, this.slIn(p)]) };
    if (inRound && person) { o.who = person.name; o.my = c.mystery ? 1 : 0; if (c.rule === 'guess') o.gs = c.guess; }
    if (s.ph === 'result') o.res = { rule: c.rule, gs: c.guess || null, ok: c.allRight ? 1 : 0, v: c.votes, sup: c.sup || [], dr: c.drink, zz: c.asleep, same: c.same ? 1 : 0, avg: c.avg, wait: 700 + flipStep(Object.keys(c.votes).length + c.asleep.length) * (Object.keys(c.votes).length + c.asleep.length) + (c.mystery && !c.same ? 1900 : 0) + (c.rule === 'guess' ? 1900 : 0) };
    if (s.ph === 'midnight') o.zero = s.zero - t;
    if (s.ph === 'final') { const st = this.stats(); o.fin = { twins: st.twins, foes: st.foes, rebel: st.rebel?.id || null, ty: this.typesPub() }; }
    return o;
  }
}
