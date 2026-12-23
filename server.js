'use strict';
/*
 * Overhead flight display: server
 *
 * Job: every few seconds, ask a free ADS-B feed which aircraft are near a point,
 * look up each airline flight's route (cached), and serve the result as JSON plus
 * the display page. No npm packages needed (Node 18+ has fetch built in).
 *
 * Run:   node server.js
 * Mock:  SOURCE=mock node server.js     (fake aircraft, no network needed)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

// ---------------------------------------------------------------- config ----
const config = Object.assign(
  {
    source: 'adsb.lol', // 'adsb.lol' | 'adsb.fi' | 'mock'
    lat: 35.877, // Raleigh-Durham airport: replace with your own spot in config.json
    lon: -78.787,
    radiusNm: 20, // nautical miles; 1 nm = 1.15 miles
    radarRadiusNm: 30, // how far out the radar page looks (the main display still uses radiusNm)
    pollSeconds: 12,
    port: 8080,
    minAltFt: 500, // ignore anything lower (departing/landing at tiny fields, ground clutter)
    maxAircraft: 5,
    debug: false,
    mockSpeedup: 30,
    powerPin: null, // PIN for the /power page (turn off / restart). Not set = the page is switched off
    nightMode: null, // e.g. { "start": "23:00", "end": "06:00" } = screen goes black overnight (Pi's local time)
  },
  (() => {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); }
    catch (e) { return {}; } // no config.json yet: use the defaults above
  })()
);
if (process.env.SOURCE) config.source = process.env.SOURCE;
if (process.env.PORT) config.port = Number(process.env.PORT);

const useMock = config.source === 'mock';
const mock = useMock ? require('./mock') : null;

// Position feeds. Both return the same "readsb v2" JSON shape (an array of aircraft).
const POSITION_URL = {
  'adsb.lol': (c) => `https://api.adsb.lol/v2/point/${c.lat}/${c.lon}/${c.radiusNm}`,
  'adsb.fi': (c) => `https://opendata.adsb.fi/api/v2/lat/${c.lat}/lon/${c.lon}/dist/${c.radiusNm}`,
};
// Route lookup: callsign -> origin/destination (community database, can be wrong).
const routeUrl = (callsign) => `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(callsign)}`;

const ROUTE_TTL_MS = 6 * 60 * 60 * 1000; // a flight's route doesn't change while it's in the air
const MISS_TTL_MS = 15 * 60 * 1000; // "unknown callsign": try again later, not every poll
const ERROR_TTL_MS = 60 * 1000; // network trouble: retry soon

// ------------------------------------------------------------- geometry -----
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

function distanceNm(lat1, lon1, lat2, lon2) {
  const R = 3440.065; // earth radius in nautical miles
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Smallest angle between two compass directions (0 to 180).
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// ------------------------------------------------------- aircraft types -----
// ICAO type codes -> the names people use. Unknown codes fall back to the feed's
// own description, then to the raw code. Add more as you see them.
const TYPE_NAMES = {
  B712: '717', B732: '737-200', B733: '737-300', B734: '737-400', B735: '737-500',
  B736: '737-600', B737: '737-700', B738: '737-800', B739: '737-900',
  B37M: '737 MAX 7', B38M: '737 MAX 8', B39M: '737 MAX 9', B3XM: '737 MAX 10',
  B752: '757-200', B753: '757-300', B762: '767-200', B763: '767-300', B764: '767-400',
  B772: '777-200', B77L: '777-200LR', B773: '777-300', B77W: '777-300ER',
  B788: '787-8', B789: '787-9', B78X: '787-10', B744: '747-400', B748: '747-8',
  A318: 'A318', A319: 'A319', A320: 'A320', A321: 'A321',
  A19N: 'A319neo', A20N: 'A320neo', A21N: 'A321neo',
  A221: 'A220-100', A223: 'A220-300', A306: 'A300-600', A332: 'A330-200', A333: 'A330-300',
  A339: 'A330-900', A359: 'A350-900', A35K: 'A350-1000',
  CRJ2: 'CRJ-200', CRJ7: 'CRJ-700', CRJ9: 'CRJ-900', CRJX: 'CRJ-1000',
  E135: 'ERJ-135', E145: 'ERJ-145', E170: 'E170', E75S: 'E175', E75L: 'E175', E190: 'E190', E195: 'E195',
  DH8D: 'Dash 8 Q400', DH8C: 'Dash 8-300', AT72: 'ATR 72', AT75: 'ATR 72-500',
  MD11: 'MD-11', MD88: 'MD-88', MD90: 'MD-90',
  C172: 'Cessna 172', C182: 'Cessna 182', C208: 'Cessna Caravan', PC12: 'Pilatus PC-12',
  SR22: 'Cirrus SR22', BE20: 'King Air 200', C25A: 'Citation CJ2', C56X: 'Citation Excel',
  EC45: 'Airbus EC145', EC35: 'Airbus EC135',
  GLF4: 'Gulfstream IV', GLF5: 'Gulfstream V', CL60: 'Challenger 600',
};

// Helicopters. The feeds tag rotorcraft with emitter category "A7"; type codes are a backup for when that is missing.
const HELI_TYPES = new Set([
  'R22', 'R44', 'R66', 'B06', 'B06T', 'B47G', 'B105', 'B212', 'B222', 'B230', 'B407', 'B412', 'B427', 'B429', 'B430', 'B505',
  'EC20', 'EC25', 'EC30', 'EC35', 'EC45', 'EC55', 'EN28', 'EN48', 'AS32', 'AS50', 'AS55', 'AS65', 'H160', 'H175',
  'H500', 'MD52', 'MD60', 'S76', 'S92', 'S61', 'S64', 'A109', 'A119', 'A139', 'A169', 'A189', 'AW09',
  'H60', 'H47', 'H64', 'H53', 'UH1', 'H1', 'EXPL', 'BK17', 'NH90', 'MI8', 'MI17', 'MI24', 'KA32', 'LAMA', 'SCOU', 'GAZL',
]);
const isHelicopter = (a) => a.category === 'A7' || HELI_TYPES.has(a.typeCode);

// Business jets, by ICAO type code prefix (Gulfstream, Challenger, Citation, Learjet, Falcon, Hawker, Phenom/Praetor, etc.).
// Used only to pick a badge for flights with no airline logo, so a miss just falls back to the general private badge.
const BIZJET_RE = /^(GLF|GL[0-9]|GLEX|GALX|CL30|CL35|CL60|CL64|C25|C51|C52|C55|C56|C68|C70|C75|H25|E50|E55|E54|FA[0-9]|LJ[0-9]|ASTR|G150|G280|SF50|PRM1|HDJT|BE40|EA50|MU30|WW24|F900|SBR1)/;

// Which badge a flight gets when it has no airline logo: helicopter, military, private jet, or general private plane.
// dbFlags bit 1 is the feed's own "military" marker (from the aircraft database the feeds use).
// Well-known US military callsign prefixes (Air Mobility "Reach", Special Air Mission, Navy/Army logistics, aeromedical).
// A backup for when the feed's own military flag is missing.
const MIL_CALLSIGN_RE = /^(RCH|SAM|SPAR|CNV|PAT|EVAC|NAVY|ARMY)\d/;
function flightKind(a) {
  if (isHelicopter(a)) return 'heli';
  if ((typeof a.dbFlags === 'number' && (a.dbFlags & 1)) || MIL_CALLSIGN_RE.test(a.callsign || '')) return 'mil';
  if (a.typeCode && BIZJET_RE.test(a.typeCode)) return 'jet';
  return 'ga';
}

function friendlyType(ac) {
  if (ac.typeCode && TYPE_NAMES[ac.typeCode]) return TYPE_NAMES[ac.typeCode];
  return ac.desc || ac.typeCode || null;
}

// ------------------------------------------------------------- fetching -----
async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'flight-display/1.0 (personal project)', Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // body wasn't JSON; caller checks status
  }
  return { status: res.status, json };
}

async function fetchPositions() {
  if (useMock) return mock.positions(config);
  const build = POSITION_URL[config.source];
  if (!build) throw new Error(`unknown source "${config.source}"`);
  // ask the feed for the larger of the two radii, since the radar needs the wider circle
  const fetchNm = Math.max(config.radiusNm, config.radarRadiusNm);
  const { status, json } = await fetchJson(build({ ...config, radiusNm: fetchNm }));
  if (status !== 200 || !json) throw new Error(`position feed returned HTTP ${status}`);
  if (config.debug && !fetchPositions.logged) {
    fetchPositions.logged = true;
    console.log('[debug] first raw aircraft from feed:', JSON.stringify((json.ac || json.aircraft || [])[0], null, 2));
  }
  // adsb.lol uses "ac", adsb.fi uses "aircraft"
  return json.ac || json.aircraft || [];
}

// One raw aircraft record -> the fields we care about.
function normalize(a) {
  const alt = a.alt_baro !== undefined ? a.alt_baro : a.alt_geom;
  return {
    hex: a.hex,
    callsign: (a.flight || '').trim(), // the feed pads callsigns with spaces
    reg: a.r || null,
    typeCode: a.t || null,
    category: a.category || null, // emitter category; A7 means rotorcraft
    dbFlags: typeof a.dbFlags === 'number' ? a.dbFlags : 0, // bit 1 = military
    desc: a.desc || null,
    lat: a.lat,
    lon: a.lon,
    onGround: alt === 'ground',
    altFt: typeof alt === 'number' ? alt : null,
    track: typeof a.track === 'number' ? a.track : null,
    gsKt: typeof a.gs === 'number' ? a.gs : null,
  };
}

// Airline flights have a callsign like UAL1870: 3-letter airline code + digits.
// Private planes use their tail number (N172SP), which has no route to look up.
function airlineCodeOf(callsign) {
  const m = /^([A-Z]{3})\d/.exec(callsign);
  return m ? m[1] : null;
}

// --------------------------------------------------------------- routes -----
const routeCache = new Map(); // callsign -> { at, ttl, data }

function parseRoute(json) {
  const fr = json && json.response && json.response.flightroute;
  if (!fr || !fr.origin || !fr.destination) return null;
  const airport = (x) => ({
    iata: x.iata_code || x.icao_code || '?',
    city: x.municipality || x.name || '',
    lat: x.latitude,
    lon: x.longitude,
  });
  return {
    airlineName: fr.airline && fr.airline.name ? fr.airline.name : null,
    origin: airport(fr.origin),
    destination: airport(fr.destination),
  };
}

async function getRoute(callsign) {
  const hit = routeCache.get(callsign);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.data;

  let data = null;
  let ttl = MISS_TTL_MS;
  try {
    const { status, json } = useMock ? mock.route(callsign) : await fetchJson(routeUrl(callsign));
    if (config.debug && getRoute.logged < 3) {
      getRoute.logged++;
      console.log(`[debug] raw route reply for ${callsign} (HTTP ${status}):`, JSON.stringify(json));
    }
    if (status === 200) {
      data = parseRoute(json);
      ttl = data ? ROUTE_TTL_MS : MISS_TTL_MS;
    } else if (status !== 404) {
      ttl = ERROR_TTL_MS; // rate limited or server trouble: don't hammer it
    }
  } catch (err) {
    ttl = ERROR_TTL_MS;
    console.warn(`route lookup failed for ${callsign}: ${err.message}`);
  }
  routeCache.set(callsign, { at: Date.now(), ttl, data });
  return data;
}
getRoute.logged = 0;

// Callsign-to-route tables get stale: the same callsign gets reused on a different
// route, or a flight is rerouted. If the plane is clearly flying away from the
// destination it was matched to, mark the route as doubtful instead of showing it
// as fact. (Heuristic: far from the destination and heading >120 degrees off.)
function routeLooksWrong(ac, route) {
  if (!route || ac.track === null) return false;
  const { lat, lon } = route.destination;
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (distanceNm(ac.lat, ac.lon, lat, lon) < 40) return false; // too close to judge
  return angleDiff(bearingDeg(ac.lat, ac.lon, lat, lon), ac.track) > 120;
}

// ---------------------------------------------------------------- state -----
const state = {
  updatedAt: null,
  source: config.source,
  radiusMi: Math.round(config.radiusNm * 1.15078),
  error: null,
  aircraft: [],
  radarRadiusNm: config.radarRadiusNm,
  radar: [], // every airborne aircraft in the radar circle, as east/north nm from home
  today: { count: 0, airlines: 0, private: 0, topAirline: null, topCount: 0 }, // daily tally, see below
  last: null, // the most recent aircraft that was close enough to show
  night: config.nightMode && config.nightMode.start && config.nightMode.end ? config.nightMode : null,
};

// ---------------------------------------------------------- daily tally -----
// Counts each distinct aircraft once per day (by its hex id) and remembers which airline was seen most.
// Saved to data/stats.json so a restart or the nightly reboot doesn't reset the day's count.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; // the Pi's local date
};
const freshTally = () => ({ day: dayKey(), seen: {}, named: {}, airlines: {}, span: {}, last: null });
let tally = freshTally();
let tallyDirty = false;
try {
  const saved = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  if (saved && saved.day === dayKey()) tally = Object.assign(freshTally(), saved);
} catch {
  // no saved file yet (first run) or unreadable: start the day fresh
}

function saveTally() {
  if (!tallyDirty) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = STATS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(tally));
    fs.renameSync(tmp, STATS_FILE); // write-then-rename so a power cut can't leave half a file
    tallyDirty = false;
  } catch (err) {
    console.warn(`could not save daily tally: ${err.message}`);
  }
}
setInterval(saveTally, 5 * 60 * 1000); // every 5 minutes is plenty, and kind to the SD card
process.on('SIGTERM', () => { saveTally(); process.exit(0); }); // systemctl restart / stop

const SAME_VISIT_MS = 15 * 60 * 1000; // a plane missing for longer than this counts as a new visit, not the same one
function recordSeen(inRange, shown) {
  if (tally.day !== dayKey()) { tally = freshTally(); tallyDirty = true; } // new day
  const now = Date.now();
  for (const a of inRange) {
    if (!tally.seen[a.hex]) { tally.seen[a.hex] = airlineCodeOf(a.callsign) ? 'a' : 'p'; tallyDirty = true; }
    // how long this plane has been continuously inside the circle (small planes doing laps can stay for hours)
    const sp = tally.span[a.hex];
    if (!sp || now - sp.to > SAME_VISIT_MS) tally.span[a.hex] = { from: now, to: now };
    else sp.to = now;
  }
  for (const a of shown) {
    const sp = tally.span[a.hex];
    a.inAreaMin = sp ? Math.round((now - sp.from) / 60000) : 0;
  }
  for (const a of shown) { // only these have had their airline name looked up
    if (a.airlineName && !tally.named[a.hex]) {
      tally.named[a.hex] = 1;
      tally.airlines[a.airlineName] = (tally.airlines[a.airlineName] || 0) + 1;
      tallyDirty = true;
    }
  }
  if (shown.length) { // remember the closest one, with the time, for the "last overhead" line on the quiet screen
    const c = shown[0];
    tally.last = { hex: c.hex, callsign: c.callsign, type: c.type, airlineName: c.airlineName, at: Date.now() };
    tallyDirty = true;
  }
  const kinds = Object.values(tally.seen);
  let top = null, topCount = 0;
  for (const [name, n] of Object.entries(tally.airlines)) if (n > topCount) { top = name; topCount = n; }
  state.today = {
    count: kinds.length,
    airlines: kinds.filter((k) => k === 'a').length,
    private: kinds.filter((k) => k === 'p').length,
    topAirline: top,
    topCount,
  };
  state.last = tally.last;
}
if (tally.last) state.last = tally.last;

async function poll() {
  try {
    const raw = await fetchPositions();
    const positioned = raw
      .map(normalize)
      .filter((a) => typeof a.lat === 'number' && typeof a.lon === 'number' && !a.onGround)
      .map((a) => ({ ...a, distNm: distanceNm(config.lat, config.lon, a.lat, a.lon) }));

    // Radar: everything airborne inside the radar circle. Positions become "nm east / nm north of home"
    // so the page can draw them with plain x/y maths (no map projection needed at this scale).
    const nmPerDegLat = 60; // 1 degree of latitude is about 60 nm
    const nmPerDegLon = 60 * Math.cos((config.lat * Math.PI) / 180);
    state.radar = positioned
      .filter((a) => a.distNm <= config.radarRadiusNm)
      .map((a) => ({
        hex: a.hex,
        callsign: a.callsign,
        typeCode: a.typeCode,
        heli: isHelicopter(a),
        altFt: a.altFt,
        gsKt: a.gsKt,
        track: a.track,
        e: Math.round((a.lon - config.lon) * nmPerDegLon * 100) / 100,
        n: Math.round((a.lat - config.lat) * nmPerDegLat * 100) / 100,
      }));

    const inRange = positioned
      .filter((a) => a.callsign && (a.altFt === null || a.altFt >= config.minAltFt))
      .filter((a) => a.distNm <= config.radiusNm)
      .sort((a, b) => a.distNm - b.distNm);
    const nearby = inRange.slice(0, config.maxAircraft);

    const out = [];
    for (const a of nearby) {
      const airlineCode = airlineCodeOf(a.callsign);
      const route = airlineCode ? await getRoute(a.callsign) : null;
      out.push({
        hex: a.hex,
        callsign: a.callsign,
        airlineCode,
        airlineName: route ? route.airlineName : null,
        type: friendlyType(a),
        typeCode: a.typeCode,
        isHelicopter: isHelicopter(a),
        kind: flightKind(a), // 'ga' | 'jet' | 'heli' | 'mil': picks the badge when there is no airline logo
        reg: a.reg,
        altFt: a.altFt,
        gsKt: a.gsKt,
        track: a.track,
        onGround: a.onGround,
        distMi: Math.round(a.distNm * 1.15078 * 10) / 10,
        bearing: Math.round(bearingDeg(config.lat, config.lon, a.lat, a.lon)), // compass direction from home to the plane
        route: route
          ? {
              origin: { iata: route.origin.iata, city: route.origin.city },
              destination: { iata: route.destination.iata, city: route.destination.city },
              unverified: routeLooksWrong(a, route),
            }
          : null,
      });
    }
    state.aircraft = out;
    recordSeen(inRange, out);
    state.updatedAt = new Date().toISOString();
    state.error = null;
  } catch (err) {
    // Keep showing the last good data; the page shows a small "feed offline" note.
    state.error = err.message;
    console.warn(`poll failed: ${err.message}`);
  } finally {
    // setTimeout after finishing (not setInterval) so slow polls never overlap
    setTimeout(poll, config.pollSeconds * 1000);
  }
}

// --------------------------------------------------------- http server ------
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
};

// ----------------------------------------------------------- power page ----
// /power is a small page with "Turn off" and "Restart" buttons. It needs powerPin in config.json.
// Five wrong PINs in a row locks it for one minute.
let pinFails = 0;
let pinLockedUntil = 0;

function pinOk(given) {
  const want = Buffer.from(String(config.powerPin));
  const got = Buffer.from(String(given || ''));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

function runPower(action) {
  const cmd = action === 'restart' ? 'reboot' : 'poweroff';
  if (useMock) { console.log(`[mock] would run: systemctl ${cmd}`); return; }
  const args = process.getuid && process.getuid() === 0 ? [cmd] : ['-n', 'systemctl', cmd];
  execFile(args.length === 1 ? 'systemctl' : 'sudo', args, (err) => {
    if (err) console.error('power command failed:', err.message);
  });
}

function handlePower(req, res) {
  const reply = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 1024) req.destroy(); });
  req.on('end', () => {
    let msg = {};
    try { msg = JSON.parse(body); } catch (e) { /* treated as empty */ }
    if (!config.powerPin) return reply(403, { error: 'This page is switched off. Set powerPin in config.json first.' });
    if (Date.now() < pinLockedUntil) return reply(429, { error: 'Too many wrong PINs. Wait a minute and try again.' });
    if (!pinOk(msg.pin)) {
      if (++pinFails >= 5) { pinLockedUntil = Date.now() + 60000; pinFails = 0; }
      return reply(401, { error: 'That PIN is not right.' });
    }
    pinFails = 0;
    if (msg.action !== 'shutdown' && msg.action !== 'restart') return reply(400, { error: 'Unknown action.' });
    reply(200, { ok: true });
    setTimeout(() => runPower(msg.action), 1500); // let the reply reach the page first
  });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/api/aircraft') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(state));
    return;
  }

  if (urlPath === '/api/power' && req.method === 'POST') { handlePower(req, res); return; }

  const rel = urlPath === '/' ? 'index.html' : urlPath === '/power' ? 'power.html' : urlPath.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('forbidden'); // blocks ../ tricks
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404).end('not found');
      return;
    }
    // no-cache = the browser must re-check with the server every time, so updated pages and images show up on a normal reload
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

process.on('unhandledRejection', (err) => console.error('unhandled:', err));

server.listen(config.port, () => {
  console.log(
    `Flight display on http://localhost:${config.port}  (source: ${config.source}, ` +
      `radius: ${config.radiusNm} nm around ${config.lat}, ${config.lon})`
  );
  poll();
});
