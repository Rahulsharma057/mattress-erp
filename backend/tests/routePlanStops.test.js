const test = require("node:test");
const assert = require("node:assert/strict");
const { findStop, dayRangeFor } = require("../src/utils/routePlanStops");

test("findStop matches a raw ObjectId-shaped party reference", () => {
  const plannedParties = [{ party: "p1", visited: false }, { party: "p2", visited: true }];
  assert.equal(findStop(plannedParties, "p2"), plannedParties[1]);
});

test("findStop matches a populated {_id,...} party doc", () => {
  const plannedParties = [{ party: { _id: "p1", name: "Dealer A" }, visited: false }];
  assert.equal(findStop(plannedParties, "p1"), plannedParties[0]);
});

test("findStop returns undefined when the party isn't on the plan", () => {
  const plannedParties = [{ party: "p1", visited: false }];
  assert.equal(findStop(plannedParties, "someone-else"), undefined);
});

test("dayRangeFor spans exactly one UTC calendar day", () => {
  const { dayStart, dayEnd } = dayRangeFor("2026-12-17T15:42:00.000Z");
  assert.equal(dayStart.toISOString(), "2026-12-17T00:00:00.000Z");
  assert.equal(dayEnd.toISOString(), "2026-12-18T00:00:00.000Z");
});

test("dayRangeFor matches the same UTC-midnight cast createRoutePlan uses for an ISO date string", () => {
  // createRoutePlan stores `date` straight from new Date("2026-12-17") (an ISO date-only
  // string) - this must land exactly on dayRangeFor's dayStart for a visit logged that day.
  const storedPlanDate = new Date("2026-12-17");
  const { dayStart } = dayRangeFor("2026-12-17T09:00:00.000Z");
  assert.equal(storedPlanDate.getTime(), dayStart.getTime());
});
