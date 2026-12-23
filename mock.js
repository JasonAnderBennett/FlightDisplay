'use strict';
/*
 * Fake feed for testing without a network. It returns data in the SAME shape the real
 * feeds use (readsb v2 aircraft records, adsbdb route replies), so server.js runs its
 * real parsing code on it. Aircraft sweep across the radius so you can watch the
 * display change. Each one exists to exercise a specific case.
 */

const AIRPORTS = {
  SFO: { iata_code: 'SFO', icao_code: 'KSFO', municipality: 'San Francisco', name: 'San Francisco Intl', latitude: 37.6213, longitude: -122.379 },
  IAD: { iata_code: 'IAD', icao_code: 'KIAD', municipality: 'Washington', name: 'Washington Dulles Intl', latitude: 38.9445, longitude: -77.4558 },
  RDU: { iata_code: 'RDU', icao_code: 'KRDU', municipality: 'Raleigh/Durham', name: 'Raleigh-Durham Intl', latitude: 35.8776, longitude: -78.7875 },
  LGA: { iata_code: 'LGA', icao_code: 'KLGA', municipality: 'New York', name: 'LaGuardia', latitude: 40.7769, longitude: -73.874 },
  PHX: { iata_code: 'PHX', icao_code: 'KPHX', municipality: 'Phoenix', name: 'Phoenix Sky Harbor Intl', latitude: 33.4343, longitude: -112.0116 },
  BWI: { iata_code: 'BWI', icao_code: 'KBWI', municipality: 'Baltimore', name: 'Baltimore/Washington Intl', latitude: 39.1754, longitude: -76.6683 },
};

// heading in degrees, perp = sideways offset from the center in nm, gs in knots
const FLEET = [
  // normal airline flight, route plausible for its heading
  { hex: 'a1b2c3', flight: 'UAL1870', r: 'N47281', t: 'B39M', alt: 36000, gs: 480, heading: 55, perp: 3, phase: 0 },
  // regional jet, route known
  { hex: 'a4d5e6', flight: 'EDV5123', r: 'N301PQ', t: 'CRJ9', alt: 14000, gs: 330, heading: 40, perp: -6, phase: 20 },
  // private plane: tail-number callsign, no route lookup expected
  { hex: 'a7f8a9', flight: 'N172SP', r: 'N172SP', t: 'C172', alt: 3500, gs: 105, heading: 200, perp: 8, phase: 10 },
  // route in the "database" points the opposite way from where the plane is flying
  { hex: 'abc012', flight: 'SWA2211', r: 'N8701Q', t: 'B738', alt: 31000, gs: 450, heading: 225, perp: -2, phase: 30 },
  // cargo flight the route database doesn't know
  { hex: 'ade345', flight: 'FDX1234', r: 'N123FE', t: 'B763', alt: 28000, gs: 460, heading: 300, perp: 5, phase: 40 },
  // helicopter: category A7, no airline, no route lookup
  { hex: 'a77777', flight: 'N145LF', r: 'N145LF', t: 'EC45', category: 'A7', alt: 1800, gs: 120, heading: 150, perp: 4, phase: 15 },
  // private jet: business-jet type code, tail-number callsign (gets the private jet badge)
  { hex: 'a5e5e5', flight: 'N828QS', r: 'N828QS', t: 'GLF5', alt: 41000, gs: 490, heading: 75, perp: -4, phase: 25 },
  // military: the feed's database flag marks it (gets the military badge)
  { hex: 'ae0001', flight: 'RCH401', r: '05-5140', t: 'C17', dbFlags: 1, alt: 24000, gs: 430, heading: 250, perp: 2, phase: 35 },
  // small plane that reports no altitude at all (board says "altitude unknown")
  { hex: 'a6a6a6', flight: 'N9902K', r: 'N9902K', t: 'C175', gs: 95, heading: 300, perp: 6, phase: 5 },
  // on the ground: must be filtered out
  { hex: 'a99999', flight: 'DAL100', r: 'N900DL', t: 'A321', alt: 'ground', gs: 10, heading: 0, perp: 0, phase: 0 },
  // no callsign: must be filtered out
  { hex: 'a88888', flight: '', r: 'N5555X', t: 'C182', alt: 4500, gs: 110, heading: 90, perp: 1, phase: 0 },
];

const ROUTES = {
  UAL1870: { origin: 'SFO', destination: 'IAD', airline: { name: 'United Airlines', icao: 'UAL', iata: 'UA' } },
  EDV5123: { origin: 'RDU', destination: 'LGA', airline: { name: 'Endeavor Air', icao: 'EDV', iata: '9E' } },
  SWA2211: { origin: 'PHX', destination: 'BWI', airline: { name: 'Southwest Airlines', icao: 'SWA', iata: 'WN' } },
  // FDX1234 deliberately missing: lookup returns "unknown callsign"
};

function positions(config) {
  const nowS = (Date.now() / 1000) * (config.mockSpeedup || 1);
  const span = config.radiusNm * 2 + 20; // nm, so planes fully enter and leave the circle
  return FLEET.map((p) => {
    const s = ((p.phase + (p.gs * nowS) / 3600) % span) - span / 2; // nm along the track
    const h = (p.heading * Math.PI) / 180;
    const east = Math.sin(h) * s + Math.cos(h) * p.perp;
    const north = Math.cos(h) * s - Math.sin(h) * p.perp;
    return {
      hex: p.hex,
      flight: p.flight.padEnd(8, ' '), // real feeds pad callsigns with spaces
      r: p.r,
      t: p.t,
      category: p.category,
      dbFlags: p.dbFlags,
      alt_baro: p.alt,
      gs: p.gs,
      track: p.heading,
      lat: config.lat + north / 60,
      lon: config.lon + east / (60 * Math.cos((config.lat * Math.PI) / 180)),
    };
  });
}

function route(callsign) {
  const r = ROUTES[callsign];
  if (!r) return { status: 404, json: { response: 'unknown callsign' } };
  return {
    status: 200,
    json: {
      response: {
        flightroute: {
          callsign,
          airline: r.airline,
          origin: AIRPORTS[r.origin],
          destination: AIRPORTS[r.destination],
        },
      },
    },
  };
}

module.exports = { positions, route };
