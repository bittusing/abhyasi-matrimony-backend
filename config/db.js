const mongoose = require("mongoose");

mongoose
  .connect(process.env.MONGO_URI, { maxPoolSize: 50, minPoolSize: 5, serverSelectionTimeoutMS: 10000 })
  .then(() => {
    console.log("Connected to MongoDB");
    // The first member after a restart should not wait for the shared caches.
    if (Number(process.env.MATCH_CACHE_SECONDS ?? 60) > 0) {
      const { warmFacts } = require("../services/members/memberFacts");
      const { getLookupMaps } = require("../helper_functions/lookups");
      Promise.all([warmFacts(), getLookupMaps()]).catch((error) => console.error("Could not warm the caches:", error.message));
    }
  })
  .catch((error) => {
    console.error("Failed to connect to MongoDB:", error.message);
    process.exit(1); // the process manager starts the app again
  });
