/**
 * Birth chart (janampatri) from date, time and place of birth.
 * Sidereal positions with the Lahiri ayanamsa, whole-sign houses from the lagna.
 * Positions come from astronomy-engine (tropical, ecliptic of date).
 */
const A = require("astronomy-engine");

const RASHIS = ["Mesh", "Vrishabh", "Mithun", "Kark", "Simha", "Kanya", "Tula", "Vrishchik", "Dhanu", "Makar", "Kumbh", "Meen"];
const RASHI_EN = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const NAKSHATRAS = [
  "Ashwini", "Bharani", "Krittika", "Rohini", "Mrigashira", "Ardra", "Punarvasu", "Pushya", "Ashlesha", "Magha",
  "Purva Phalguni", "Uttara Phalguni", "Hasta", "Chitra", "Swati", "Vishakha", "Anuradha", "Jyeshtha", "Mula",
  "Purva Ashadha", "Uttara Ashadha", "Shravana", "Dhanishta", "Shatabhisha", "Purva Bhadrapada", "Uttara Bhadrapada", "Revati",
];
/** Lord of each rashi. */
const RASHI_LORD = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
/** Lord of each nakshatra (Vimshottari order). */
const NAK_LORD = ["Ketu", "Venus", "Sun", "Moon", "Mars", "Rahu", "Jupiter", "Saturn", "Mercury"];

const PLANETS = [
  ["Sun", "Su"], ["Moon", "Mo"], ["Mars", "Ma"], ["Mercury", "Me"], ["Jupiter", "Ju"], ["Venus", "Ve"], ["Saturn", "Sa"],
];

const norm = (x) => ((x % 360) + 360) % 360;
const rad = (x) => (x * Math.PI) / 180;
const deg = (x) => (x * 180) / Math.PI;

/** Lahiri ayanamsa in degrees (23.85° at J2000, 50.29" a year): within a minute of arc of the almanac values. */
function ayanamsa(time) {
  return 23.85 + 0.0139696 * (time.tt / 365.25);
}

function tropicalLongitude(body, date) {
  if (body === "Moon") return A.EclipticGeoMoon(date).lon;
  if (body === "Sun") return A.SunPosition(date).elon;
  return A.Ecliptic(A.GeoVector(body, date, true)).elon;
}

/** Mean lunar node (Rahu), tropical. */
function meanNode(time) {
  const T = time.tt / 36525;
  return norm(125.0445479 - 1934.1362891 * T + 0.0020754 * T * T);
}

/** Tropical ascendant for a place. */
function ascendant(date, lat, lng) {
  const lst = norm((A.SiderealTime(date) + lng / 15) * 15); // local sidereal time in degrees
  const T = A.MakeTime(date).tt / 36525;
  const eps = rad(23.4392911 - 0.0130042 * T);
  const ramc = rad(lst);
  const asc = Math.atan2(Math.cos(ramc), -(Math.sin(ramc) * Math.cos(eps) + Math.tan(rad(lat)) * Math.sin(eps)));
  return norm(deg(asc));
}

/** Where a sidereal longitude falls. */
function place(lon) {
  const sign = Math.floor(lon / 30);
  const nak = Math.floor(lon / (360 / 27));
  const pada = Math.floor((lon % (360 / 27)) / (360 / 108)) + 1;
  return { lon: Math.round(lon * 100) / 100, sign, rashi: RASHIS[sign], degree: Math.round((lon % 30) * 100) / 100, nakshatra: NAKSHATRAS[nak], nak, pada };
}

/**
 * @param {object} birth { year, month (1-12), day, hour, minute, tz (hours east of UTC), lat?, lng? }
 * Without lat/lng there is no lagna and the houses count from the Moon.
 */
function computeChart(birth) {
  const utc = Date.UTC(birth.year, birth.month - 1, birth.day, birth.hour, birth.minute) - birth.tz * 3600 * 1000;
  const date = new Date(utc);
  const time = A.MakeTime(date);
  const ay = ayanamsa(time);
  const sid = (tropical) => norm(tropical - ay);

  const planets = {};
  for (const [body, short] of PLANETS) {
    const now = tropicalLongitude(body, date);
    let retro = false;
    if (body !== "Sun" && body !== "Moon") {
      const later = tropicalLongitude(body, new Date(utc + 6 * 3600 * 1000));
      retro = norm(later - now) > 180;
    }
    planets[short] = { name: body, ...place(sid(now)), retro };
  }
  const rahu = sid(meanNode(time));
  planets.Ra = { name: "Rahu", ...place(rahu), retro: true };
  planets.Ke = { name: "Ketu", ...place(norm(rahu + 180)), retro: true };

  const hasPlace = Number.isFinite(birth.lat) && Number.isFinite(birth.lng);
  const lagna = hasPlace ? place(sid(ascendant(date, birth.lat, birth.lng))) : null;
  const first = lagna ? lagna.sign : planets.Mo.sign;
  for (const p of Object.values(planets)) p.house = ((p.sign - first + 12) % 12) + 1;

  const moon = planets.Mo;
  return {
    ayanamsa: Math.round(ay * 1000) / 1000,
    lagna,
    housesFrom: lagna ? "lagna" : "moon",
    planets,
    moon: { rashi: moon.rashi, rashiEn: RASHI_EN[moon.sign], sign: moon.sign, nakshatra: moon.nakshatra, nak: moon.nak, pada: moon.pada, lon: moon.lon },
    sunSign: RASHIS[planets.Su.sign],
    nakshatraLord: NAK_LORD[moon.nak % 9],
    rashiLord: RASHI_LORD[moon.sign],
    manglik: manglikFrom(planets.Ma, lagna, moon),
  };
}

/** Mars in the 1st, 2nd, 4th, 7th, 8th or 12th house from the lagna (or the Moon) makes a chart manglik. */
function manglikFrom(mars, lagna, moon) {
  const bad = new Set([1, 2, 4, 7, 8, 12]);
  const fromMoon = ((mars.sign - moon.sign + 12) % 12) + 1;
  const fromLagna = lagna ? ((mars.sign - lagna.sign + 12) % 12) + 1 : null;
  const byLagna = fromLagna !== null && bad.has(fromLagna);
  const byMoon = bad.has(fromMoon);
  // Mars in its own sign (Mesh, Vrishchik) or exalted (Makar) is commonly taken to cancel the dosh.
  const cancelled = [0, 7, 9].includes(mars.sign);
  return {
    isManglik: (byLagna || (!lagna && byMoon)) && !cancelled,
    marsHouseFromLagna: fromLagna,
    marsHouseFromMoon: fromMoon,
    cancelled: (byLagna || byMoon) && cancelled,
  };
}

module.exports = { computeChart, RASHIS, RASHI_EN, NAKSHATRAS, RASHI_LORD, place };
