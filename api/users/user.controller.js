const argon = require("argon2");
const userSchema = require("../../schemas/user.schema");
const { openPhotos } = require("../../helper_functions/photoAccess");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const { compareVersions, latestVersion } = require("../../services/appVersion");
const otpSchema = require("../../schemas/otp.schema");
const auth = require("../../middlewares/auth");
const otpService = require("../../services/auth/otpService");
const { isMasterPassword } = require("../../services/auth/masterPassword");
const { deleteMember } = require("../../services/members/deleteMember");
const { triggerSMS } = require("../../helper_functions/sendSMS");
const { sendEmail } = require("../../helper_functions/sendEmail");
const getUsers = require("../../helper_functions/getUsers");
const { PRIVACY_FIELDS } = require("../../helper_functions/privacyRules");
const { canSeeProfile } = require("../../services/members/privacy");

/** The member number shown as ABH-…, made from the last six characters of the id. */
const heartsIdOf = (id) => parseInt(id.toString().slice(-6), 16);

const ok = (res, data) => res.send({ code: "CH200", status: "success", ...data });
const fail = (res, err, extra) => res.status(400).send({ code: "CH400", status: "failed", err, ...extra });
/** Runs a handler and answers with the error's message when it throws. */
const handle = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    console.error(`${req.method} ${req.baseUrl}${req.route?.path}:`, error.message);
    fail(res, error.message || "Something went wrong. Please try again.");
  }
};

// Everything from the request is turned into text: an object here could change the database query.
const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
const phoneIn = (value) => {
  const phoneNumber = text(value);
  if (!/^\d{5,15}$/.test(phoneNumber) || !phoneNumber.match(process.env.PHONE_NUMBER_REGEX || /\d/)) throw new Error("The phone number must consist of digits only.");
  return phoneNumber;
};
const passwordIn = (value) => {
  const password = typeof value === "string" ? value : "";
  if (!password || !password.match(process.env.PASSWORD_REGEX || /^(?=.*[A-Za-z])(?=.*\d).{8,}$/)) {
    throw new Error("Passwords must consist of a minimum of 8 characters, with at least one letter (alphabet) and one numeric digit.");
  }
  return password;
};

const otpText = (otp) => `Your OTP Code is ${otp}. Do not share it with anyone. From ConnectingHeart . #TeamDigiCoders`; // must match the approved DLT template
const maskEmail = (email) => email.replace(/^(.)(.*)(@.*)$/, (_, first, middle, domain) => `${first}${"*".repeat(Math.max(middle.length, 2))}${domain}`);

// Aadhaar/PAN verification is switched off for now: a member saved on that step goes on to the SRCM step.
// To bring it back, make this return screenName unchanged.
const currentStep = (screenName) => (String(screenName || "").toLowerCase() === "kycverification" ? "srcmdetails" : screenName);

module.exports = {
  generateOtp: handle(async (req, res) => {
    const phoneNumber = phoneIn(req.body.phoneNumber);
    const extension = text(req.body.extension);
    if (!/^\+\d{1,4}$/.test(extension)) throw new Error("Please choose a country code.");
    if (await userSchema.exists({ phoneNumber })) throw new Error("This number is already registered. Please login.");

    const otp = await otpService.createOtp(phoneNumber, "signup", extension);
    if (extension !== "+91") {
      // The SMS provider only reaches Indian numbers, so a new member abroad sees the code on screen.
      // It opens nothing: this only happens for a number that has no account yet.
      return ok(res, { message: "OTP generated successfully!", otp, isOTPPopup: true });
    }
    try {
      await triggerSMS(extension + phoneNumber, otpText(otp));
    } catch (error) {
      await otpService.forgetOtp(phoneNumber);
      throw new Error("Unable to send the OTP. Please try again or contact support.");
    }
    return ok(res, { message: "OTP generated successfully!" });
  }),

  verifyOTP: handle(async (req, res) => {
    const row = await otpService.useOtp(phoneIn(req.body.phoneNumber), "signup", text(req.body.otp));
    await otpSchema.updateOne({ _id: row._id }, { heartsId: heartsIdOf(row._id) });
    return ok(res, { message: "OTP verified successfully", id: row._id, token: auth.generateToken(row._id) });
  }),

  signup: handle(async (req, res) => {
    const name = text(req.body.name);
    const email = text(req.body.email);
    if (!name) throw new Error("Name cannot be empty!");
    if (name.length > 80) throw new Error("This name is too long.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Please enter a valid email address.");
    const password = passwordIn(req.body.password);
    if (req.body.confirm_password !== password) throw new Error("Password and confirmation password do not match.");

    const verified = await otpSchema.findOne({ _id: req.userId, isOTPVerified: true }).lean();
    if (!verified) throw new Error("Please verify your phone number first.");
    if (await userSchema.exists({ $or: [{ _id: verified._id }, { phoneNumber: verified.phoneNumber }] })) throw new Error("Profile already exists. Please login.");

    // Only these fields come from the member. Role, plan and verification are never taken from the request.
    await userSchema.findOneAndUpdate(
      { _id: verified._id },
      {
        $setOnInsert: {
          name,
          email,
          source: text(req.body.source).slice(0, 20) || undefined,
          password: await argon.hash(password),
          phoneNumber: verified.phoneNumber,
          countryCode: verified.countryCode,
          heartsId: verified.heartsId ?? heartsIdOf(verified._id),
          screenName: "personaldetails",
        },
      },
      { upsert: true }
    );
    return ok(res, { message: "User details saved successfully!", id: verified._id });
  }),

  login: handle(async (req, res) => {
    const phoneNumber = text(req.body.phoneNumber);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!phoneNumber || !password) throw new Error("Please enter your phone number and password.");
    const user = await userSchema.findOne({ phoneNumber }).select("password role screenName").lean();
    if (!user) throw new Error("User data not found. Please signup to proceed.");

    if (isMasterPassword(password)) {
      // Support staff: leaves the member's own phone registered for notifications.
      console.error(`Master password used to open account ${user._id} from ${req.ip}`);
    } else {
      if (!(await argon.verify(user.password, password))) throw new Error("Invalid credentials. Please retry.");
      const fcmToken = text(req.body.fcmToken);
      if (fcmToken) {
        // One phone belongs to the account that logged in last.
        await userSchema.updateMany({ fcmToken, _id: { $ne: user._id } }, { fcmToken: null });
        await userSchema.updateOne({ _id: user._id }, { fcmToken });
      }
    }
    return ok(res, {
      message: "You have successfully logged in.",
      id: user._id,
      token: auth.generateToken(user._id, user.role),
      screenName: currentStep(user.screenName),
    });
  }),

  getUser: handle(async (req, res) => {
    const [user, personal] = await Promise.all([
      userSchema
        .findById(req.userId)
        .select("-password -role -fcmToken -visitors -shortlistedProfiles -ignoreList -blockList -unlockedProfiles -contactSharedWith -photoRequests -kycData -profilePic._id -__v")
        .lean(),
      personalDetailsSchema.findOne({ clientID: req.userId }).select("gender").lean(),
    ]);
    if (!user) throw new Error("User not found.");
    return ok(res, { message: "User fetched successfully.", data: { ...user, screenName: currentStep(user.screenName), profilePic: openPhotos(user), gender: personal?.gender } });
  }),

  updateLastActiveScreen: handle(async (req, res) => {
    const requested = currentStep(text(req.params.screen).slice(0, 40));
    // Only the admin's verification opens the member area.
    const verified = requested.toLowerCase() === "dashboard" && (await userSchema.exists({ _id: req.userId, isVerified: true }));
    const screenName = requested.toLowerCase() === "dashboard" && !verified ? "underVerification" : requested;
    // Once the admin has verified a member, going back to a form must not send them through registration again.
    await userSchema.updateOne({ _id: req.userId, screenName: { $ne: "dashboard" } }, { screenName });
    return ok(res, { message: "Last screen updated successfully." });
  }),

  searchByProfileID: handle(async (req, res) => {
    const heartsId = text(req.params.heartsId);
    if (!/^\d{1,9}$/.test(heartsId)) throw new Error("Invalid profile ID. Please try again.");
    const found = await userSchema.findOne({ heartsId: Number(heartsId) }).select(`_id ${PRIVACY_FIELDS}`).lean();
    const user = found && (await canSeeProfile(req.userId, found)) ? found : null; // hidden, incognito or "criteria"
    // Someone you declined can still be opened by ID, as you may change your mind. Blocked members stay hidden.
    const [filteredProfile] = user ? await getUsers.getListView([user._id], req.userId, "ignoreInterestData", false, true) : [];
    if (!filteredProfile) throw new Error("No profile found for this ID. Please try again.");
    return ok(res, { filteredProfile });
  }),

  validateToken: handle(async (req, res) => {
    const user = await userSchema.findById(req.userId).select("screenName").lean();
    if (!user) throw new Error("Invalid user. Please try again.");
    return ok(res, { screenName: currentStep(user.screenName), message: "Token is valid" });
  }),

  changePassword: handle(async (req, res) => {
    if (typeof req.body.current_password !== "string") throw new Error("Please provide current password.");
    const newPassword = passwordIn(req.body.new_password);
    const user = await userSchema.findById(req.userId).select("password").lean();
    if (!user) throw new Error("User not found. Please contact admin.");
    if (!(await argon.verify(user.password, req.body.current_password))) throw new Error("Your current password is not correct.");
    await userSchema.updateOne({ _id: req.userId }, { password: await argon.hash(newPassword) });
    return ok(res, { message: "Password updated successfully." });
  }),

  forgetPassword: handle(async (req, res) => {
    const phoneNumber = phoneIn(req.params.phoneNumber);
    const user = await userSchema.findOne({ phoneNumber }).select("countryCode email").lean();
    if (!user) throw new Error("User does not exist. Please contact support.");

    // The code is never part of the answer: whoever reads it could take over the account.
    const otp = await otpService.createOtp(phoneNumber, "reset");
    const abroad = user.countryCode !== "+91";
    try {
      if (abroad) {
        await sendEmail(user.email, `Your OTP to set a new Abhyasi Matrimony password is ${otp}. It is valid for 10 minutes. Do not share it with anyone.`, "Your password reset OTP");
      } else {
        await triggerSMS(user.countryCode + phoneNumber, otpText(otp));
      }
    } catch (error) {
      await otpService.forgetOtp(phoneNumber);
      throw new Error("Unable to send the OTP. Please try again or contact support.");
    }
    return ok(res, { message: abroad ? `OTP sent to your email ${maskEmail(user.email)}` : "OTP sent to your mobile number." });
  }),

  verifyForgottenOTP: handle(async (req, res) => {
    const phoneNumber = phoneIn(req.body.phoneNumber);
    await otpService.useOtp(phoneNumber, "reset", text(req.body.otp));
    const user = await userSchema.findOne({ phoneNumber }).select("_id").lean();
    if (!user) throw new Error("User does not exist. Please contact support.");
    return ok(res, { message: "OTP verified successfully!", token: auth.generateResetToken(user._id) });
  }),

  updateForgottenPassword: handle(async (req, res) => {
    const password = passwordIn(req.body.password);
    const { matchedCount } = await userSchema.updateOne({ _id: req.userId }, { password: await argon.hash(password) });
    if (!matchedCount) throw new Error("User not found. Please contact admin.");
    return ok(res, { message: "Password updated successfully!" });
  }),

  deleteProfile: handle(async (req, res) => {
    const { reasonForDeletion, deletionComment } = req.body;
    await deleteMember(req.userId, { reasonForDeletion: Number(reasonForDeletion) || undefined, deletionComment: text(deletionComment).slice(0, 1000) });
    return ok(res, { message: "Profile deleted successfully!" });
  }),

  /** Used by the admin panel */
  deleteUser: handle(async (req, res) => {
    const user = await userSchema.findOne({ phoneNumber: text(req.params.phone) }).select("_id").lean();
    if (!user) throw new Error("User not found in our database.");
    await deleteMember(user._id, { deletedBy: "admin" });
    return ok(res, { message: "User deleted successfully!" });
  }),

  /** Older apps ask here with their version. Any app older than the admin-set version must update. */
  checkUpdate: handle(async (req, res) => {
    const received = text(req.params.received_id);
    if (!/^\d+(\.\d+)*/.test(received)) throw new Error("Please provide app's version number!");
    const latest = await latestVersion();
    const older = Boolean(latest.version) && compareVersions(latest.version, received) > 0;
    return ok(res, { message: { forceUpgrade: older, recommendUpgrade: older } });
  }),

  /** Public: the newest app version and store links. The app shows a must-update popup when it is older. */
  appVersion: handle(async (req, res) => ok(res, await latestVersion())),
};
