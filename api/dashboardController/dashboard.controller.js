const _ = require("lodash");
const { currencyForMember } = require("../../helper_functions/money");
const mongoose = require("mongoose");
const userSchema = require("../../schemas/user.schema");
const memberShipListSchema = require("../../schemas/membershipDetails.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const notificationSchema = require("../../schemas/notification.schema");
const familySchema = require("../../schemas/familyDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const reviewSchema = require("../../schemas/review.schema");
const paymentAuditSchema = require("../../schemas/payment.audit.schema");
const s3uploadHelper = require("../../helper_functions/s3Helper");
const notificationService = require("../../helper_functions/notification");
const paymentService = require("../../services/payment/paymentService");
const membershipService = require("../../services/membership/membershipService");
const { findMatches, getMatchFilters } = require("../../services/members/matchService");
const { startSpotlight, shareContact, requestPhoto } = require("../../services/members/connectService");
const { openPhotos } = require("../../helper_functions/photoAccess");
const { getActivityList, getActivityCounts } = require("../../services/members/activityService");
const { getProfileDetail, recordVisit } = require("../../services/members/profileDetailService");
const reports = require("../../services/moderation/reportService");

const PAGING = ["page", "limit", "q"];
/** Older apps send their quick filters as ?filter=active,verified */
const quickFilters = (filter) => (typeof filter === "string" && filter ? { smart: filter.split(",") } : {});

const ok = (res, message, data) => res.send({ code: "CH200", status: "success", message, ...data });
/** Runs a handler and answers with the error's message when it throws. */
const handle = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (error.upgradeRequired) return res.status(403).send({ code: "CH403", status: "failed", err: { msg: error.message, upgradeRequired: true } });
    console.error(`${req.method} ${req.baseUrl}${req.route?.path}:`, error.message);
    res.status(400).send({ code: "CH400", status: "failed", err: error.message || "Something went wrong. Please try again." });
  }
};

/** One list of the Activity page. `key` is the name under which the website and app expect the profiles. */
const activityList = (name, key = "filteredProfiles") =>
  handle(async (req, res) => {
    const { profiles, ...rest } = await getActivityList(req.userId, name, req.query);
    return ok(res, "Profiles fetched successfully.", { [key]: profiles, ...rest });
  });

/** Adds a member to, or removes one from, one of the signed-in member's own lists. */
const changeList = (operator, field, message) =>
  handle(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id) || String(id) === String(req.userId)) throw new Error("This profile was not found.");
    await userSchema.updateOne({ _id: req.userId }, { [operator]: { [field]: String(id) } });
    return ok(res, message);
  });

module.exports = {
  // ---- Matches ----
  /** One page of a list. `list` is all, daily, new or top; `filters` are the choices made in "Refine Matches". */
  getMatches: handle(async (req, res) => ok(res, "Profiles fetched successfully.", await findMatches(req.userId, req.body.list, { ..._.pick(req.body, PAGING), filters: req.body.filters }))),
  getMatchFilters: handle(async (req, res) => ok(res, "Filters fetched successfully.", await getMatchFilters(req.userId, req.body.list, _.pick(req.body, ["q", "filters"])))),

  // These three are used by older apps.
  getAllProfiles: handle(async (req, res) => ok(res, "Profiles fetched successfully.", await findMatches(req.userId, "all", { ..._.pick(req.query, PAGING), filters: quickFilters(req.query.filter) }))),
  getJustJoined: handle(async (req, res) => ok(res, "User fetched successfully.", await findMatches(req.userId, "new", { ..._.pick(req.query, PAGING), filters: quickFilters(req.query.filter) }))),
  searchProfile: handle(async (req, res) => ok(res, "Profiles fetched successfully.", await findMatches(req.userId, "search", { ..._.pick({ ...req.body, ...req.query }, PAGING), filters: req.body }))),

  getDetailView1: handle(async (req, res) => {
    const targetId = req.params.target_id;
    const data = await getProfileDetail(req.userId, targetId);
    res.send({ code: "CH200", status: "success", data });
    // The website loads the next profile before somebody slides to it. That is not a visit yet.
    if (req.query?.preview === "1") return;
    // The member does not have to wait for this.
    recordVisit(req.userId, targetId)
      .then((isFirstVisit) => isFirstVisit && notificationService.sendNotificationToUser(targetId, "Profile viewed!", "Someone visited your profile. Find out who's interested in you!", { type: "profileVisitor", route: "/activity/visitors" }))
      .catch((error) => console.error("Could not record the visit:", error.message));
  }),

  // ---- Activity ----
  getActivityCounts: handle(async (req, res) => ok(res, "Counts fetched successfully.", await getActivityCounts(req.userId))),

  getAcceptanceData: (req, res) => {
    const lists = { acceptedMe: "accepted", acceptedByMe: "acceptedByMe" };
    if (!Object.hasOwn(lists, req.params.type)) return res.status(400).send({ code: "CH400", status: "failed", err: "Invalid type specified." });
    return activityList(lists[req.params.type])(req, res);
  },
  getMyInterestedProfiles: activityList("interestSent"),
  getMyDeclinedProfiles: activityList("iDeclined"),
  getUsersWhoHaveDeclinedMe: activityList("theyDeclined"),
  getMyUnlockedProfiles: activityList("unlockedProfiles"),
  getMyBlockedProfiles: activityList("blocked"),
  getContactsSharedWithMe: activityList("contactSharedWithMe"),
  getContactsSharedByMe: activityList("contactSharedByMe"),
  getMyShortListedProfiles: activityList("shortlisted", "shortlistedProfilesData"),
  getAllIgnoredProfiles: activityList("ignored", "ignoreListData"),

  getProfileVisitors: handle(async (req, res) => {
    const user = await userSchema.findById(req.userId).select("visitors memberShipExpiryDate planBenefits").lean();
    if (!membershipService.hasBenefit(user, "profileVisitors")) {
      const count = user?.visitors?.length || 0;
      return res.status(403).send({
        code: "CH403",
        status: "failed",
        err: {
          msg: count ? `${count} ${count === 1 ? "person has" : "people have"} viewed your profile. Choose a plan to see who.` : "Choose a plan to see who views your profile.",
          upgradeRequired: true,
          count,
        },
      });
    }
    const { profiles, ...rest } = await getActivityList(req.userId, "visitors", req.query);
    // Older app versions expect a plain list here.
    return req.query.page === undefined ? res.send(profiles) : ok(res, "Visitors fetched successfully.", { filteredProfiles: profiles, ...rest });
  }),

  updateNotificationCount: handle(async (req, res) => {
    const { ids, type } = req.body;
    if (!Array.isArray(ids) || typeof type !== "string") throw new Error("Invalid body. Please try again.");
    await notificationSchema.findOneAndUpdate({ clientID: req.userId, type }, { $addToSet: { ids: { $each: ids.slice(0, 5000).map(String) } } }, { upsert: true });
    return ok(res, "Count updated successfully");
  }),

  // ---- The member's own lists ----
  shortListProfile: changeList("$addToSet", "shortlistedProfiles", "Profile shortlisted successfully."),
  unShortListProfile: changeList("$pull", "shortlistedProfiles", "Profile unshortlisted successfully."),
  ignoreProfile: changeList("$addToSet", "ignoreList", "User ignored successfully."),
  unIgnoreProfile: changeList("$pull", "ignoreList", "Profile un-ignored successfully."),
  blockProfile: handle(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id) || String(id) === String(req.userId)) throw new Error("This profile was not found.");
    await shareContact(req.userId, id, false); // a blocked member loses the shared contact
    await userSchema.updateOne({ _id: req.userId }, { $addToSet: { blockList: String(id) } });
    // Gone from every list at once, both ways (lists read the block lists on every request).
    // The block is also recorded for the team (Admin → Reports) and support is told. A reason is optional.
    const extra = { ...(req.query || {}), ...(req.body || {}) };
    await reports.recordBlock(req.userId, id, { reason: extra.reason, details: extra.details }).catch((error) => console.error("Could not record the block:", error.message));
    return ok(res, "User blocked successfully.");
  }),
  unblockProfile: changeList("$pull", "blockList", "Profile unblocked successfully."),

  unlockProfile: handle(async (req, res) => {
    const targetId = req.params.target_id;
    const target = mongoose.isValidObjectId(targetId) && (await userSchema.findOne({ _id: targetId, isVerified: true, blockList: { $ne: String(req.userId) } }).select("_id contactSharedWith").lean());
    if (!target) throw new Error("This profile is not available.");
    if (target.contactSharedWith?.includes(String(req.userId))) return ok(res, "This member has shared their contact with you.");
    const updated = await membershipService.spend(req.userId, "contactViews", {
      match: { unlockedProfiles: { $ne: targetId } },
      update: { $addToSet: { unlockedProfiles: targetId } },
    });
    if (updated) return ok(res, "Contact unlocked successfully.", { contactViewsLeft: updated.balances.contactViews });

    const user = await userSchema.findById(req.userId).select("unlockedProfiles memberShipExpiryDate").lean();
    if (user?.unlockedProfiles?.includes(targetId)) throw new Error("This profile is already unlocked.");
    return res.status(400).send({
      code: "CH400",
      status: "failed",
      err: {
        msg: membershipService.isActive(user) ? "You have used all the contact views in your plan." : "You need a membership plan to view contact details.",
        redirectToMembership: true,
      },
    });
  }),

  /** Shares the member's own phone number and email with another member, or takes that back. */
  shareContact: handle(async (req, res) => {
    const share = req.body.share !== false;
    await shareContact(req.userId, req.body.targetId, share);
    return ok(res, share ? "Your contact details are shared with this member." : "Your contact details are no longer shared.", { shared: share });
  }),

  requestPhoto: handle(async (req, res) => {
    await requestPhoto(req.userId, req.body.targetId);
    return ok(res, "Photo request sent.");
  }),

  startSpotlight: handle(async (req, res) => {
    const { spotlightUntil, left } = await startSpotlight(req.userId);
    return ok(res, "You are in the spotlight for 24 hours.", { spotlightUntil, spotlightsLeft: left });
  }),

  getMyProfileView: async (req, res) => {
    try {
      let requester_id = req.userId;
      const [familyData, lifeStyleData, currentUserPD, userData] = await Promise.all([
        familySchema.findOne({ clientID: requester_id }).lean(),
        lifestyleSchema.findOne({ clientID: requester_id }).lean(),
        personalDetailsSchema.findOne({ clientID: requester_id }).lean(),
        userSchema.findById(requester_id).lean(),
      ]);
      let result = {
        "miscellaneous": {
          "country": currentUserPD?.country,
          "state": currentUserPD?.state,
          "city": currentUserPD?.city,
          "heartsId": userData?.heartsId,
          "profilePic": openPhotos(userData),
          "photoPrivacy": userData?.photoPrivacy || "all",
          "photoRequests": userData?.photoRequests?.length || 0,
          "clientID": userData?._id
        },
        "basic": {
          "cast": currentUserPD?.cast,
          "height": currentUserPD?.height,
          "state": currentUserPD?.state
        },
        "critical": {
          "dob": currentUserPD?.dob,
          "maritalStatus": currentUserPD?.maritalStatus
        },
        "contact": {
          "alternateEmail": userData?.alternateEmail,
          "altMobileNumber": userData?.altMobileNumber,
          "landline": userData?.landline,
          "phoneNumber": userData?.countryCode + userData?.phoneNumber,
          "email": userData?.email,
          "name": userData?.name,
        },
        "about": {
          "managedBy": currentUserPD?.managedBy,
          "description": userData?.description
        },
        "education": {
          "qualification": currentUserPD?.education?.qualification,
          "otherUGDegree": currentUserPD?.education?.otherUGDegree,
          "aboutEducation": currentUserPD?.education?.aboutEducation,
          "school": currentUserPD?.education?.school,
        },
        "career": {
          "aboutMyCareer": currentUserPD?.aboutMyCareer,
          "employed_in": currentUserPD?.employed_in,
          "occupation": currentUserPD?.occupation,
          "organisationName": currentUserPD?.organisationName,
          "interestedInSettlingAbroad": currentUserPD?.interestedInSettlingAbroad
        },
        "family": {
          "familyStatus": familyData?.familyStatus,
          "familyValues": familyData?.familyValues,
          "familyType": familyData?.familyType,
          "familyIncome": familyData?.familyIncome,
          "familyIncomeCurrency": familyData?.familyIncomeCurrency === "USD" ? "USD" : "INR",
          "fatherOccupation": familyData?.fatherOccupation,
          "motherOccupation": familyData?.motherOccupation,
          "brothers": familyData?.brothers,
          "marriedBrothers": familyData?.marriedBrothers,
          "sisters": familyData?.sisters,
          "marriedSisters": familyData?.marriedSisters,
          "gothra": familyData?.gothra,
          "livingWithParents": familyData?.livingWithParents,
          "familyBasedOutOf": familyData?.familyBasedOutOf,
          "aboutMyFamily": familyData?.aboutMyFamily,
        },
        "kundali": {
          "city": currentUserPD?.cityOfBirth,
          "country": currentUserPD?.countryOfBirth,
          "state": currentUserPD?.stateOfBirth,
          "tob": currentUserPD?.timeOfBirth,
          "manglik": currentUserPD?.manglik,
          "horoscope": currentUserPD?.horoscope,
          "rashi": currentUserPD?.rashi,
          "nakshatra": currentUserPD?.nakshatra,
        },
        "lifeStyleData": {
          "habits": lifeStyleData?.habits,
          "assets": lifeStyleData?.assets,
          "movies": lifeStyleData?.movies,
          "languages": lifeStyleData?.languages,
          "foodICook": lifeStyleData?.foodICook,
          "hobbies": lifeStyleData?.hobbies,
          "interest": lifeStyleData?.interest,
          "books": lifeStyleData?.books,
          "dress": lifeStyleData?.dress,
          "sports": lifeStyleData?.sports,
          "cuisine": lifeStyleData?.cuisine,
          "favRead": lifeStyleData?.favRead,
          "favTVShow": lifeStyleData?.favTVShow,
          "vacayDestination": lifeStyleData?.vacayDestination,
          "dietaryHabits": lifeStyleData?.dietaryHabits,
          "drinkingHabits": lifeStyleData?.drinkingHabits,
          "smokingHabits": lifeStyleData?.smokingHabits,
          "openToPets": lifeStyleData?.openToPets,
          "ownAHouse": lifeStyleData?.ownAHouse,
          "ownACar": lifeStyleData?.ownACar,
          "foodICook": lifeStyleData?.foodICook,
          "favMusic": lifeStyleData?.favMusic
        }
      }
      return res.send({
        code: "CH200",
        status: "success",
        data: result,
      });
    } catch (e) {
      console.error(e);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        err: e.message ? e.message : e,
      });
    }
  },
  // ---- Membership ----
  getMembershipList: handle(async (req, res) => {
    // Rupees in India, dollars abroad (by the profile country, else the phone code)
    const currency = await currencyForMember(req.userId);
    const plans = await memberShipListSchema.find({ currency, isActive: true }).sort({ sortOrder: 1, membershipAmount: 1 }).lean();
    return res.send(plans.map(membershipService.toPublicPlan));
  }),

  getMyMembershipDetails: handle(async (req, res) => {
    const user = await userSchema.findById(req.userId).select("planName membership_id membershipStartDate memberShipExpiryDate balances planBenefits").lean();
    if (!user) throw new Error("User not found. Please try again.");
    return ok(res, "Membership fetched successfully", { membershipData: membershipService.describeMembership(user) });
  }),

  /** A free plan starts at once. For a paid plan this creates the order that the payment window needs. */
  buyMembership: async (req, res) => {
    try {
      const [plan, user] = await Promise.all([
        mongoose.isValidObjectId(req.params.id) ? memberShipListSchema.findById(req.params.id).lean() : null,
        userSchema.findById(req.userId).select("name email phoneNumber countryCode").lean(),
      ]);
      if (!plan || !plan.isActive) return res.status(400).send({ code: "CH400", status: "failed", err: "Invalid membership plan selected." });
      if (!user) return res.status(401).send({ code: "CH401", status: "failed", err: "User session invalid. Please login again." });

      if (plan.membershipAmount === 0) {
        const member = await membershipService.activateFreePlan(req.userId, plan);
        return ok(res, `Your ${plan.planName} membership is active.`, { activated: true, membershipData: membershipService.describeMembership(member) });
      }

      const receipt = Date.now().toString();
      const order = await paymentService.createOrder({
        amount: plan.membershipAmount,
        currency: plan.currency,
        orderId: receipt,
        customer: {
          customer_id: String(user._id),
          customer_name: user.name,
          customer_email: user.email,
          customer_phone: plan.currency === "INR" ? user.phoneNumber : user.countryCode + user.phoneNumber,
        },
        metadata: { membership_id: String(plan._id) },
        notes: { membership_id: String(plan._id), plan_name: plan.planName, user_id: String(user._id), description: "Abhyasi Matrimony membership purchase" },
      });
      return res.send({
        ..._.pick(order, ["orderId", "sessionId", "orderToken", "keyId", "amount", "currency", "paymentEnvironment"]),
        gateway: order.gateway || "RAZORPAY",
        receipt: order.receipt || receipt, // for the mobile app
      });
    } catch (err) {
      console.error("Buy membership error:", err?.message);
      const unauthorised = err?.statusCode === 401;
      return res.status(unauthorised ? 500 : 400).send({
        code: unauthorised ? "CH500" : "CH400",
        status: "failed",
        err: unauthorised ? "Payment gateway authentication failed. Please contact support." : err?.message || "Unable to create payment session. Please try again.",
      });
    }
  },
  verifyPayment: async (req, res) => {
    try {
      let orderID = req.params.orderID;
      
      // Validate user session
      if (!req.userId) {
        return res.status(401).send({
          code: "CH401",
          status: "failed",
          err: "User session invalid. Please login again.",
        });
      }
      
      // Validate order ID
      if (!orderID) {
        return res.status(400).send({
          code: "CH400",
          status: "failed",
          err: "Order ID is required for payment verification.",
        });
      }
      
      // Verify payment using payment service (Razorpay)
      const verificationResponse = await paymentService.verifyPayment(orderID);
      

      // The order must have been created for this member
      if (verificationResponse.notes?.user_id !== String(req.userId)) {
        throw new Error("This payment does not belong to your account.");
      }

      // Save one audit row per order
      const gateway = paymentService.getCurrentGateway();
      const orderKey = { gateway_order_id: verificationResponse.orderId };
      await paymentAuditSchema.updateOne(orderKey, {
        $set: {
          gateway_type: gateway.getGatewayName(),
          user_id: req.userId,
          order_id: verificationResponse.receipt || orderID,
          order_amount: verificationResponse.orderAmount,
          order_currency: verificationResponse.orderCurrency,
          order_status: verificationResponse.orderStatus,
          payment_session_id: verificationResponse.orderId, // Razorpay uses order ID as session
          payment_details: verificationResponse.paymentDetails,
          raw_response: verificationResponse.rawResponse,
          notes: verificationResponse.notes || {},
          timeStamp: new Date()
        }
      }, { upsert: true });

      // Check if payment is successful
      if (verificationResponse.orderStatus === 'PAID') {
        const plan = await memberShipListSchema.findById(verificationResponse.notes?.membership_id).lean();
        if (!plan) {
          throw new Error("Plan not found for this payment. Please contact admin.");
        }

        // Claim the order first: the same paid order can only ever activate one membership.
        const claimed = await paymentAuditSchema.findOneAndUpdate(
          { ...orderKey, activatedAt: null },
          { activatedAt: new Date() }
        );
        if (claimed) {
          try {
            await membershipService.activatePlan(req.userId, plan);
          } catch (activationError) {
            await paymentAuditSchema.updateOne(orderKey, { activatedAt: null });
            throw activationError;
          }
        }

        return res.send({
          code: "CH200",
          status: "success",
          message: claimed ? "Membership purchased successfully." : "This payment has already been applied to your membership.",
          orderId: verificationResponse.orderId,
          paymentDetails: verificationResponse.paymentDetails
        });
      } else {
        throw new Error(`Payment not completed. Status: ${verificationResponse.orderStatus}. Please try again.`);
      }
    }
    catch (err) {
      console.error('Payment verification error:', err?.message);
      
      let errorMessage = "Payment verification failed. Please contact support if payment was deducted.";
      let statusCode = 400;
      
      // Handle specific error types
      if (err?.statusCode === 401 || err?.response?.status === 401) {
        errorMessage = "Payment gateway authentication failed during verification.";
        statusCode = 500;
      } else if (err?.statusCode === 404 || err?.response?.status === 404) {
        errorMessage = "Payment order not found. Please try again.";
        statusCode = 404;
      } else if (err?.code === 'ECONNREFUSED' || err?.code === 'ENOTFOUND') {
        errorMessage = "Payment verification service unavailable. Please try again later.";
        statusCode = 503;
      } else if (err?.message) {
        errorMessage = err.message;
      }
      
      return res.status(statusCode).send({
        code: `CH${statusCode}`,
        status: "failed",
        err: errorMessage,
      });
    }
  },

  // ---- Other ----
  getSliderPics: async (req, res) => {
    try {
      const fileName = `${req.params.name}.jpg`;
      const { Body, ContentType } = await s3uploadHelper.s3Download(fileName, process.env.SLIDER_BUCKET_NAME);
      res.set({ "Content-Type": ContentType, "Cache-Control": "public, max-age=86400" });
      return res.send(Body);
    } catch (e) {
      return res.status(404).send({ code: "CH404", status: "failed", err: "File not found. Please try again." });
    }
  },

  submitReview: handle(async (req, res) => {
    const rating = Number(req.body.rating);
    if (!(rating >= 1 && rating <= 5)) throw new Error("Please choose a rating from 1 to 5.");
    await reviewSchema.create({ clientID: req.userId, rating, comments: String(req.body.comments ?? "").slice(0, 2000) });
    return ok(res, "Review submitted successfully", { navigateToPlayStore: rating >= 3 });
  }),
};
