const router = require("express").Router();
const { protectedRoute } = require("../../middlewares/auth");
const stories = require("../../services/stories/storyService");

const ok = (res, message, data) => res.send({ code: "CH200", status: "success", message, ...data });
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: { msg: error.message } });
  }
};

/** Approved stories, for anyone. */
router.get("/", handle(async (req, res) => ok(res, "Success stories", { data: await stories.listApproved(req.query) })));

/** A member sends their story; it shows after an admin approves it. */
router.post("/", protectedRoute, handle(async (req, res) => {
  await stories.submit(req.userId, req.body);
  return ok(res, "Thank you! Your story will appear once our team has reviewed it.");
}));

module.exports = router;
