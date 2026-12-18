let validationFunc = require("../../helper_functions/validateBody");
const userSchema = require("../../schemas/user.schema");
const familySchema = require("../../schemas/familyDetails.schema");
const lifestyleSchema = require("../../schemas/lifestyle.schema");
const personalDetailsSchema = require("../../schemas/personalDetails.schema");
const { openPhotos } = require("../../helper_functions/photoAccess");
const { toCodes } = require("../../helper_functions/lookups");
const { checkDob } = require("../../helper_functions/ageLimits");

/** Gender and date of birth must be real and old enough; gender is fixed once the profile is verified. */
const checkIdentity = async (userId, { gender, dob }) => {
  if (gender === undefined && dob === undefined) return;
  if (gender !== undefined && gender !== "M" && gender !== "F") throw new Error("Please select your gender.");
  const current = await personalDetailsSchema.findOne({ clientID: userId }).select("gender dob").lean();
  if (gender !== undefined && current?.gender && gender !== current.gender) {
    const account = await userSchema.findById(userId).select("isVerified").lean();
    if (account?.isVerified) throw new Error("Gender cannot be changed after verification. Please contact support.");
  }
  const birthDate = dob === undefined ? current?.dob : dob;
  if (birthDate !== undefined) checkDob(birthDate, gender || current?.gender);
};

module.exports = {
  updatePersonalDetails: async (req, res) => {
    let body = req.body;
    // let keys = ["gender", "dob", "height", "country", "state", "city"];
    // if (!validationFunc.validateBody(keys, body)) {
    //   return res.status(400).send({
    //     code: "CH400",
    //     status: "failed",
    //     err: "Invalid body. Please try again.",
    //   });
    // }
    try {
      await checkIdentity(req.userId, body || {});
    } catch (err) {
      return res.status(400).send({ code: "CH400", status: "failed", err: err.message });
    }
    try {
      let pdObj={
        gender: body?.gender,
        dob: body?.dob,
        height: body?.height,
        country: body?.country,
        state: body?.state,
        city: body?.city,
        income: body?.income,
        residentialStatus: body?.residentialStatus,
        maritalStatus: body?.maritalStatus,
        occupation: body?.occupation,
        religion: body?.religion,
        cast: body?.cast,
        motherTongue: body?.motherTongue,
        horoscope: body?.horoscope,
        manglik: body?.manglik,
        haveChildren: body?.haveChildren,
        clientID: req.userId,
        aboutMe: body?.aboutMe,
        managedBy: body?.managedBy,
        employed_in: body?.employed_in,
        castNoBar: body?.castNoBar
      }
      if (body.education) {
        pdObj.education = {
          qualification: body.education.qualification,
          otherUGDegree: body.education.otherUGDegree,
        };
      }

      await personalDetailsSchema.findOneAndUpdate(
        { clientID: req.userId }, await toCodes(pdObj), { upsert: true });
      // "About me" from registration belongs to the account.
      if (typeof body.description === "string" && body.description.trim()) {
        await userSchema.updateOne({ _id: req.userId }, { description: body.description.trim().slice(0, 4000) });
      }

      return res.send({
        code: "CH200",
        status: "success",
        message: "Personal details updated successfully!",
      });
    } catch (err) {
      console.error("Personal details:", err.message);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        err: "Some details could not be saved. Please check them and try again.",
      });
    }
  },
  getPersonalDetails: async (req, res) => {
    try{
      let pd = await personalDetailsSchema
      .findOne({ clientID: req.userId  })
      .select({ _id: 0, clientID: 0 });
    return res.send({
      code: "CH200",
      status: "success",
      data: pd,
    }); 
    } catch(e) {
      console.error(e);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        e,
      });
    }
  },
  editProfile: async (req, res) => {
    try {
      let id = req.userId, body = req.body;
      if (body.section == "basic") {
        let personalDetailsbody = {
          "cast": body?.cast,
          "height": body?.height,
          "country": body?.country,
          "state": body?.state,
          "city": body?.city,
          "religion": body?.religion,
          "residentialStatus": body?.residentialStatus,
          "income": body?.income,
          "motherTongue": body?.motherTongue
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id }, await toCodes(personalDetailsbody))
      }
      else if (body.section == "critical") {
        try {
          await checkIdentity(id, { dob: body?.dob ?? null });
        } catch (err) {
          return res.status(400).send({ code: "CH400", status: "failed", err: err.message });
        }
        let personalDetailsbody = {
          "dob": new Date(body?.dob)
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id  }, await toCodes(personalDetailsbody))
      }
      else if (body.section == "about") {
        let userDetailsbody = {
          "description": body?.description
        }
        let personalDetailsbody = {
          "managedBy": body?.managedBy,
          "bodyType": body?.bodyType,
          "thalassemia": body?.thalassemia,
          "hivPositive": body?.hivPositive,
          "disability": body?.disability,
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id  }, await toCodes(personalDetailsbody))
        let updateUserData = await userSchema.updateOne({ "_id": id }, userDetailsbody)
      }
      else if (body.section == "education") {
        let personalDetailsbody = {
          "education.qualification": body?.qualification,
          "education.otherUGDegree": body?.otherUGDegree,
          "education.aboutEducation": body?.aboutEducation,
          "education.school": body?.school,
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id }, await toCodes(personalDetailsbody))
      }
      else if (body.section == "career") {
        let personalDetailsbody = {
          "aboutMyCareer": body?.aboutMyCareer,
          "employed_in": body?.employed_in,
          "occupation": body?.occupation,
          "organisationName": body?.organisationName,
          "interestedInSettlingAbroad":body?.interestedInSettlingAbroad
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id }, await toCodes(personalDetailsbody))
      }
      else if (body.section == "family") {
        let familyDetailsbody = {
          "clientID": id,
          "familyStatus": body?.familyStatus,
          "familyValues": body?.familyValues,
          "familyType": body?.familyType,
          "familyIncome": body?.familyIncome,
          "fatherOccupation": body?.fatherOccupation,
          "motherOccupation": body?.motherOccupation,
          "brothers": body?.brothers,
          "marriedBrothers": body?.marriedBrothers,
          "sisters": body?.sisters,
          "marriedSisters": body?.marriedSisters,
          "gothra": body?.gothra,
          "livingWithParents": body?.livingWithParents,
          "familyBasedOutOf": body?.familyBasedOutOf,
          "aboutMyFamily": body?.aboutMyFamily
        }
        let updateData = await familySchema.updateOne({ "clientID": id }, familyDetailsbody, { upsert: true })
      }
      else if (body.section == "contact") {
        let contactDetailsbody = {
          "email": body?.email,
          "alternateEmail": body?.alternateEmail,
          "altMobileNumber": body?.altMobileNumber,
          "landline": body?.landline
        }
        let updateData = await userSchema.updateOne({ "_id": id }, contactDetailsbody)
      }
      else if (body.section == "horoscope") {
        let kundaliDetailsbody = {
          "rashi": body?.rashi,
          "nakshatra": body?.nakshatra,
          "manglik": body?.manglik,
          "horoscope": body?.horoscope,
          "countryOfBirth": body?.countryOfBirth,
          "cityOfBirth": body?.cityOfBirth,
          "stateOfBirth": body?.stateOfBirth,
          "timeOfBirth": body?.timeOfBirth,
        }
        let updateData = await personalDetailsSchema.updateOne({ "clientID": id }, await toCodes(kundaliDetailsbody))
      }
      else if (body.section == "lifestyle") {
        let lifestyleDetailsbody = {
          "clientID": id,
          "habits": body?.habits,
          "assets": body?.assets,
          "movies": body?.movies,
          "languages": body?.languages,
          "foodICook": body?.foodICook,
          "hobbies": body?.hobbies,
          "interest": body?.interest,
          "books": body?.books,
          "dress": body?.dress,
          "sports": body?.sports,
          "cuisine": body?.cuisine,
          "favRead": body?.favRead,
          "favTVShow": body?.favTVShow,
          "vacayDestination": body?.vacayDestination,
          "dietaryHabits": body?.dietaryHabits,
          "drinkingHabits": body?.drinkingHabits,
          "smokingHabits": body?.smokingHabits,
          "openToPets": body?.openToPets,
          "ownAHouse": body?.ownAHouse,
          "ownACar": body?.ownACar,
          "foodICook": body?.foodICook,
          "favMusic": body?.favMusic,
        }
        let updateData = await lifestyleSchema.updateOne({ "clientID": id }, lifestyleDetailsbody, { upsert: true })
      }
      else {
        throw new Error("Invalid section type.");
      }
      return res.send({
        code: "CH200",
        status: "success",
        message: "User details updated successfully.",
      });
    } catch (e) {
      console.error(e);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        err: e?.message ? e?.message : e
      });
    }
  },
  /** Saves the member's "Add interests" picks: up to 5 short keys such as "gym" or "meditation". */
  saveVibes: async (req, res) => {
    try {
      const vibes = req.body?.vibes;
      const valid = Array.isArray(vibes) && vibes.length <= 5 && vibes.every((v) => typeof v === "string" && /^[a-z_]{2,30}$/.test(v));
      if (!valid) return res.status(400).send({ code: "CH400", status: "failed", err: "Pick up to 5 interests." });
      const unique = [...new Set(vibes)];
      await lifestyleSchema.updateOne({ clientID: req.userId }, { $set: { vibes: unique } }, { upsert: true });
      res.send({ code: "CH200", status: "success", message: "Interests saved.", vibes: unique });
    } catch (error) {
      console.error("saveVibes:", error.message);
      res.status(400).send({ code: "CH400", status: "failed", err: "Could not save your interests. Please try again." });
    }
  },

  getUserProfileData: async (req, res) => {
    try {
      let id = req.userId;
      const [userData, familyData, lifeStyleData, personalDetailsData] = await Promise.all([
        userSchema.findById(id).select("name heartsId profilePic photoPrivacy photoRequests description email phoneNumber alternateEmail altMobileNumber landline").lean(),
        familySchema.findOne({ clientID: id }).lean(),
        lifestyleSchema.findOne({ clientID: id }).lean(),
        personalDetailsSchema.findOne({ clientID: id }).lean(),
      ]);
      let result = {
        "miscellaneous":{
          "country":personalDetailsData?.country,
          "state":personalDetailsData?.state,
          "residentialStatus": personalDetailsData?.residentialStatus,
          "city":personalDetailsData?.city,
          "heartsId":userData?.heartsId,
          "profilePic": openPhotos(userData),
          "photoPrivacy": userData?.photoPrivacy || "all",
          "photoRequests": userData?.photoRequests?.length || 0
        },
        "basic": {
          "cast": personalDetailsData?.cast,
          "height": personalDetailsData?.height,
          "country": personalDetailsData?.country,
          "state": personalDetailsData?.state,
          "city": personalDetailsData?.city,
          "religion": personalDetailsData?.religion,
          "residentialStatus": personalDetailsData?.residentialStatus,
          "name":userData?.name,
          "gender":personalDetailsData?.gender,
          "income":personalDetailsData?.income,
          "motherTongue":personalDetailsData?.motherTongue
        },
        "critical": {
          "dob": personalDetailsData?.dob,
          "maritalStatus": personalDetailsData?.maritalStatus
        },
        "about": {
          "managedBy": personalDetailsData?.managedBy,
          "description": userData?.description,
          "disability": personalDetailsData?.disability,
          "bodyType": personalDetailsData?.bodyType,
          "thalassemia": personalDetailsData?.thalassemia,
          "hivPositive": personalDetailsData?.hivPositive
        },
        "education": {
          "qualification": personalDetailsData?.education?.qualification,
          "otherUGDegree": personalDetailsData?.education?.otherUGDegree,
          "aboutEducation": personalDetailsData?.education?.aboutEducation,
          "school": personalDetailsData?.education?.school,
        },
        "career": {
          "aboutMyCareer": personalDetailsData?.aboutMyCareer,
          "employed_in": personalDetailsData?.employed_in,
          "occupation": personalDetailsData?.occupation,
          "organisationName": personalDetailsData?.organisationName,
          "interestedInSettlingAbroad": personalDetailsData?.interestedInSettlingAbroad,
        },
        "family": {
          "familyStatus": familyData?.familyStatus,
          "familyValues": familyData?.familyValues,
          "familyType": familyData?.familyType,
          "familyIncome": familyData?.familyIncome,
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
        "contact": {
          "email": userData?.email,
          "phoneNumber": userData?.phoneNumber,
          "alternateEmail": userData?.alternateEmail,
          "altMobileNumber": userData?.altMobileNumber,
          "landline": userData?.landline,
        },
        "horoscope": {
          "rashi": personalDetailsData?.rashi,
          "nakshatra": personalDetailsData?.nakshatra,
          "manglik": personalDetailsData?.manglik,
          "horoscope": personalDetailsData?.horoscope,
          "countryOfBirth": personalDetailsData?.countryOfBirth,
          "stateOfBirth": personalDetailsData?.stateOfBirth,
          "cityOfBirth": personalDetailsData?.cityOfBirth,
          "timeOfBirth": personalDetailsData?.timeOfBirth
        },
        "lifeStyleData": {
          "vibes": lifeStyleData?.vibes || [],
          "prompts": require("../../services/members/prompts").withText(lifeStyleData?.prompts),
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
          "favMusic": lifeStyleData?.favMusic,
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
        err: e?.message ? e?.message : e
      });
    }
  }
};
