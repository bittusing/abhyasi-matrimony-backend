const schema = (name) => require(`../../schemas/${name}.schema`);

/**
 * Deletes a member. The account and personal details are first copied to the "deleted" collections,
 * so that the admin panel can show who left and why.
 */
async function deleteMember(userId, { reasonForDeletion, deletionComment, deletedBy = "member" } = {}) {
  const user = await schema("user").findById(userId).lean();
  if (!user) throw new Error("User not found. Please contact admin.");
  if (user.role === "admin") throw new Error("An admin account cannot be deleted here.");

  const { _id, ...account } = user;
  await schema("deletedUser").findByIdAndUpdate(_id, { ...account, reasonForDeletion, deletionComment, deletedBy, deletedAt: new Date() }, { upsert: true });
  const personal = await schema("personalDetails").findOne({ clientID: _id }).lean();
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
  ]);
  await schema("user").deleteOne({ _id });
}

module.exports = { deleteMember };
