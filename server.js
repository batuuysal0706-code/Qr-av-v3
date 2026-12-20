const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ADMIN = process.env.ADMIN || '1234';
const TOTAL = 10;
const FILE = path.join(__dirname, 'found.json');

const ZONES = [
  { id: 'block_a', name: 'A Blok', points: '623,74 795,131 789,200 686,349 594,406 498,300 572,240' },
  { id: 'block_b', name: 'B Blok', points: '440,589 583,594 594,720 509,926 364,857 425,732' },
  { id: 'block_c', name: 'C Blok', points: '303,1115 457,1109 469,1246 400,1452 265,1389 300,1292' },
  { id: 'pool',    name: 'Havuz',  points: '640,915 743,686 817,697 846,800 846,1120 789,1206 720,1143' },
  { id: 'park',    name: 'Park',   points: '509,1029 640,1155 743,1258 846,1303 897,1383 897,1595 640,1583 492,1520 480,1246' }
];

const TEAMS = {
  red:  { id: 'red',  name: 'Kırmızı Takım', color: '#ef4444' },
  blue: { id: 'blue', name: 'Mavi Takım',    color: '#3b82f6' }
};

const DEFAULT_CARD_ZONES = {
  1: 'block_a', 2: 'block_a', 3: 'block_b', 4: 'block_b', 5: 'block_c',
  6: 'block_c', 7: 'park',    8: 'park',    9: 'pool',    10: 'pool'
};

let state = {
  found: {},
  history: [],
  cardZones: { ...DEFAULT_CARD_ZONES },
  cardHints: {},
  timer: { durationSec: null, endsAt: null }
};

try {
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (saved && typeof saved === 'object') {
    state.found = saved.found || {};
    state.history = Array.isArray(saved.history) ? saved.history : [];
    state.cardZones = { ...DEFAULT_CARD_ZONES, ...(saved.cardZones || {}) };
    state.cardHints = saved.cardHints || {};
    state.timer = saved.timer || { durationSec: null, endsAt: null };
  }
} catch (e) {}

const save = () => {
  try { fs.writeFileSync(FILE, JSON.stringify(state)); } catch (e) {}
};

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 1e5) req.destroy(); });
  req.on('end', () => {
    try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); }
  });
});

const isTimerExpired = () => Boolean(state.timer.endsAt && Date.now() >= state.timer.endsAt);
const cleanName = (v) => String(v || '').trim().slice(0, 24) || 'Anonim';
const cleanTeam = (v) => (v === 'blue' ? 'blue' : 'red');

const computeStats = () => {
  const teamScores = { red: 0, blue: 0 };
  const playerMap = new Map();
  for (let n = 1; n <= TOTAL; n++) {
    const entry = state.found[n];
    if (!entry) continue;
    const team = cleanTeam(entry.team);
    const player = cleanName(entry.player);
    teamScores[team] += 1;
    const key = `${team}:${player.toLowerCase()}`;
    const cur = playerMap.get(key) || { player, team, count: 0 };
    cur.count += 1;
    playerMap.set(key, cur);
  }
  const leaderboard = Array.from(playerMap.values()).sort((a, b) => b.count - a.count);
  return { teamScores, leaderboard };
};

const pages = { '/': 'index.html', '/qr': 'qr.html' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  let m;

  if (req.method === 'GET' && u.pathname === '/api/status') {
    const now = Date.now();
    const remainingSec = state.timer.endsAt
      ? Math.max(0, Math.ceil((state.timer.endsAt - now) / 1000))
      : 0;
    const zoneCards = {};
    for (const z of ZONES) zoneCards[z.id] = [];
    for (let n = 1; n <= TOTAL; n++) {
      if (!state.found[n]) {
        const zId = state.cardZones[n];
        if (zoneCards[zId]) zoneCards[zId].push(n);
      }
    }
    const { teamScores, leaderboard } = computeStats();
    return send(res, 200, {
      total: TOTAL, found: state.found,
      history: state.history.slice(-20).reverse(),
      teams: TEAMS, teamScores, leaderboard,
      zones: ZONES, zoneCards, cardZones: state.cardZones, cardHints: state.cardHints,
      timer: { durationSec: state.timer.durationSec, endsAt: state.timer.endsAt, remainingSec, expired: isTimerExpired() }
    });
  }

  if (req.method === 'POST' && u.pathname === '/api/timer') {
    const body = await readBody(req);
    const key = u.searchParams.get('key') || body.key;
    if (key !== ADMIN) return send(res, 403, { error: 'sifre yanlis' });
    const mins = Number(body.minutes);
    if (![5, 10, 15, 20].includes(mins)) return send(res, 400, { error: 'sadece 5, 10, 15 veya 20 dk' });
    state.timer = { durationSec: mins * 60, endsAt: Date.now() + mins * 60 * 1000 };
    save();
    return send(res, 200, { ok: true, timer: state.timer });
  }

  if (req.method === 'POST' && u.pathname === '/api/timer/stop') {
    const body = await readBody(req);
    const key = u.searchParams.get('key') || body.key;
    if (key !== ADMIN) return send(res, 403, { error: 'sifre yanlis' });
    state.timer = { durationSec: null, endsAt: null };
    save();
    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && u.pathname === '/api/zones') {
    const body = await readBody(req);
    const key = u.searchParams.get('key') || body.key;
    if (key !== ADMIN) return send(res, 403, { error: 'sifre yanlis' });
    const validIds = new Set(ZONES.map(z => z.id));
    if (body.cardZones && typeof body.cardZones === 'object') {
      for (let n = 1; n <= TOTAL; n++) {
        const z = body.cardZones[n] || body.cardZones[String(n)];
        if (validIds.has(z)) state.cardZones[n] = z;
      }
    }
    if (body.cardHints && typeof body.cardHints === 'object') {
      for (let n = 1; n <= TOTAL; n++) {
        const h = body.cardHints[n] ?? body.cardHints[String(n)];
        if (typeof h === 'string') state.cardHints[n] = h.trim().slice(0, 60);
      }
    }
    save();
    return send(res, 200, { ok: true, cardZones: state.cardZones, cardHints: state.cardHints });
  }

  if (req.method === 'POST' && (m = u.pathname.match(/^\/api\/found\/(\d+)$/))) {
    const n = Number(m[1]);
    if (n < 1 || n > TOTAL) return send(res, 400, { error: 'gecersiz numara' });
    if (isTimerExpired()) return send(res, 423, { error: 'sure doldu' });
    const body = await readBody(req);
    const player = cleanName(u.searchParams.get('player') || body.player);
    const team = cleanTeam(u.searchParams.get('team') || body.team);
    const already = !!state.found[n];
    if (!already) {
      const at = Date.now();
      state.found[n] = { at, player, team };
      state.history.push({ card: n, at, player, team });
      save();
    }
    return send(res, 200, { ok: true, already, entry: state.found[n] });
  }

  if (req.method === 'POST' && u.pathname === '/api/reset') {
    const body = await readBody(req);
    const key = u.searchParams.get('key') || body.key;
    if (key !== ADMIN) return send(res, 403, { error: 'sifre yanlis' });
    state.found = {};
    state.history = [];
    state.timer = { durationSec: null, endsAt: null };
    save();
    return send(res, 200, { ok: true });
  }

  const statics = { '/harita.jpg': ['harita.jpg', 'image/jpeg'], '/icon.png': ['icon.png', 'image/png'] };
  if (req.method === 'GET' && statics[u.pathname]) {
    const [file, type] = statics[u.pathname];
    return fs.readFile(path.join(__dirname, file), (err, data) => {
      res.writeHead(err ? 404 : 200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
      res.end(err ? '' : data);
    });
  }

  const f = pages[u.pathname];
  if (f && req.method === 'GET') {
    return fs.readFile(path.join(__dirname, f), (err, data) => {
      res.writeHead(err ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(err ? 'hata' : data);
    });
  }

  res.writeHead(404);
  res.end('yok');
}).listen(PORT, () => console.log('Calisiyor: http://localhost:' + PORT));
