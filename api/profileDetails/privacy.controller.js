const { getPrivacy, savePrivacy, hideProfile, unhideProfile } = require("../../services/members/privacy");

const handle = (work) => async (req, res) => {
  try {
    res.send({ code: "CH200", status: "success", ...(await work(req)) });
  } catch (error) {
    if (error.upgradeRequired) return res.status(403).send({ code: "CH403", status: "failed", message: error.message, err: { msg: error.message, upgradeRequired: true } });
    res.status(400).send({ code: "CH400", status: "failed", message: error.message, err: error.message });
  }
};

module.exports = {
  /** { settings: {contactPrivacy, profileVisibility, albumPrivacy, lastSeenPrivacy, photoPrivacy}, advancedUnlocked, phone, hiddenUntil } */
  getPrivacy: handle((req) => getPrivacy(req.userId)),
  /** Body: any of contactPrivacy, profileVisibility, albumPrivacy, lastSeenPrivacy. */
  savePrivacy: handle(async (req) => ({ message: "Saved.", ...(await savePrivacy(req.userId, req.body || {})) })),
  /** Body: { days: 7 | 15 | 30 } */
  hideProfile: handle(async (req) => ({ message: "Your profile is hidden.", ...(await hideProfile(req.userId, req.body?.days)) })),
  unhideProfile: handle(async (req) => ({ message: "Your profile is visible again.", ...(await unhideProfile(req.userId)) })),
};
