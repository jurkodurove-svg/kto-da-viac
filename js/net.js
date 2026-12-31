// Realtime layer: one TV (host, authoritative) and up to ~30 phones, talking
// through several free public MQTT brokers at the same time. Every message goes
// to every connected broker and receivers drop the copies, so any broker can die
// mid-party without anybody noticing.
//
//   phone -> TV   topic .../u   the phone's whole unacknowledged queue, resent until acked
//   TV -> phone   topic .../d   full state (retained) or a tiny beat, both carry acks
//
// PRIVACY, honestly: brokers let anyone read every topic. Payloads are AES-GCM
// encrypted with a key made from the 5 letter room code, and the topic is a hash
// of that code. That stops casual snooping, but there are only ~2.5 million codes,
// so anyone who bothers can brute force one in no time. Treat it as frosted glass,
// not as a safe: nicknames and votes are fine, nothing really private is.

import mqtt from '../vendor/mqtt.esm.js?v=20261231l';

// All three need no signup. shiftr publishes public/public as its open guest login
// (it is not a secret) and runs on port 443, which gets through strict firewalls.
// EMQX silently drops anything above ~10 messages/s per client and does not deliver
// retained messages, so nothing below relies on retention or bursts.
const BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  { url: 'wss://public.cloud.shiftr.io', username: 'public', password: 'public' },
  'wss://broker.emqx.io:8084/mqtt',
];

const FLUSH_MS = 130;           // host sends at most ~7.7 messages/s per broker, all kinds together
const BEAT_MS = 3000;           // heartbeat period
const DEAD_MS = 9000;           // no heartbeat for this long = TV is gone
const RETRY_MS = 1200;          // phone resends its unacked queue this often
const GIVE_UP_MS = 20000;       // of connected time, per message
const GIVE_UP_HARD_MS = 90000;  // of any time, per message
const MAX_DOWN = 64 * 1024;     // largest TV -> phone packet
const MAX_UP = 16 * 1024;       // largest phone -> TV packet
const MAX_MSG = 4 * 1024;       // largest single phone message
const MAX_QUEUE = 100;

// ---------- room codes ----------

// No vowels (Y counts as one in Slovak), no L and no digits: nothing to misread,
// no words, and no switching of the phone keyboard.
const ALPHABET = 'BCDFGHJKMNPQRSTVWXZ';
const CODE_LEN = 5;

function randomFrom(alphabet, length) {
  const limit = 256 - (256 % alphabet.length); // reject the tail, keeps it uniform
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && out.length < length) out += alphabet[b % alphabet.length];
    }
  }
  return out;
}
const randomId = (n) => randomFrom('abcdefghijklmnopqrstuvwxyz0123456789', n);

export function makeCode() {
  return randomFrom(ALPHABET, CODE_LEN);
}

export function normalizeCode(str) {
  const code = String(str ?? '').toUpperCase().replace(/[\s\-\u2010-\u2015_]/g, '');
  return code.length === CODE_LEN && [...code].every((c) => ALPHABET.includes(c)) ? code : '';
}

// ---------- topic, key, envelope ----------

// Plain JS (cyrb53) because crypto.subtle is missing on http:// LAN addresses and
// both sides must land on the same topic. It hides the code from view, no more.
function hash53(str, seed) {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
}
const topicBase = (code) => `kdv1/${hash53(`kdv1:${code}`, 1)}${hash53(`kdv1:${code}`, 2)}`;

const PLAIN = 0;
const SEALED = 1;
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

// First byte: 0 = plain JSON, 1 = 12 byte IV + AES-GCM. The direction ('u' or 'd')
// is authenticated too, so a packet cannot be replayed on the other topic.
function makeBox(code, forcePlain) {
  const subtle = forcePlain ? null : globalThis.crypto?.subtle;
  // On the real https site everybody can encrypt, so a plain packet is a stranger's.
  const acceptPlain = globalThis.location?.protocol !== 'https:';
  const key = subtle
    ? subtle.digest('SHA-256', utf8.encode(`kdv1:key:${code}`))
      .then((raw) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']))
    : null;

  return {
    async seal(json, dir, plain) {
      const body = utf8.encode(json);
      if (!key || plain) {
        const out = new Uint8Array(1 + body.length);
        out[0] = PLAIN;
        out.set(body, 1);
        return out;
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: utf8.encode(dir) }, await key, body));
      const out = new Uint8Array(13 + data.length);
      out[0] = SEALED;
      out.set(iv, 1);
      out.set(data, 13);
      return out;
    },
    // Returns { obj, plain } or null. Never throws, whatever strangers send.
    async open(bytes, dir) {
      try {
        let text;
        if (bytes[0] === SEALED && key && bytes.length > 29) {
          text = fromUtf8.decode(await subtle.decrypt(
            { name: 'AES-GCM', iv: bytes.slice(1, 13), additionalData: utf8.encode(dir) },
            await key, bytes.slice(13)));
        } else if (bytes[0] === PLAIN && acceptPlain) {
          text = fromUtf8.decode(bytes.subarray(1));
        } else return null;
        const obj = JSON.parse(text);
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? { obj, plain: bytes[0] === PLAIN } : null;
      } catch {
        return null;
      }
    },
  };
}

// ---------- one connection to one broker ----------

// Reconnecting is done here with a fresh MQTT.js client per attempt instead of
// MQTT.js' own timer: no stale queues, and we can kill a hung or half-dead socket
// and start over the moment the phone wakes up.
class Link {
  constructor(broker, net) {
    Object.assign(this, typeof broker === 'string' ? { url: broker } : broker);
    this.net = net;
    this.up = false;
    this.fails = 0;
    this.lastRx = 0;
    this.connect();
  }

  connect() {
    this.kill();
    if (this.net.closed) return;
    this.startedAt = Date.now();
    this.inflight = 0;
    let client;
    try {
      client = mqtt.connect(this.url, {
        clientId: `kd${randomId(16)}`,
        username: this.username,
        password: this.password,
        clean: true,
        keepalive: 60, // only for the broker's sake, watch() below is much faster
        reconnectPeriod: 0,
        connectTimeout: 10000,
        protocolVersion: 4,
        queueQoSZero: false,
        resubscribe: false,
        forceNativeWebSocket: true,
        timerVariant: 'native',
        ...(this.net.will && { will: this.net.will }),
        ...(this.net.createSocket && { createWebsocket: this.net.createSocket }),
      });
    } catch {
      this.down();
      return;
    }
    this.client = client;
    const mine = (fn) => (...args) => { if (this.client === client) fn(...args); };
    client.on('error', mine(() => this.down()));
    client.on('close', mine(() => this.down()));
    client.on('packetreceive', mine(() => { this.lastRx = Date.now(); }));
    client.on('message', mine((topic, payload, packet) => {
      if (topic === this.net.subTopic && payload.length > 1 && payload.length <= this.net.maxIn) {
        this.net.onPacket(payload, !!packet.retain, this);
      }
    }));
    client.on('connect', mine(() => {
      client.subscribe(this.net.subTopic, { qos: this.net.subQos }, mine((err, granted) => {
        if (err || !(granted?.[0]?.qos <= 2)) return this.down();
        this.up = true;
        this.upAt = this.lastRx = Date.now();
        this.net.onLink(this);
      }));
    }));
    // A URL that hangs forever must not keep this link busy.
    this.guard = setTimeout(mine(() => { if (!this.up) this.down(); }), 12000);
  }

  kill() {
    clearTimeout(this.timer);
    clearTimeout(this.guard);
    this.timer = null;
    this.probeAt = 0;
    const { client } = this;
    this.client = null;
    if (client) {
      client.removeAllListeners();
      client.on('error', () => {});
      try { client.end(true); } catch { /* already gone */ }
    }
  }

  down() {
    const wasUp = this.up;
    this.kill();
    this.up = false;
    if (this.net.closed) return;
    if (wasUp && Date.now() - this.upAt > 10000) this.fails = 0;
    const wait = Math.min(20000, 500 * 2 ** this.fails) * (0.7 + Math.random() * 0.6);
    this.fails = Math.min(this.fails + 1, 6);
    this.timer = setTimeout(() => this.connect(), wait);
    if (wasUp) this.net.onLink(this);
  }

  // The page woke up or the network changed: do not trust anything.
  wake() {
    if (this.up) this.probe(2000);
    else if (this.timer || Date.now() - this.startedAt > 3000) {
      this.fails = 0;
      this.connect();
    }
  }

  // Ask the broker for any sign of life; a silent socket gets replaced.
  probe(timeout) {
    if (!this.up || this.probeAt) return;
    this.probeAt = Date.now();
    this.probeTimeout = timeout;
    this.publish(this.net.probeTopic, 'p', { qos: 1 });
  }

  watch(now) {
    if (!this.up) return;
    if (this.probeAt) {
      if (this.lastRx >= this.probeAt) this.probeAt = 0;
      else if (now - this.probeAt > this.probeTimeout) {
        this.fails = 0;
        this.up = false;
        this.connect();
        this.net.onLink(this);
      }
    } else if (now - this.lastRx > 7000) this.probe(3000); // phones hear a beat every 3 s
  }

  publish(topic, payload, opts, done = () => {}) {
    const { client } = this;
    try {
      client.publish(topic, payload, opts, (err) => { if (this.client === client) done(err); });
    } catch { /* the close handler deals with it */ }
  }
}

// ---------- shared by both sides ----------

class Net {
  constructor({ code, dir, onStatus, tickMs, _brokers, _plain, _createWebsocket }) {
    const room = normalizeCode(code);
    if (!room) throw new TypeError('net: invalid room code');
    const base = topicBase(room);
    this.pubTopic = `${base}/${dir.out}`;
    this.subTopic = `${base}/${dir.in}`;
    this.probeTopic = `${base}/p`;
    this.dir = dir;
    this.subQos = dir.in === 'u' ? 1 : 0;
    this.maxIn = dir.in === 'u' ? MAX_UP : MAX_DOWN;
    this.will = dir.out === 'd' ? { topic: this.pubTopic, payload: '', qos: 0, retain: true } : null;
    this.createSocket = _createWebsocket;
    this.box = makeBox(room, _plain);
    this.onStatus = onStatus;
    this.closed = false;
    this.links = [];
    this.tickMs = tickMs;
    this.brokers = _brokers || BROKERS;
  }

  start(handlers) {
    this.handlers = handlers;
    this.links = this.brokers.map((b) => new Link(b, this));
    this.lastTick = Date.now();
    this.ticker = setInterval(() => this.tick(), this.tickMs);
    this.wake = () => {
      if (this.closed || globalThis.document?.visibilityState === 'hidden') return;
      for (const link of this.links) link.wake();
      this.handlers.wake?.();
    };
    globalThis.document?.addEventListener?.('visibilitychange', this.wake);
    globalThis.window?.addEventListener?.('online', this.wake);
    globalThis.window?.addEventListener?.('pageshow', this.wake);
    queueMicrotask(() => this.status());
  }

  tick() {
    const now = Date.now();
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 5000) this.wake(); // timers were frozen, so the sockets probably died too
    for (const link of this.links) link.watch(now);
    this.handlers.tick(now, Math.min(gap, 1000));
  }

  get live() {
    return this.links.filter((l) => l.up);
  }

  onLink(link) {
    if (this.closed) return;
    this.handlers.link(link);
    this.status();
  }

  async onPacket(bytes, retained, link) {
    const got = await this.box.open(bytes, this.dir.in);
    if (got && !this.closed) this.handlers.packet(got.obj, { retained, link, plain: got.plain });
  }

  status() {
    if (this.closed) return;
    const up = this.live.length;
    const s = { online: up > 0, up, total: this.links.length, ...this.handlers.status?.() };
    const sig = JSON.stringify(s);
    if (sig === this.statusSig) return;
    this.statusSig = sig;
    safely(this.onStatus, s);
  }

  close(delay = 0) {
    this.closed = true;
    clearInterval(this.ticker);
    globalThis.document?.removeEventListener?.('visibilitychange', this.wake);
    globalThis.window?.removeEventListener?.('online', this.wake);
    globalThis.window?.removeEventListener?.('pageshow', this.wake);
    setTimeout(() => this.links.forEach((l) => l.kill()), delay);
  }
}

// A bug in the game's callback must not take the connection down with it.
function safely(fn, ...args) {
  try { fn?.(...args); } catch (err) { console.error('net: callback failed', err); }
}

const isCount = (x) => Number.isSafeInteger(x) && x >= 0;

// For test/net.test.mjs only.
export const _internals = { BROKERS, topicBase };

// ---------- TV ----------

export function createHost({ code, onMessage, onStatus, ...hooks }) {
  const net = new Net({ code, onStatus, tickMs: 500, dir: { in: 'u', out: 'd' }, ...hooks });
  const epoch = Date.now(); // a reloaded TV page gets a higher one and takes over
  const sessions = new Map(); // phone page session -> { last, ackAt }
  let stateJson;
  let stateAt = 0;
  let seq = 0;
  let stateDirty = false;
  let ackDirty = false;
  let plainOut = false;
  let beatAt = 0;
  let turn = 0;
  let flushAt = 0;
  let flushTimer = null;
  let flushing = false;

  function schedule() {
    if (flushTimer || flushing || net.closed) return;
    // The short minimum lets a vote's ack ride along with the state it causes.
    flushTimer = setTimeout(flush, Math.max(12, flushAt + FLUSH_MS - Date.now()));
  }

  // The only place that publishes, which is what keeps us under the brokers' rate limits.
  async function flush() {
    flushTimer = null;
    const links = net.live;
    if (!links.length || net.closed) return; // the next link that comes up asks for everything
    flushing = true;
    const now = (flushAt = Date.now());

    let beat = false;
    if (now - beatAt >= BEAT_MS - 100) {
      // Heartbeat: the full state goes to one broker in turn, the others get a tiny
      // beat with the current seq. A phone that is behind asks for the full state,
      // so everybody still catches up and phones save two thirds of the data.
      beat = true;
      beatAt = now;
      links[turn++ % links.length].wantFull = true;
    }
    if (stateDirty) for (const l of links) l.wantFull = true;
    const light = beat || ackDirty;
    stateDirty = ackDirty = false;

    const acks = {};
    for (const [sid, s] of sessions) if (now - s.ackAt < 2500) acks[sid] = s.last;
    const head = JSON.stringify({ e: epoch, n: seq, s: now, t: stateAt, a: acks });
    const hasState = stateJson !== undefined;
    const full = [];
    const small = [];
    for (const l of links) {
      // Slow uplink: do not pile up old states, wait and send the newest one.
      if (l.wantFull && hasState && l.inflight < 3) full.push(l);
      else if (light) small.push(l);
    }
    try {
      if (full.length) {
        const packet = await net.box.seal(`${head.slice(0, -1)},"d":${stateJson}}`, 'd', plainOut);
        for (const l of full) {
          if (!l.up || net.closed) continue; // close() may have cleared the state meanwhile
          l.wantFull = false;
          l.inflight++;
          l.sentAt = now;
          l.publish(net.pubTopic, packet, { qos: 1, retain: true }, () => {
            l.inflight = Math.max(0, l.inflight - 1);
            if (l.wantFull) schedule();
          });
        }
      }
      if (small.length) {
        const packet = await net.box.seal(head, 'd', plainOut);
        for (const l of small) if (l.up && !net.closed) l.publish(net.pubTopic, packet, { qos: 0 });
      }
    } catch (err) {
      console.error('net: publish failed', err);
    }
    flushing = false;
    if (stateDirty || ackDirty || net.live.some((l) => l.wantFull && hasState && l.inflight < 3)) schedule();
  }

  function packet(m, { link, plain }) {
    if (typeof m.p !== 'string' || !m.p || m.p.length > 64) return;
    if (typeof m.i !== 'string' || !/^[a-z0-9]{8,24}$/.test(m.i)) return;
    // Someone without WebCrypto (a phone on http://192.168...) cannot read sealed
    // packets. Never happens on https, where box.open() refuses plain ones.
    if (plain && !plainOut) { plainOut = true; stateDirty = true; schedule(); }
    if (m.h) { link.wantFull = true; if (stateJson === undefined) ackDirty = true; schedule(); }
    if (!Array.isArray(m.q) || !m.q.length || m.q.length > MAX_QUEUE) return;

    const now = Date.now();
    let s = sessions.get(m.i);
    if (!s) {
      if (sessions.size >= 3000) sessions.delete(sessions.keys().next().value);
      sessions.set(m.i, (s = { last: 0, ackAt: 0 }));
    }
    // Each packet holds everything the phone still has unacked, oldest first. So
    // "newer than the last one" is exactly once and in order, over any number of
    // brokers and retries.
    let fresh = false;
    for (const item of m.q) {
      if (!Array.isArray(item) || !isCount(item[0]) || item[0] <= s.last) continue;
      s.last = item[0];
      fresh = true;
      safely(onMessage, m.p, item[1]);
    }
    if (fresh || now - s.ackAt > 800) { // old copy again: our ack got lost
      s.ackAt = now;
      ackDirty = true;
      schedule();
    }
  }

  net.start({
    packet,
    link(l) {
      if (l.up) { l.wantFull = true; beatAt = 0; schedule(); }
    },
    tick(now) {
      for (const l of net.live) if (l.inflight && now - l.sentAt > 4000) l.inflight = 0;
      if (now - beatAt >= BEAT_MS - 100) schedule();
    },
    wake() { beatAt = 0; schedule(); },
  });

  return {
    setState(obj) {
      const json = JSON.stringify(obj);
      if (json === undefined || json === stateJson || net.closed) return;
      if (json.length > MAX_DOWN - 6000 || utf8.encode(json).length > MAX_DOWN - 6000) {
        console.error(`net: state too big (${json.length} characters), not sent`);
        return;
      }
      stateJson = json;
      stateAt = Date.now();
      seq++;
      stateDirty = true;
      schedule();
    },
    close() {
      if (net.closed) return;
      clearTimeout(flushTimer);
      for (const l of net.live) l.publish(net.pubTopic, '', { qos: 1, retain: true });
      net.close(600); // leave a moment for the retained state to be cleared
    },
  };
}

// ---------- phone ----------

export function joinRoom({ code, pid, onState, onStatus, ...hooks }) {
  if (typeof pid !== 'string' || !pid || pid.length > 64) throw new TypeError('net: pid must be a string of 1-64 characters');
  const net = new Net({ code, onStatus, tickMs: 400, dir: { in: 'd', out: 'u' }, ...hooks });
  const sid = randomId(12);
  let queue = []; // { c, json, done, onlineMs, at }
  let counter = 0;
  let epoch = 0;
  let seq = -1;
  let behind = false;
  let liveAt = 0;       // last live packet from the TV
  let sentStamp = 0;    // its TV timestamp
  let clockOffset = null; // phone clock minus TV clock, including the fastest trip seen
  let hostAlive = false;
  let helloAt = 0;
  const born = Date.now();
  let pumpAt = 0;
  let pumpTimer = null;

  async function send(links, hello) {
    if (!links.length) return;
    let size = 0;
    const items = [];
    for (const m of queue) {
      size += m.json.length * 3; // worst case in UTF-8
      if (items.length && size > MAX_UP - 1000) break;
      items.push(`[${m.c},${m.json}]`);
    }
    const head = JSON.stringify({ p: pid, i: sid, ...(hello && { h: 1 }) });
    try {
      const packet = await net.box.seal(`${head.slice(0, -1)},"q":[${items}]}`, 'u');
      for (const l of links) if (l.up) l.publish(net.pubTopic, packet, { qos: 1 });
    } catch (err) {
      console.error('net: publish failed', err);
    }
  }

  function pump() {
    pumpTimer = null;
    if (!queue.length || net.closed) return;
    pumpAt = Date.now();
    send(net.live, false);
  }
  function schedulePump() {
    pumpTimer ??= setTimeout(pump, Math.max(5, pumpAt + FLUSH_MS - Date.now()));
  }
  function hello(links) {
    helloAt = Date.now();
    send(links, true);
  }

  function packet(m, { retained }) {
    if (!isCount(m.e) || !isCount(m.n) || !isCount(m.s) || !isCount(m.t)) return;
    const now = Date.now();
    if (m.e !== epoch) {
      // A newer TV session wins. An "older" one (another TV whose clock is behind) has
      // to be live while the current one is quiet. Leftovers never replace a live TV.
      if (retained ? m.e < epoch || now - liveAt < DEAD_MS : m.e < epoch && now - liveAt < 4500) return;
      epoch = m.e;
      seq = -1;
      sentStamp = 0;
      clockOffset = null;
    }

    if (!retained && m.s >= sentStamp) {
      sentStamp = m.s;
      liveAt = now;
      const offset = now - m.s;
      clockOffset = clockOffset === null ? offset : Math.min(clockOffset + 2, offset);
    }

    const acked = m.a && typeof m.a === 'object' ? m.a[sid] : 0;
    if (isCount(acked) && queue.length && queue[0].c <= acked) {
      const done = queue.filter((q) => q.c <= acked);
      queue = queue.filter((q) => q.c > acked);
      for (const q of done) q.done(true);
    }

    if (m.n > seq) {
      if (m.d !== undefined) {
        seq = m.n;
        behind = false;
        const ageMs = Math.max(0, now - m.t - (clockOffset ?? 0));
        safely(onState, m.d, { ageMs });
      } else if (m.n > 0) behind = true; // a beat told us about a state we never got
    }
    checkHost(now);
  }

  function checkHost(now) {
    const alive = liveAt > 0 && now - liveAt < DEAD_MS;
    if (alive !== hostAlive) { hostAlive = alive; net.status(); }
  }

  function tick(now, step) {
    checkHost(now);
    const online = net.live.length > 0;
    const lost = [];
    for (const m of queue) {
      if (online) m.onlineMs += step;
      if (m.onlineMs >= GIVE_UP_MS || now - m.at >= GIVE_UP_HARD_MS) lost.push(m);
    }
    if (lost.length) {
      queue = queue.filter((m) => !lost.includes(m));
      for (const m of lost) m.done(false);
    }
    if (!online) return;
    if (queue.length && now - pumpAt >= RETRY_MS) schedulePump();
    if (behind || !hostAlive) {
      const every = behind ? 800 : now - born < 60000 ? 2000 : 5000;
      if (now - helloAt >= every) hello(net.live);
    }
  }

  net.start({
    packet,
    tick,
    status: () => ({ hostAlive }),
    link(l) {
      if (!l.up) return;
      // Doubles as the resend of whatever was queued while offline.
      if (queue.length || seq < 0 || Date.now() - liveAt > 2000) hello([l]);
    },
    wake() {
      helloAt = 0;
      // We slept, not the TV: 4 s to reconnect before the player reads "TV is gone".
      if (hostAlive) liveAt = Math.max(liveAt, Date.now() - DEAD_MS + 4000);
    },
  });

  return {
    send(obj) {
      return new Promise((resolve) => {
        let json;
        try { json = JSON.stringify(obj); } catch { /* circular */ }
        if (net.closed || json === undefined || json.length > MAX_MSG || queue.length >= MAX_QUEUE) {
          if (!net.closed) console.error('net: message not sendable (empty, too big or queue full)');
          resolve(false);
          return;
        }
        queue.push({ c: ++counter, json, done: resolve, onlineMs: 0, at: Date.now() });
        schedulePump();
      });
    },
    close() {
      if (net.closed) return;
      clearTimeout(pumpTimer);
      net.close();
      for (const m of queue) m.done(false);
      queue = [];
    },
  };
}
