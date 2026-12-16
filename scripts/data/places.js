const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

/**
 * All countries, states and cities as { countries, states, cities }, in the shape of the database collections.
 * Made from the Countries States Cities Database (github.com/dr5hn/countries-states-cities-database, ODbL licence).
 */
module.exports = () => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "places.json.gz"))).toString("utf8"));
