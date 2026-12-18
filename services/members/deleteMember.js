const schema = (name) => require(`../../schemas/${name}.schema`);
const { removeMemberFiles } = require("./memberFiles");

/**
 * Deletes a member. The account and personal details are first copied to the "deleted" collections,
 * so that the admin panel can show who left and why. This is the hard delete: once the records are gone,
 * the member's photos and ID proof are removed from storage too (in the background; see memberFiles.js).
 * The archived copy keeps no photo, ID-proof or badge file names (badge status is kept), because those files no longer exist.
 * Hiding a profile (privacy.hideProfile) does not come here and keeps everything.
 * Returns { files }: a promise of what was removed, for tests and logs; callers need not wait for it.
 */
async function deleteMember(userId, { reasonForDeletion, deletionComment, deletedBy = "member" } = {}) {
  const user = await schema("user").findById(userId).lean();
  if (!user) throw new Error("User not found. Please contact admin.");
  if (user.role === "admin") throw new Error("An admin account cannot be deleted here.");

  const { _id, profilePic = [], badgeVerification, ...account } = user;
  if (badgeVerification) {
    const { docFile, selfieFile, ...badge } = badgeVerification;
    account.badgeVerification = badge;
  }
  await schema("deletedUser").findByIdAndUpdate(_id, { ...account, reasonForDeletion, deletionComment, deletedBy, deletedAt: new Date() }, { upsert: true });
  const personal = await schema("personalDetails").findOne({ clientID: _id }).lean();
  const srcm = await schema("srcmDetails").findOne({ clientID: _id }).select("srcmIdFilename").lean();
  if (personal) {
    const { _id: ignored, ...details } = personal;
    await schema("deletedPersonalDetails").findByIdAndUpdate(_id, details, { upsert: true });
  }

  const own = { clientID: _id };
  await Promise.all([
    schema("interest").deleteMany({ $or: [{ requester_id: _id }, { receiver_id: _id }] }),
    schema("lifestyle").deleteMany(own),
    schema("partnerPreference").deleteMany(own),
    schema("personalDetails").deleteMany(own),
    schema("srcmDetails").deleteMany(own),
    schema("familyDetails").deleteMany(own),
    schema("notification").deleteMany(own),
    // Conversations: every message sent or received, and the record of who started a chat with whom.
    schema("chat").deleteMany({ $or: [{ sender_id: _id }, { receiver_id: _id }] }),
    schema("chatInitiation").deleteMany({ $or: [{ initiator_id: _id }, { receiver_id: _id }] }),
  ]);
  await schema("user").deleteOne({ _id });

  const files = removeMemberFiles({
    photos: profilePic.map(({ s3Link }) => s3Link).filter(Boolean),
    idProofs: [srcm?.srcmIdFilename, badgeVerification?.docFile, badgeVerification?.selfieFile].filter(Boolean),
  }).then((removed) => {
    console.log(`[delete] member ${_id}: removed ${removed.photos} photo(s) and ${removed.idProofs} ID proof(s)` +
      (removed.kept ? `, kept ${removed.kept} shared` : "") + (removed.failed ? `, ${removed.failed} failed` : ""));
    return removed;
  });
  return { files };
}

module.exports = { deleteMember };
