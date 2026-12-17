const asyncHandler = require("express-async-handler");
const RoutePlan = require("../models/RoutePlan");
const { findStop } = require("../utils/routePlanStops");

const POPULATE_PLAN = (query) =>
  query
    .populate("salesman", "name")
    .populate("plannedParties.party", "name address mobile")
    .populate("plannedParties.visit", "remarks collectionAmount visitTime");

const createRoutePlan = asyncHandler(async (req, res) => {
  const salesman = req.user.role === "salesman" ? req.user._id : req.body.salesman;
  const plannedParties = (req.body.plannedParties || []).map((party) => ({ party }));
  const plan = await RoutePlan.create({ salesman, date: req.body.date, plannedParties });
  const populated = await POPULATE_PLAN(RoutePlan.findById(plan._id)).lean();
  res.status(201).json(populated);
});

const getRoutePlans = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === "salesman") filter.salesman = req.user._id;
  else if (req.query.salesman) filter.salesman = req.query.salesman;
  if (req.query.date) filter.date = req.query.date;

  const plans = await POPULATE_PLAN(RoutePlan.find(filter))
    .sort({ date: -1 })
    .limit(500)
    .lean();
  res.json(plans);
});

// @desc Manually check a stop as visited/pending - lets a salesman mark "dukaan band thi,
//       gaya tha par log karne ko kuch nahi tha" without needing a real Visit record, and
//       lets an admin correct a mistake on anyone's plan.
// @route PUT /api/salesman/route-plans/:id/stops/:partyId
// @body { visited: boolean }
const toggleRoutePlanStop = asyncHandler(async (req, res) => {
  const plan = await RoutePlan.findById(req.params.id);
  if (!plan) {
    res.status(404);
    throw new Error("Route plan not found");
  }
  if (req.user.role === "salesman" && String(plan.salesman) !== String(req.user._id)) {
    res.status(403);
    throw new Error("You can only update your own route plan");
  }

  const stop = findStop(plan.plannedParties, req.params.partyId);
  if (!stop) {
    res.status(404);
    throw new Error("This dealer is not on this route plan");
  }

  stop.visited = !!req.body.visited;
  stop.visitedAt = stop.visited ? new Date() : undefined;
  if (!stop.visited) stop.visit = undefined; // unchecking also clears any auto-linked visit

  await plan.save();
  const populated = await POPULATE_PLAN(RoutePlan.findById(plan._id)).lean();
  res.json(populated);
});

module.exports = { createRoutePlan, getRoutePlans, toggleRoutePlanStop };
