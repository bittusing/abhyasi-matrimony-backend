let preferenceSchema = require("../../schemas/partnerPreference.schema");
const { toCodes } = require("../../helper_functions/lookups");

module.exports = {
  updatePreferenceDetails: async (req, res) => {
    let body = req.body;
    try {
      const { age, height, income, country, residentialStatus, occupation, maritalStatus, religion, cast, education, horoscope, motherTongue, manglik } = body;
      const preference = await toCodes({ age, height, income, country, residentialStatus, occupation, maritalStatus, religion, cast, education, horoscope, motherTongue, manglik });
      await preferenceSchema.findOneAndUpdate({ clientID: req.userId }, preference, { upsert: true });
      return res.send({
        code: "CH200",
        status: "success",
        message: "Partner preferences updated successfully!",
      });
    } catch (err) {
      console.error("Partner preference:", err.message);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        err: "Your preference could not be saved. Please try again.",
      });
    }
  },
  getPreferenceDetails: async (req,res)=>{
    try{
      let pd= await preferenceSchema.findOne({clientID:req.userId})
      .select({'_id':0,'clientID':0})
      return res.send({
        code: "CH200",
        status: "success",
        data:pd
      }) 
    } catch(e) {
      console.error(e);
      return res.status(400).send({
        code: "CH400",
        status: "failed",
        e,
      });
    }
  }
};
