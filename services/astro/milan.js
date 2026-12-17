/**
 * Kundli Milan: Ashtakoot Guna Milan (36 points) from the Moon of both charts,
 * with Bhakoot, Nadi and Manglik dosh. Boy = groom, girl = bride, as the tables expect.
 */
const { RASHIS, NAKSHATRAS, RASHI_LORD } = require("./chart");

// 1. Varna (1 point) by rashi: 4 Brahmin, 3 Kshatriya, 2 Vaishya, 1 Shudra
const VARNA = [3, 2, 1, 4, 3, 2, 1, 4, 3, 2, 1, 4];
const VARNA_NAME = { 4: "Brahmin", 3: "Kshatriya", 2: "Vaishya", 1: "Shudra" };

// 2. Vashya (2 points): 0 Chatushpad, 1 Manav, 2 Jalchar, 3 Vanchar, 4 Keet
const VASHYA_NAME = ["Chatushpad", "Manav", "Jalchar", "Vanchar", "Keet"];
const VASHYA_TABLE = [
  [2, 1, 1, 0.5, 1],
  [1, 2, 0.5, 0, 1],
  [1, 0.5, 2, 1, 1],
  [0.5, 0, 1, 2, 0],
  [1, 1, 1, 0, 2],
];
function vashyaOf(sign, degree) {
  if (sign === 8) return degree === undefined || degree < 15 ? 1 : 0; // Dhanu: first half Manav
  if (sign === 9) return degree !== undefined && degree < 15 ? 0 : 2; // Makar: second half Jalchar
  return [0, 0, 1, 2, 3, 1, 1, 4, 1, 0, 1, 2][sign];
}

// 4. Yoni (4 points)
const YONI_NAME = ["Horse", "Elephant", "Sheep", "Serpent", "Dog", "Cat", "Rat", "Cow", "Buffalo", "Tiger", "Deer", "Monkey", "Mongoose", "Lion"];
const NAK_YONI = [0, 1, 2, 3, 3, 4, 5, 2, 5, 6, 6, 7, 8, 9, 8, 9, 10, 10, 4, 11, 12, 11, 13, 0, 13, 7, 1];
const YONI_TABLE = [
  [4, 2, 2, 3, 2, 2, 2, 1, 0, 1, 3, 3, 2, 1],
  [2, 4, 3, 3, 2, 2, 2, 2, 3, 1, 2, 3, 2, 0],
  [2, 3, 4, 2, 1, 2, 1, 3, 3, 1, 2, 0, 3, 1],
  [3, 3, 2, 4, 2, 1, 1, 1, 1, 2, 2, 2, 0, 2],
  [2, 2, 1, 2, 4, 2, 1, 2, 2, 1, 0, 2, 1, 1],
  [2, 2, 2, 1, 2, 4, 0, 2, 2, 1, 3, 3, 2, 1],
  [2, 2, 1, 1, 1, 0, 4, 2, 2, 2, 2, 2, 1, 2],
  [1, 2, 3, 1, 2, 2, 2, 4, 3, 0, 3, 2, 2, 1],
  [0, 3, 3, 1, 2, 2, 2, 3, 4, 1, 2, 2, 2, 1],
  [1, 1, 1, 2, 1, 1, 2, 0, 1, 4, 1, 1, 2, 1],
  [3, 2, 2, 2, 0, 3, 2, 3, 2, 1, 4, 2, 2, 1],
  [3, 3, 0, 2, 2, 3, 2, 2, 2, 1, 2, 4, 3, 2],
  [2, 2, 3, 0, 1, 2, 1, 2, 2, 2, 2, 3, 4, 2],
  [1, 0, 1, 2, 1, 1, 2, 1, 1, 1, 1, 2, 2, 4],
];

// 5. Graha Maitri (5 points): natural friendship of the rashi lords
const FRIENDS = {
  Sun: { f: ["Moon", "Mars", "Jupiter"], e: ["Venus", "Saturn"] },
  Moon: { f: ["Sun", "Mercury"], e: [] },
  Mars: { f: ["Sun", "Moon", "Jupiter"], e: ["Mercury"] },
  Mercury: { f: ["Sun", "Venus"], e: ["Moon"] },
  Jupiter: { f: ["Sun", "Moon", "Mars"], e: ["Mercury", "Venus"] },
  Venus: { f: ["Mercury", "Saturn"], e: ["Sun", "Moon"] },
  Saturn: { f: ["Mercury", "Venus"], e: ["Sun", "Moon", "Mars"] },
};
const relation = (a, b) => (FRIENDS[a].f.includes(b) ? "friend" : FRIENDS[a].e.includes(b) ? "enemy" : "neutral");
function maitriPoints(a, b) {
  if (a === b) return 5;
  const pair = [relation(a, b), relation(b, a)].sort().join("+");
  return { "friend+friend": 5, "friend+neutral": 4, "neutral+neutral": 3, "enemy+friend": 1, "enemy+neutral": 0.5, "enemy+enemy": 0 }[pair];
}

// 6. Gana (6 points): 0 Deva, 1 Manushya, 2 Rakshasa
const GANA_NAME = ["Deva", "Manushya", "Rakshasa"];
const NAK_GANA = [0, 1, 2, 1, 0, 1, 0, 0, 2, 2, 1, 1, 0, 2, 0, 2, 0, 2, 2, 1, 1, 0, 2, 2, 1, 1, 0];
const GANA_TABLE = [
  [6, 6, 1],
  [5, 6, 0],
  [1, 0, 6],
];

// 8. Nadi (8 points): 0 Aadi, 1 Madhya, 2 Antya
const NADI_NAME = ["Aadi", "Madhya", "Antya"];
const NAK_NADI = [0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2];

/**
 * @param {object} boy  { sign, nak, degree?, manglik? (true/false/null), name? }
 * @param {object} girl same
 */
function matchKundli(boy, girl) {
  const koota = [];
  const add = (key, name, max, obtained, boyValue, girlValue, about) =>
    koota.push({ key, name, max, obtained, boy: boyValue, girl: girlValue, about });

  // Varna
  const vb = VARNA[boy.sign], vg = VARNA[girl.sign];
  add("varna", "Varna", 1, vb >= vg ? 1 : 0, VARNA_NAME[vb], VARNA_NAME[vg], "Work and outlook on life");

  // Vashya
  const sb = vashyaOf(boy.sign, boy.degree), sg = vashyaOf(girl.sign, girl.degree);
  add("vashya", "Vashya", 2, VASHYA_TABLE[sb][sg], VASHYA_NAME[sb], VASHYA_NAME[sg], "Mutual attraction and influence");

  // Tara
  const good = (from, to) => ![3, 5, 7].includes(((((to - from + 27) % 27) + 1) % 9));
  const tb = good(girl.nak, boy.nak), tg = good(boy.nak, girl.nak);
  add("tara", "Tara", 3, tb && tg ? 3 : tb || tg ? 1.5 : 0, NAKSHATRAS[boy.nak], NAKSHATRAS[girl.nak], "Health and well-being after marriage");

  // Yoni
  const yb = NAK_YONI[boy.nak], yg = NAK_YONI[girl.nak];
  add("yoni", "Yoni", 4, YONI_TABLE[yb][yg], YONI_NAME[yb], YONI_NAME[yg], "Physical and intimate compatibility");

  // Graha Maitri
  const lb = RASHI_LORD[boy.sign], lg = RASHI_LORD[girl.sign];
  add("maitri", "Graha Maitri", 5, maitriPoints(lb, lg), lb, lg, "Mental compatibility and friendship");

  // Gana
  const gb = NAK_GANA[boy.nak], gg = NAK_GANA[girl.nak];
  add("gana", "Gana", 6, GANA_TABLE[gb][gg], GANA_NAME[gb], GANA_NAME[gg], "Temperament and nature");

  // Bhakoot
  const d1 = ((girl.sign - boy.sign + 12) % 12) + 1, d2 = ((boy.sign - girl.sign + 12) % 12) + 1;
  const badPair = [[2, 12], [12, 2], [5, 9], [9, 5], [6, 8], [8, 6]].some(([a, b]) => a === d1 && b === d2);
  add("bhakoot", "Bhakoot", 7, badPair ? 0 : 7, RASHIS[boy.sign], RASHIS[girl.sign], "Love, family welfare and prosperity");

  // Nadi
  const nb = NAK_NADI[boy.nak], ng = NAK_NADI[girl.nak];
  add("nadi", "Nadi", 8, nb === ng ? 0 : 8, NADI_NAME[nb], NADI_NAME[ng], "Health of the couple and children");

  const score = koota.reduce((s, k) => s + k.obtained, 0);

  // Doshas and the usual exceptions
  const sameLordOrFriends = lb === lg || (relation(lb, lg) === "friend" && relation(lg, lb) === "friend");
  const bhakoot = { present: badPair, cancelled: badPair && sameLordOrFriends };
  const sameNak = boy.nak === girl.nak;
  const nadi = { present: nb === ng, cancelled: nb === ng && ((sameNak && boy.pada !== undefined && boy.pada !== girl.pada) || (!sameNak && boy.sign === girl.sign)) };
  const mb = boy.manglik, mg = girl.manglik;
  const manglik = {
    boy: mb, girl: mg,
    present: mb !== null && mg !== null && mb !== undefined && mg !== undefined && mb !== mg,
    known: mb !== null && mg !== null && mb !== undefined && mg !== undefined,
  };

  return { score, max: 36, koota, doshas: { bhakoot, nadi, manglik }, verdict: verdict(score, nadi, bhakoot) };
}

function verdict(score, nadi, bhakoot) {
  let level, text;
  if (score < 18) [level, text] = ["low", "Below 18 points: traditionally not recommended."];
  else if (score < 25) [level, text] = ["average", "An average match. Many marriages do well in this range."];
  else if (score <= 32) [level, text] = ["good", "A very good match."];
  else [level, text] = ["excellent", "An excellent match."];
  if ((nadi.present && !nadi.cancelled) || (bhakoot.present && !bhakoot.cancelled)) text += " There is a dosh to discuss with an astrologer.";
  return { level, text };
}

module.exports = { matchKundli };
