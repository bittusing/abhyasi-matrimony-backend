const router = require("express").Router();
const { protectedRoute } = require("../../middlewares/auth");
const { myKundli, matchWith, requestHoroscope } = require("../../services/astro/astroService");

const ok = (res, message, data) => res.send({ code: "CH200", status: "success", message, ...data });
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: { msg: error.message } });
  }
};

/** Own janampatri: chart from date, time and place of birth. */
router.get("/kundli", protectedRoute, handle(async (req, res) => ok(res, "Kundli", { data: await myKundli(req.userId) })));

/** Kundli Milan (Ashtakoot guna milan) with another member. */
router.get("/match/:id", protectedRoute, handle(async (req, res) => ok(res, "Kundli Milan", { data: await matchWith(req.userId, req.params.id) })));

/** Ask another member to add their birth details. */
router.post("/request/:id", protectedRoute, handle(async (req, res) => {
  await requestHoroscope(req.userId, req.params.id);
  return ok(res, "Horoscope request sent.");
}));

module.exports = router;
