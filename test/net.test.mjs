// End to end test of js/net.js against the real public brokers. Needs only Node 22+:
//   node test/net.test.mjs
//   node test/net.test.mjs --only=emqx     same checks with a single broker
//   node test/net.test.mjs --phones=30     bigger crowd (default 12)
// Dummy data and random room codes only. Please do not loop it, the brokers are free
// community servers.
import { createHost, joinRoom, makeCode, normalizeCode, _internals } from '../js/net.js';
import mqtt from '../vendor/mqtt.esm.js';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const N = Number(process.argv.find((a) => a.startsWith('--phones='))?.slice(9)) || 12;
const ALL = _internals.BROKERS;
const BROKERS = only ? ALL.filter((b) => (b.url ?? b).includes(only)) : ALL;
if (!BROKERS.length) throw new Error('no such broker');

const t0 = Date.now();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await wait(15); }
  return !!fn();
};
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s`, ...a);
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; log(ok ? '  ok  ' : ' FAIL ', what); };
const stats = (list) => {
  const l = [...list].sort((a, b) => a - b);
  const at = (q) => l[Math.min(l.length - 1, Math.floor(l.length * q))];
  return `median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${l.at(-1)} ms (n=${l.length})`;
};
process.on('unhandledRejection', (e) => check(false, `unhandled rejection: ${e?.stack ?? e}`));
process.on('uncaughtException', (e) => check(false, `uncaught exception: ${e?.stack ?? e}`));

// A device whose network can be broken on demand, through net.js' _createWebsocket hook.
class Device {
  sockets = new Set();
  blocked = () => false;
  create = (url, protocols) => {
    if (this.blocked(url)) throw new Error('network down');
    const dev = this;
    const ws = new (class extends WebSocket {
      frozen = false;
      send(data) { if (!this.frozen) super.send(data); }
      close() { if (!this.frozen) super.close(); }
      addEventListener(type, fn, ...rest) {
        super.addEventListener(type, (e) => { if (!this.frozen) fn(e); }, ...rest);
      }
    })(url, protocols);
    this.sockets.add(ws);
    WebSocket.prototype.addEventListener.call(ws, 'close', () => dev.sockets.delete(ws));
    return ws;
  };
  cut(match = () => true) {
    this.blocked = match;
    for (const ws of this.sockets) if (match(ws.url)) ws.close();
  }
  restore() { this.blocked = () => false; }
  freeze() { for (const ws of this.sockets) ws.frozen = true; } // half-dead: looks open, passes nothing
}

function host(code, extra = {}) {
  const h = { got: [], status: null, device: new Device() };
  h.net = createHost({
    code,
    _brokers: BROKERS,
    _createWebsocket: h.device.create,
    onStatus: (s) => { h.status = s; },
    onMessage: (pid, data) => { h.got.push({ pid, data, at: Date.now() }); extra.onMessage?.(pid, data, h); },
    ...extra.hooks,
  });
  return h;
}
function phone(code, pid, hooks = {}) {
  const p = { pid, states: [], metas: [], status: null, device: new Device(), at: [] };
  p.net = joinRoom({
    code,
    pid,
    _brokers: BROKERS,
    _createWebsocket: p.device.create,
    onStatus: (s) => { p.status = s; },
    onState: (s, meta) => { p.states.push(s); p.metas.push(meta); p.at.push(Date.now()); },
    ...hooks,
  });
  return p;
}
const last = (p) => p.states.at(-1);
const allUp = (list, ms) => until(() => list.every((x) => x.status?.up === x.status?.total), ms);

function unitTests() {
  const codes = Array.from({ length: 500 }, makeCode);
  check(codes.every((c) => /^[BCDFGHJKMNPQRSTVWXZ]{5}$/.test(c)) && new Set(codes).size > 495, 'makeCode');
  const c = codes[0];
  check(normalizeCode(` ${c.slice(0, 2).toLowerCase()}-${c.slice(2)} `) === c
    && ['', null, undefined, 'BCDF', 'BCDFGH', 'BCDFO', 'BCDF1', {}].every((x) => normalizeCode(x) === ''), 'normalizeCode');
  check(!_internals.topicBase(c).includes(c), 'topic does not contain the code');
}

async function crowd() {
  const code = makeCode();
  const h = host(code);
  h.net.setState({ round: 0 });
  const phones = Array.from({ length: N }, (_, i) => phone(code, `p${i}`));
  check(await until(() => phones.every((p) => last(p)?.round === 0), 10000), `crowd: ${N} phones joined and got the state`);
  await allUp([h, ...phones], 8000);
  log('       brokers up:', h.status.up, 'phones:', phones.map((p) => p.status.up).join(''));

  const acks = await Promise.all(phones.flatMap((p) => [1, 2, 3, 4, 5].map((k) => p.net.send({ k, at: Date.now() }))));
  await wait(2500); // room for stray copies
  check(acks.every((a) => a === true), `crowd: all ${N * 5} sends acknowledged`);
  check(h.got.length === N * 5, `crowd: host got each message exactly once (${h.got.length}/${N * 5})`);
  check(phones.every((p) => h.got.filter((m) => m.pid === p.pid).map((m) => m.data.k).join('') === '12345'), 'crowd: in order for every phone');

  // One tap at a time, like real votes.
  h.got.length = 0;
  for (let i = 0; i < 4; i++) {
    for (const p of phones) { p.net.send({ i, at: Date.now() }); await wait(420 / N); }
  }
  await until(() => h.got.length === N * 4);
  check(h.got.length === N * 4, `crowd: single votes arrived once (${h.got.length}/${N * 4})`);
  log('       LATENCY phone->host:', stats(h.got.map((m) => m.at - m.data.at)));

  const down = [];
  for (let i = 1; i <= 12; i++) {
    const sentAt = Date.now();
    h.net.setState({ round: i, players: Array.from({ length: 30 }, (_, k) => ({ id: k, name: `player ${k}`, score: i * k })) });
    await until(() => phones.every((p) => last(p).round === i), 5000);
    for (const p of phones) if (last(p).round === i) down.push(p.at.at(-1) - sentAt);
    await wait(150);
  }
  check(down.length === N * 12, 'crowd: every spaced state reached every phone');
  log('       LATENCY host->phone:', stats(down));

  for (const p of phones) { p.states.length = 0; }
  for (let i = 100; i <= 200; i++) { h.net.setState({ round: i }); await wait(10); }
  check(await until(() => phones.every((p) => last(p)?.round === 200), 5000), 'crowd: all phones converge to the last of 101 rapid states');
  check(phones.every((p) => p.states.every((s, i) => !i || s.round > p.states[i - 1].round)), 'crowd: states only ever move forward');
  check(Math.max(...phones.map((p) => p.states.length)) <= 14, `crowd: rapid states were coalesced (${phones[0].states.length} delivered)`);

  const joinAt = Date.now();
  const late = phone(code, 'late');
  check(await until(() => last(late)?.round === 200, 3000), `late joiner has the state after ${Date.now() - joinAt} ms`);
  check(late.metas[0]?.ageMs >= 0 && late.metas[0]?.ageMs < 6000, `late joiner: state age ${late.metas[0]?.ageMs} ms`);
  await until(() => late.status.hostAlive, 5000);

  const n = phones[0].states.length;
  await wait(4000);
  check(phones[0].states.length === n && phones[0].status.hostAlive, 'heartbeats do not call onState, host is alive');

  const big = { big: Array.from({ length: 520 }, (_, i) => `entry ${i} ${Math.random().toString(36).repeat(4)}`.slice(0, 58)) };
  const bigAt = Date.now();
  h.net.setState(big);
  check(await until(() => phones.every((p) => last(p).big?.length === 520), 6000), `big state of ${(JSON.stringify(big).length / 1024).toFixed(1)} KB reached everybody in ${Date.now() - bigAt} ms`);

  h.net.close();
  await wait(700);
  const ghost = phone(code, 'ghost');
  await until(() => ghost.status?.online, 8000);
  await wait(1200);
  check(ghost.states.length === 0, 'closed host leaves no retained state behind');
  for (const p of [...phones, late, ghost]) p.net.close();
}

async function trouble() {
  const code = makeCode();
  const h = host(code);
  h.net.setState({ v: 1 });
  const phones = Array.from({ length: 3 }, (_, i) => phone(code, `t${i}`));
  await allUp([h, ...phones], 12000);

  if (!only) {
    const victim = ALL[0];
    for (const x of [h, ...phones]) x.device.cut((url) => url.startsWith(victim));
    await until(() => h.status.up === ALL.length - 1, 3000);
    h.got.length = 0;
    h.net.setState({ v: 2 });
    const ok = await Promise.all(phones.map((p) => p.net.send('during outage')));
    check(ok.every(Boolean) && h.got.length === 3 && await until(() => phones.every((p) => last(p).v === 2), 4000), 'one broker killed mid-game: votes and states still flow');
    for (const x of [h, ...phones]) x.device.restore();
    check(await allUp([h, ...phones], 25000), 'the killed broker is picked up again by itself');
  }

  const [p] = phones;
  p.device.cut();
  await until(() => p.status.online === false, 3000);
  check(p.status.online === false, 'phone notices it is offline');
  h.got.length = 0;
  const queued = p.net.send('from offline');
  h.net.setState({ v: 3 });
  await wait(2500);
  check(h.got.length === 0, 'nothing arrives while offline');
  p.device.restore();
  check(await queued === true, 'queued message acknowledged after coming back');
  check(await until(() => last(p).v === 3, 4000), 'phone catches up with the state it missed');
  await wait(2000);
  check(h.got.length === 1, `queued message arrived exactly once (${h.got.length})`);

  await allUp([p], 10000);
  p.device.freeze();
  const frozenAt = Date.now();
  h.net.setState({ v: 4 });
  check(await until(() => last(p).v === 4, 25000), `half-dead sockets replaced, state after ${((Date.now() - frozenAt) / 1000).toFixed(1)} s`);

  // The TV page is reloaded without a clean close: same code, new session, counting from 1 again.
  h.device.cut();
  await wait(300);
  const h2 = host(code);
  h2.net.setState({ v: 'restarted' });
  check(await until(() => phones.every((x) => last(x).v === 'restarted'), 8000), 'restarted host accepted by all phones');
  check(await phones[1].net.send('to the new host') === true && h2.got.length === 1, 'restarted host receives and acknowledges');

  h2.device.cut();
  const goneAt = Date.now();
  check(await until(() => phones.every((x) => !x.status.hostAlive), 14000), `hostAlive turns false ${((Date.now() - goneAt) / 1000).toFixed(1)} s after the TV is gone`);
  h.net.close(); h2.net.close();
  for (const x of phones) x.net.close();
}

// iOS kills the sockets of a page in the background, sometimes without telling it.
async function waking() {
  const code = makeCode();
  const h = host(code);
  h.net.setState({ w: 1 });
  const doc = globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const p = phone(code, 'sleeper');
  delete globalThis.document;
  await until(() => last(p)?.w === 1);
  await allUp([p], 8000);
  p.device.freeze();
  h.net.setState({ w: 2 });
  await wait(1000);
  doc.dispatchEvent(new Event('visibilitychange'));
  const at = Date.now();
  check(await until(() => last(p).w === 2, 6000), `phone woken up with dead sockets has the state after ${((Date.now() - at) / 1000).toFixed(1)} s`);
  h.net.close(); p.net.close();
}

async function badBrokers() {
  const code = makeCode();
  const _brokers = ['wss://10.255.255.1:9999/hangs-forever', 'wss://nowhere.invalid/mqtt', 'not a url', BROKERS.at(-1)];
  const h = host(code, { hooks: { _brokers } });
  h.net.setState({ ok: 1 });
  const p = phone(code, 'x', { _brokers });
  check(await until(() => last(p)?.ok === 1, 10000), 'works with a hanging, a missing and a malformed broker URL');
  check(await p.net.send('hi') === true && h.got.length === 1 && p.status.up === 1 && p.status.total === 4, 'and phones can still vote');
  h.net.close(); p.net.close();
}

async function strangers() {
  const code = makeCode();
  const h = host(code);
  h.net.setState({ s: 1 });
  const p = phone(code, 'good');
  await until(() => last(p)?.s === 1);
  const b = BROKERS[0];
  const c = mqtt.connect(b.url ?? b, { clientId: `x${Math.random().toString(36).slice(2)}`, username: b.username, password: b.password, forceNativeWebSocket: true, reconnectPeriod: 0 });
  c.on('error', () => {});
  await until(() => c.connected, 10000);
  const base = _internals.topicBase(code);
  const enc = (o) => Buffer.concat([Buffer.from([0]), Buffer.from(typeof o === 'string' ? o : JSON.stringify(o))]);
  const junk = [Buffer.from([1]), Buffer.from('hello'), Buffer.alloc(200, 1), Buffer.alloc(70000, 7), enc('{'), enc('null'), enc('[]'), enc('5'),
    enc({ e: -1, n: 'x' }), enc({ e: 1e15, n: 5, s: 1 }), enc({ p: 'evil', i: '__proto__', q: [[1, 1]] }), enc({ p: 'evil', i: 'aaaaaaaaaaaa', q: 'x' }), enc({ p: 5, i: 'aaaaaaaaaaaa', q: [[1, 1]] }), enc({ p: 'evil', i: 'aaaaaaaaaaaa', q: [null, 3, [], ['a', 1], [-1, 1], [1.5, 1]] })];
  for (const j of junk) for (const t of ['u', 'd']) { c.publish(`${base}/${t}`, j, { qos: 1 }); await wait(110); }
  await wait(500);
  h.net.setState({ s: 2 });
  check(await p.net.send('fine') === true && await until(() => last(p).s === 2, 5000) && h.got.length === 1, 'garbage and strangers on the topic change nothing');
  c.end(true);

  // Phone without WebCrypto (http:// on the LAN) next to one that has it.
  const plain = phone(code, 'plain', { _plain: true });
  check(await until(() => last(plain)?.s === 2, 6000) && await plain.net.send('x') === true && await p.net.send('y') === true, 'plain fallback works, encrypted phone keeps working');
  h.net.close(); p.net.close(); plain.net.close();
}

async function givingUp() {
  const p = phone(makeCode(), 'lonely');
  await until(() => p.status?.online, 10000);
  const at = Date.now();
  const res = await p.net.send('anybody there?');
  const s = (Date.now() - at) / 1000;
  check(res === false && s > 18 && s < 24 && p.status.hostAlive === false, `send without a host resolves false after ${s.toFixed(1)} s`);
  p.net.close();
  check(await p.net.send('closed') === false, 'send after close resolves false');
}

log('brokers:', BROKERS.map((b) => b.url ?? b).join('  '));
unitTests();
await crowd(); // alone, so the latency numbers are clean
await Promise.all([trouble(), waking(), badBrokers(), strangers(), givingUp()]);
log(failed ? `${failed} CHECK(S) FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
