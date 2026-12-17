// Shared by routePlanController.toggleRoutePlanStop and visitController's auto-complete -
// finds the stop for a given party within a plan's plannedParties array, matching on the
// party's id whether it's already populated (a {_id,...} doc) or still a raw ObjectId.
const findStop = (plannedParties, partyId) =>
  plannedParties.find((p) => String(p.party?._id || p.party) === String(partyId));

// createRoutePlan casts `date` straight from an ISO "YYYY-MM-DD" string (UTC midnight) - so a
// visit's calendar day, for matching against that same stored value, must be computed the
// same way: the UTC calendar day of the visit's timestamp, not the server's local day.
const dayRangeFor = (timestamp) => {
  const dayStart = new Date(new Date(timestamp).toISOString().slice(0, 10));
  return { dayStart, dayEnd: new Date(dayStart.getTime() + 24 * 60 * 60 * 1000) };
};

module.exports = { findStop, dayRangeFor };
