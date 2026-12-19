let preferenceSchema = require("../../schemas/partnerPreference.schema");
const { toCodes } = require("../../helper_functions/lookups");
const { castePreferenceOn } = require("../../services/settings");

module.exports = {
  updatePreferenceDetails: async (req, res) => {
    let body = req.body;
    try {
      const { age, height, income, country, residentialStatus, occupation, maritalStatus, religion, education, horoscope, motherTongue, manglik } = body;
      // The website and the app send the partner's caste as `caste`; it is stored as `cast`.
      const cast = body.cast ?? body.caste;
      const preference = await toCodes({ age, height, income, country, residentialStatus, occupation, maritalStatus, religion, cast, education, horoscope, motherTongue, manglik });
      // With caste preference switched off, a caste sent is ignored and the saved one stays for when it is back on.
      if (cast === undefined || !(await castePreferenceOn())) delete preference.cast;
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
      let data = pd;
      if (pd) {
        // `caste` repeats `cast` for the website and the app, which read that name. Neither is sent while
        // caste preference is switched off.
        const { cast, ...rest } = pd.toObject();
        data = (await castePreferenceOn()) ? { ...rest, cast, caste: cast } : rest;
      }
      return res.send({
        code: "CH200",
        status: "success",
        data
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
