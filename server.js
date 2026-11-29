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
};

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

    const nearby = positioned
      .filter((a) => a.callsign && (a.altFt === null || a.altFt >= config.minAltFt))
      .filter((a) => a.distNm <= config.radiusNm)
      .sort((a, b) => a.distNm - b.distNm)
      .slice(0, config.maxAircraft);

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
        reg: a.reg,
        altFt: a.altFt,
        gsKt: a.gsKt,
        track: a.track,
        onGround: a.onGround,
        distMi: Math.round(a.distNm * 1.15078 * 10) / 10,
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

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/api/aircraft') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(state));
    return;
  }

  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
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
