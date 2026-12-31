import test from 'node:test'; import assert from 'node:assert/strict';
import { Game, drinkers, buildDeck, T, DEFAULTS, WATER_EVERY, MYSTERY } from '../js/game.js';
const people = Array.from({ length: 500 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, g: i % 10 < 7 ? 'F' : 'M', r: i % 3 ? 'world' : 'sk', top: i % 5 === 0 }));
const mk = (n = 4, o = {}) => { let t = 1e6; const g = new Game({ people, code: 'AAAAA', now: () => t, rnd: Math.random, ...o }); g.adv = ms => { const end = t + ms; while (t < end) { t = Math.min(end, t + 100); g.tick(); } }; for (let i = 0; i < n; i++) g.handle('user' + i, { t: 'join', name: 'Hráč' + i, av: 'medved' }); return g; };
const alive = g => { for (const p of g.list) p.seen = g.now(); };
const round = (g, votes) => { alive(g); g.next(); g.s.cur.mystery = false; g.s.cur.rule = 'high'; g.adv(T.look + 100); assert.equal(g.s.ph, 'vote'); votes.forEach((v, i) => v != null && g.handle('user' + i, { t: 'vote', r: g.s.r, v })); };

test('najvyššie číslo pije, remíza pijú obaja', () => { assert.deepEqual(drinkers('high', { a: 3, b: 9, c: 9 }), ['b', 'c']); assert.deepEqual(drinkers('low', { a: 0, b: 9 }), ['a']); });
test('tajné pravidlá', () => { const v = { a: 1, b: 5, c: 5, d: 10 }; assert.deepEqual(drinkers('far', v), ['d']); assert.deepEqual(drinkers('near', v), ['b', 'c']); assert.deepEqual(drinkers('twins', v), ['b', 'c']); assert.deepEqual(drinkers('even', v), ['d']); assert.deepEqual(drinkers('odd', v), ['a', 'b', 'c']); assert.deepEqual(drinkers('twins', { a: 1, b: 2 }), []); });
test('celé kolo: skoré ukončenie, výsledok, štatistika', () => {
  const g = mk(4); round(g, [2, 7, 9, 4]); g.adv(T.allIn + 200); assert.equal(g.s.ph, 'gavel'); g.adv(T.gavel + 100); assert.equal(g.s.ph, 'result');
  assert.deepEqual(g.s.cur.drink, ['user2']); assert.equal(g.s.players.user2.drinks, 1); assert.equal(g.s.cur.avg, 5.5); assert.equal(g.stats().generous[0].id, 'user2');
});
test('kto nehlasoval, pije tiež; offline a pauza nie', () => {
  const g = mk(4); round(g, [5, 6, null, null]); g.handle('user3', { t: 'away', on: true }); alive(g); g.adv(DEFAULTS.time * 1000 + T.gavel + 300);
  assert.equal(g.s.ph, 'result'); assert.deepEqual(g.s.cur.drink.sort(), ['user1', 'user2']);
});
test('nikto nehlasoval: nespadne', () => { const g = mk(3); round(g, []); alive(g); g.adv(19000); assert.equal(g.s.ph, 'result'); assert.equal(g.s.cur.avg, null); g.stats(); g.pub(); assert.equal(g.s.hist.length, 0); });
test('zhoda: pijú všetci', () => { const g = mk(3); round(g, [6, 6, 6]); g.adv(5000); assert.equal(g.s.cur.drink.length, 3); assert.ok(g.s.cur.same); });
test('hlas sa dá zmeniť do kladivka, zlé hlasy sa ignorujú', () => {
  const g = mk(2); round(g, [3]); g.handle('user0', { t: 'vote', r: g.s.r, v: 8 }); for (const v of [12, -1, 2.5, '9', null, NaN]) g.handle('user1', { t: 'vote', r: g.s.r, v }); g.handle('user1', { t: 'vote', r: g.s.r - 1, v: 9 });
  assert.deepEqual(g.s.cur.votes, { user0: 8 }); g.next(); g.adv(T.lateVote - 200); g.handle('user1', { t: 'vote', r: g.s.r, v: 4 }); assert.equal(g.s.cur.votes.user1, 4); g.adv(400); g.handle('user1', { t: 'vote', r: g.s.r, v: 10 }); assert.equal(g.s.cur.votes.user1, 4);
});
test('len ten s kladivkom ovláda hru; odovzdanie a odchod', () => {
  const g = mk(3); g.handle('user1', { t: 'next' }); assert.equal(g.s.ph, 'lobby'); g.handle('user0', { t: 'boss', to: 'user1' }); g.handle('user1', { t: 'next' }); assert.equal(g.s.ph, 'look'); g.handle('user1', { t: 'leave' }); assert.notEqual(g.s.boss, 'user1'); assert.ok(g.s.boss);
});
test('dvojklik na Ďalej nepreskočí kolo', () => { const g = mk(2); round(g, [1, 2]); g.adv(5000); const m = { t: 'next', r: g.s.r, ph: 'result' }; g.handle('user0', m); const r = g.s.r; g.handle('user0', m); assert.equal(g.s.r, r); assert.equal(g.s.ph, 'look'); });
test('balíček: 70/30, bez opakovania, filtre', () => {
  const d = buildDeck(people, new Set(), DEFAULTS); assert.equal(new Set(d).size, 500); const g = id => people[+id.slice(1)].g; assert.equal(d.slice(0, 100).filter(i => g(i) === 'F').length, 70);
  assert.ok(buildDeck(people, new Set(), { ...DEFAULTS, who: 'M', where: 'home' }).every(i => people[+i.slice(1)].g === 'M' && people[+i.slice(1)].r === 'sk'));
});
test('600 kôl: ľudia sa minú a balíček sa zamieša znova, voda a tajné kolá chodia', () => {
  const g = mk(3); let water = 0, myst = 0; g.next(); const first = [];
  for (let i = 0; i < 600; i++) { alive(g); if (g.s.ph === 'water') { water++; g.next(); } assert.equal(g.s.ph, 'look'); if (i < 500) first.push(g.s.cur.id); if (g.s.cur.mystery) { myst++; assert.ok(MYSTERY.includes(g.s.cur.rule)); } g.next(); for (let k = 0; k < 3; k++) g.handle('user' + k, { t: 'vote', r: g.s.r, v: (i * 7 + k * 3) % 11 }); g.next(); g.s.ph = 'gavel'; g.result(); g.next(); }
  assert.equal(new Set(first).size, 500); assert.ok(water >= Math.floor(600 / WATER_EVERY) - 1); assert.ok(myst > 60 && myst < 260); assert.ok(JSON.stringify(g.pub()).length < 6000);
});
test('obnovenie TV uprostred hlasovania', () => { const g = mk(3); round(g, [1, 2]); const saved = JSON.parse(JSON.stringify(g.s)); const h = new Game({ people, saved, now: () => 2e6 }); assert.equal(h.s.ph, 'look'); assert.equal(h.list.length, 3); assert.equal(h.s.cur.id, saved.cur.id); });
test('polnoc preruší hru a potom ju vráti', () => { const g = mk(2, { midnightAt: 1e6 + 70000 }); round(g, [1]); alive(g); g.adv(12000); assert.equal(g.s.ph, 'midnight'); g.next(); assert.equal(g.s.ph, 'midnight'); g.adv(65000); alive(g); g.next(); assert.ok(['look', 'result'].includes(g.s.ph)); g.adv(60000); assert.notEqual(g.s.ph, 'midnight'); });
test('škodlivé správy', () => { const g = mk(2); for (const m of [null, 5, {}, { t: 'join' }, { t: 'set', k: '__proto__', v: 1 }, { t: 'set', k: 'time', v: 1 }, { t: 'boss', to: 'nikto' }, { t: 'vote' }]) { g.handle('user0', m); g.handle('__proto__', m); g.handle('x', m); } assert.equal(g.list.length, 2); g.handle('user9', { t: 'join', name: '<img src=x onerror=1>', av: '../..' }); assert.ok(!/[<>]/.test(g.s.players.user9.name)); assert.equal(g.s.players.user9.av, ''); });
test('rovnaké mená dostanú číslo, max 30 hráčov', () => { const g = mk(0); for (let i = 0; i < 40; i++) g.handle('abcd' + i, { t: 'join', name: 'Mišo', av: 'jez' }); assert.equal(g.list.length, 30); assert.equal(new Set(g.list.map(p => p.name)).size, 30); });
test('uložená hra prežije, keď z databázy zmizne práve ukázaný človek', () => {
  for (const mid of [false, true]) {
    const g = mk(3); round(g, [2, 7, 9]); g.adv(T.allIn + T.gavel + 400); assert.equal(g.s.ph, 'result'); const gone = g.s.cur.id, saved = JSON.parse(JSON.stringify(g.s)); if (mid) { saved.ph = 'midnight'; saved.back = 'result'; }
    const h = new Game({ people: people.filter(p => p.id !== gone), saved, now: () => 2e6 });
    assert.ok(h.stats().stars.every(x => h.byId.has(x.id)), 'obľúbenci bez zmiznutého'); if (mid) h.leaveMidnight(); assert.equal(h.s.ph, 'lobby'); assert.equal(h.stats().generous.length, 3); h.pub(); h.next(); assert.equal(h.s.ph, 'look'); assert.ok(h.byId.has(h.s.cur.id));
  }
});
test('superlike 11: raz za 20 kôl, pije, zmena hlasu ho neminie', async () => {
  const { SUPER_EVERY } = await import('../js/game.js'); assert.equal(SUPER_EVERY, 20);
  const g = mk(3); g.s.set.water = false; round(g, [11, 9, 4]); assert.equal(g.s.cur.votes.user0, 11); g.adv(T.allIn + T.gavel + 400);
  assert.equal(g.s.ph, 'result'); assert.deepEqual(g.s.cur.drink, ['user0']); assert.deepEqual(g.s.cur.sup, ['user0']); assert.equal(g.pub().pl.find(p => p[0] === 'user0')[6], 20); assert.equal(g.pub().pl.find(p => p[0] === 'user1')[6], 0);
  round(g, [11, 11]); assert.equal(g.s.cur.votes.user0, undefined, 'druhý superlike hneď nejde'); assert.equal(g.s.cur.votes.user1, 11);
  g.handle('user1', { t: 'vote', r: g.s.r, v: 6, n: Date.now() }); g.adv(T.allIn + T.gavel + DEFAULTS.time * 1000); assert.equal(g.pub().pl.find(p => p[0] === 'user1')[6], 0, 'zmenený hlas superlike neminie');
  for (let i = 0; i < SUPER_EVERY - 2; i++) { round(g, [1, 2, 3]); g.adv(T.allIn + T.gavel + 400); }
  round(g, [11]); assert.equal(g.s.cur.votes.user0, 11, 'po 20 kolách znova'); g.handle('user2', { t: 'vote', r: g.s.r, v: 12 }); assert.equal(g.s.cur.votes.user2, undefined);
  g.restart(); assert.equal(g.pub().pl.find(p => p[0] === 'user0')[6], 0);
});
test('hádacie kolo: každé 8. kolo, pije kto je najďalej od čísla hodnotiaceho', async () => {
  const { GUESS_EVERY } = await import('../js/game.js'); assert.equal(GUESS_EVERY, 8);
  const g = mk(4); g.s.set.water = false; g.s.set.mystery = false;
  for (let i = 0; i < 7; i++) { round(g, [5, 5, 5, 5]); assert.equal(g.s.cur.guess, null, 'kolo ' + g.s.r); g.adv(T.allIn + T.gavel + 400); }
  alive(g); g.next(); assert.equal(g.s.r, 8); assert.equal(g.s.cur.rule, 'guess'); const t = g.s.cur.guess; assert.ok(g.s.players[t]); assert.equal(g.pub().gs, t);
  g.adv(T.look + 100); const o = g.list.map(p => p.id).filter(i => i !== t);
  g.handle(o[0], { t: 'vote', r: g.s.r, v: 11, n: 1 }); assert.equal(g.s.cur.votes[o[0]], 10, 'v hádacom kole sa 11 počíta ako 10'); g.handle(o[0], { t: 'vote', r: g.s.r, v: 3, n: 2 });
  g.handle(t, { t: 'vote', r: g.s.r, v: 8 }); [3, 7, 9].forEach((v, k) => g.handle(o[k], { t: 'vote', r: g.s.r, v }));
  const n0 = g.s.players[o[0]].votes; g.adv(T.allIn + T.gavel + 400); assert.equal(g.s.ph, 'result');
  assert.deepEqual(g.s.cur.drink, [o[0]]); assert.equal(g.s.cur.avg, 8); assert.equal(g.s.players[o[0]].votes, n0, 'tip nie je hodnotenie'); assert.equal(g.s.players[t].votes, 8);
  assert.equal(g.pub().res.gs, t); assert.deepEqual(g.s.hist.at(-1).v, { [t]: 8 });
});
const guessAt = (g, votesOf) => { g.s.r = 7; alive(g); g.next(); const t = g.s.cur.guess; g.adv(T.look + 100); const o = g.list.map(p => p.id).filter(i => i !== t); votesOf(t, o).forEach(([i, v]) => v != null && g.handle(i, { t: 'vote', r: g.s.r, v })); g.adv(T.allIn + T.gavel + DEFAULTS.time * 1000); return { t, o }; };
test('hádacie kolo: remíza, všetci trafili, hodnotiaci bez hlasu, málo hráčov', () => {
  let g = mk(4); g.s.set.water = false; let { t, o } = guessAt(g, (t, o) => [[t, 8], [o[0], 6], [o[1], 10], [o[2], 8]]); assert.deepEqual(g.s.cur.drink.sort(), [o[0], o[1]].sort());
  g = mk(4); g.s.set.water = false; ({ t, o } = guessAt(g, (t, o) => [[t, 5], [o[0], 5], [o[1], 5], [o[2], 5]])); assert.deepEqual(g.s.cur.drink, [t], 'všetci trafili, pije hodnotiaci'); assert.equal(g.s.cur.allRight, true); assert.equal(g.s.cur.same, false);
  g = mk(4); g.s.set.water = false; ({ t, o } = guessAt(g, (t, o) => [[o[0], 2], [o[1], 4], [o[2], 9]])); assert.deepEqual(g.s.cur.drink, [t], 'hodnotiaci nehlasoval, pije'); assert.equal(g.s.cur.avg, null);
  g = mk(2); g.s.set.water = false; g.s.r = 7; alive(g); g.next(); assert.equal(g.s.cur.guess, null, 'pri dvoch hráčoch sa nehádá'); assert.notEqual(g.s.cur.rule, 'guess');
});
test('hádacie kolo: preskočenie tváre ho nezruší, hodnotiaci sa strieda, odchod hodnotiaceho', () => {
  const g = mk(5); g.s.set.water = false; g.s.r = 7; alive(g); g.next(); const t = g.s.cur.guess; g.skip(); assert.equal(g.s.r, 8); assert.equal(g.s.cur.rule, 'guess'); assert.equal(g.s.cur.guess, t);
  g.adv(T.look + 100); g.handle(t, { t: 'leave' }); g.list.forEach(p => g.handle(p.id, { t: 'vote', r: g.s.r, v: p.id === 'user0' ? 9 : 2 }));
  g.adv(T.allIn + T.gavel + 400); assert.equal(g.s.ph, 'result'); assert.equal(g.s.cur.rule, 'high', 'bez hodnotiaceho normálne kolo'); assert.ok(g.s.cur.drink.length >= 1);
  const order = []; for (let k = 0; k < 6; k++) { g.s.ph = 'result'; g.s.r = 15 + k * 8; alive(g); g.next(); assert.equal(g.s.cur.rule, 'guess'); order.push(g.s.cur.guess); }
  assert.ok(order.every((x, i) => i === 0 || x !== order[i - 1]), 'ten istý hodnotiaci nejde dvakrát po sebe: ' + order);
});
test('typ hráča: ženy alebo muži, naši alebo svet, povolanie, obľúbenec', async () => {
  const { catOf } = await import('../js/game.js');
  assert.equal(catOf('herečka a speváčka'), 'act'); assert.equal(catOf('speváčka a herečka'), 'music'); assert.equal(catOf('bývalá tenistka'), 'sport'); assert.equal(catOf('modelka a moderátorka'), 'model'); assert.equal(catOf('DJ'), 'music'); assert.equal(catOf('celebrita'), 'tv');
  const ppl = [{ id: 'a', name: 'Herečka Svet', g: 'F', r: 'world', sk: 'herečka' }, { id: 'b', name: 'Herečka Svet 2', g: 'F', r: 'world', sk: 'herečka' }, { id: 'c', name: 'Speváčka Naša', g: 'F', r: 'sk', sk: 'speváčka' }, { id: 'd', name: 'Herec Náš', g: 'M', r: 'cz', sk: 'herec' }, { id: 'e', name: 'Futbalista', g: 'M', r: 'world', sk: 'futbalista' }, { id: 'f', name: 'Speváčka Naša 2', g: 'F', r: 'sk', sk: 'speváčka' }];
  let t = 1e6; const g = new Game({ people: ppl, code: 'AAAAA', now: () => t, rnd: Math.random });
  g.handle('user0', { t: 'join', name: 'Matej', av: 'medved' }); g.handle('user1', { t: 'join', name: 'Jana', av: 'medved' });
  const votes = { a: [10, 3], b: [9, 4], c: [6, 9], d: [2, 8], e: [1, 7], f: [5, 9] };
  g.s.hist = Object.entries(votes).map(([id, [x, y]]) => ({ id, v: { user0: x, user1: y }, avg: (x + y) / 2 }));
  const ty = g.types(); assert.equal(ty.user0.cat, 'act'); assert.equal(ty.user0.sex, 'F'); assert.equal(ty.user0.from, 'w'); assert.equal(ty.user0.top, 'a'); assert.equal(ty.user0.low, 'e'); assert.equal(ty.user0.F, 7.5); assert.equal(ty.user0.M, 1.5);
  assert.equal(ty.user1.cat, 'music'); assert.equal(ty.user1.from, 'h'); assert.equal(ty.user1.top, 'f');
  g.s.ph = 'final'; const fin = g.pub().fin; assert.equal(fin.ty.user0.top, 'Herečka Svet'); assert.equal(fin.ty.user0.low, 'Futbalista');
  g.s.hist = g.s.hist.slice(0, 3); assert.deepEqual(g.types(), {}, 'pri menej ako 4 hlasoch typ nie je');
});
test('typ hráča: vek, Česi alebo Slováci, hviezdy, desiatky, superlike, úlet', () => {
  const ppl = [['a', 'F', 'cz', 1998, true], ['b', 'F', 'cz', 2000, true], ['c', 'F', 'sk', 1960, false], ['d', 'F', 'sk', 1955, false], ['e', 'F', 'cz', 1996, true], ['f', 'F', 'sk', 1950, false], ['g', 'F', 'world', 1999, true]].map(([id, g, r, b, top]) => ({ id, name: 'Osoba ' + id, g, r, b, top, sk: 'herečka' }));
  let t = Date.UTC(2026, 11, 31); const g = new Game({ people: ppl, code: 'AAAAA', now: () => t, rnd: Math.random });
  for (const u of ['user0', 'user1', 'user2', 'user3']) g.handle(u, { t: 'join', name: u, av: 'medved' });
  const v0 = { a: 10, b: 10, c: 2, d: 1, e: 11, f: 0, g: 10 }, v1 = { a: 5, b: 6, c: 5, d: 6, e: 5, f: 6, g: 5 };
  g.s.hist = ppl.map(p => ({ id: p.id, v: { user0: v0[p.id], user1: v1[p.id], user2: p.id === 'f' ? 6 : 5, user3: p.id === 'a' ? 6 : 5 }, avg: 5 }));
  const ty = g.types().user0, keys = ty.tr.map(x => x[0]);
  assert.equal(ty.age, 'y', 'mladé'); assert.equal(ty.A.y > ty.A.o, true);
  assert.ok(keys.includes('sl'), 'superlike medzi vlastnosťami: ' + keys); assert.deepEqual(ty.tr.find(x => x[0] === 'sl'), ['sl', 'e']);
  assert.equal(ty.tr.length, 3); assert.equal(ty.tr[0][0], 'sl', 'superlike je prvý'); assert.equal(ty.odd.id, 'e'); assert.equal(ty.odd.v, 11);
  const all = Object.fromEntries(g.types().user0.tr); assert.ok('cz' in all || 'star' in all || 'tens' in all || 'wild' in all);
  const pub = g.typesPub().user0; assert.deepEqual(pub.tr.find(x => x[0] === 'sl'), ['sl', 'Osoba e']); assert.equal(pub.odd.id, 'Osoba e');
  const t1 = g.types().user1; assert.ok(t1.tr.some(x => x[0] === 'flat'), 'user1 dáva stále podobné čísla: ' + JSON.stringify(t1.tr)); assert.ok(!t1.tr.some(x => x[0] === 'own'), 'tichý hráč nie je svojský');
});
test('hádacie kolo: hodnotia postupne všetci, nikto dvakrát, kým sa nevystriedajú', () => {
  const g = mk(5); g.s.set.water = false; const order = [];
  for (let k = 1; k <= 11; k++) { g.s.ph = 'result'; g.s.r = k * 8 - 1; alive(g); g.next(); assert.equal(g.s.cur.rule, 'guess'); order.push(g.s.cur.guess); }
  assert.equal(new Set(order.slice(0, 5)).size, 5, 'prvých 5 rôznych: ' + order); assert.equal(new Set(order.slice(5, 10)).size, 5, 'ďalších 5 rôznych: ' + order);
  assert.ok(order.every((x, i) => i === 0 || x !== order[i - 1]), 'nikto dvakrát po sebe: ' + order);
  // nový hráč uprostred kola príde na rad tiež
  const h = mk(4); h.s.set.water = false; const o2 = [];
  for (let k = 1; k <= 2; k++) { h.s.ph = 'result'; h.s.r = k * 8 - 1; alive(h); h.next(); o2.push(h.s.cur.guess); }
  h.handle('user9', { t: 'join', name: 'Nový', av: 'vlk' }); for (let k = 3; k <= 5; k++) { h.s.ph = 'result'; h.s.r = k * 8 - 1; alive(h); h.next(); o2.push(h.s.cur.guess); }
  assert.equal(new Set(o2).size, 5, 'všetci 5 vrátane nového: ' + o2);
});
test('rozohraná hra: kto už hodnotil pred aktualizáciou, nepríde hneď znova', () => {
  const g = mk(5); g.s.set.water = false; g.s.hist = [{ id: 'p1', v: { user1: 7 }, avg: 7 }, { id: 'p2', v: { user0: 1, user1: 2, user2: 3 }, avg: 2 }, { id: 'p3', v: { user2: 5 }, avg: 5 }]; g.s.lastGuess = 'user2'; delete g.s.guessed;
  const h = new Game({ people, code: 'AAAAA', saved: JSON.parse(JSON.stringify(g.s)), now: () => 1e6, rnd: Math.random });
  assert.deepEqual(h.s.guessed.sort(), ['user1', 'user2']);
  const next = []; for (let k = 1; k <= 3; k++) { h.s.ph = 'result'; h.s.r = k * 8 - 1; for (const p of h.list) p.seen = h.now(); h.next(); next.push(h.s.cur.guess); }
  assert.deepEqual(next.sort(), ['user0', 'user3', 'user4']);
});
test('nové skupiny: influenceri, porno herci, ďalšie športy', async () => {
  const { catOf } = await import('../js/game.js');
  for (const [d, c] of [['bývalá pornoherečka a DJka', 'porn'], ['pornoherec', 'porn'], ['bývalá pornoherečka, dnes herečka', 'porn'], ['youtuber a raper', 'web'], ['tiktokerka a speváčka', 'web'], ['influencerka a moderátorka', 'web'], ['beauty influencerka', 'web'],
    ['streamerka', 'web'], ['golfistka a influencerka', 'sport'], ['plavkyňa', 'sport'], ['oštepárka', 'sport'], ['hráč amerického futbalu', 'sport'], ['automobilová pretekárka', 'sport'], ['hviezda reality show', 'tv'], ['herečka', 'act'], ['speváčka', 'music']]) assert.equal(catOf(d), c, d);
});
test('rozohraná hra: noví ľudia z databázy sa zamiešajú dopredu do balíčka', () => {
  const g = mk(3); alive(g); g.next(); const saved = JSON.parse(JSON.stringify(g.s)), seen = [...g.seen], left = saved.deck.length;
  const extra = Array.from({ length: 30 }, (_, i) => ({ id: 'novy' + i, name: 'Nový ' + i, g: i % 3 ? 'F' : 'M', r: 'world', sk: 'influencerka' }));
  const h = new Game({ people: [...people, ...extra], code: 'AAAAA', saved: JSON.parse(JSON.stringify(saved)), seen, now: () => 1e6, rnd: Math.random });
  assert.equal(h.s.deck.length, left + 30); const pos = extra.map(p => h.s.deck.indexOf(p.id)); assert.ok(pos.every(i => i >= 0 && i < 30 * 4 + 1), 'noví sú vpredu: ' + Math.max(...pos));
  assert.equal(new Set(h.s.deck).size, h.s.deck.length, 'nikto dvakrát'); assert.ok(!h.s.deck.includes(saved.cur.id));
  const k = new Game({ people: [...people, ...extra], code: 'AAAAA', saved: { ...JSON.parse(JSON.stringify(saved)), set: { ...saved.set, who: 'M' } }, seen, now: () => 1e6, rnd: Math.random });
  assert.ok(extra.filter(p => p.g === 'F').every(p => !k.s.deck.includes(p.id)), 'filter len muži platí aj pre nových');
});
