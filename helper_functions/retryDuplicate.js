/**
 * Runs an upsert again when a parallel request inserted the same unique key first (Mongo error 11000):
 * the second run then finds the record and only updates it. The server retries most such upserts itself.
 */
async function retryOnDuplicate(run) {
  try {
    return await run();
  } catch (error) {
    if (error?.code === 11000) return run();
    throw error;
  }
}

module.exports = { retryOnDuplicate };
