const asyncHandler = require("express-async-handler");
const User = require("../models/User");
const Ledger = require("../models/Ledger");
const Visit = require("../models/Visit");
const SalesBill = require("../models/SalesBill");
const Collection = require("../models/Collection");
const ExpenseClaim = require("../models/ExpenseClaim");
const RoutePlan = require("../models/RoutePlan");
const { buildMonthBuckets, monthKey } = require("../utils/salesmanActivityBuckets");

const MONTHS_BACK = 6;

const toMap = (rows, valueKey) => {
  const map = new Map();
  rows.forEach((r) => map.set(monthKey(r._id.y, r._id.m), r[valueKey]));
  return map;
};

// @desc List every salesman (for the admin Salesman Dashboard's picker).
// @route GET /api/salesman-dashboard/salesmen
const listSalesmen = asyncHandler(async (req, res) => {
  const salesmen = await User.find({ role: "salesman" }).select("name email").sort({ name: 1 });
  res.json(salesmen);
});

// @desc Per-salesman activity summary for the admin Salesman Dashboard - a monthly time
//       series (visits logged, sales value, collections, expense claims) over the last 6
//       months, plus a few live counts. Read-only, aggregates existing collections by their
//       already-indexed `salesman` field - nothing new is stored anywhere.
// @route GET /api/salesman-dashboard/:salesmanId/activity
const getSalesmanActivity = asyncHandler(async (req, res) => {
  const { salesmanId } = req.params;
  const salesman = await User.findOne({ _id: salesmanId, role: "salesman" }).select("name email");
  if (!salesman) {
    res.status(404);
    throw new Error("Salesman not found");
  }

  const buckets = buildMonthBuckets(MONTHS_BACK);
  const rangeStart = new Date(buckets[0].year, buckets[0].month - 1, 1);

  const [visitsByMonth, salesByMonth, collectionsByMonth, claimsByMonth, dealersAssigned, pendingExpenseClaims, pendingStopsAgg] =
    await Promise.all([
      Visit.aggregate([
        { $match: { salesman: salesman._id, visitTime: { $gte: rangeStart } } },
        { $group: { _id: { y: { $year: "$visitTime" }, m: { $month: "$visitTime" } }, count: { $sum: 1 } } },
      ]),
      SalesBill.aggregate([
        { $match: { salesman: salesman._id, date: { $gte: rangeStart }, status: { $ne: "cancelled" }, billType: { $ne: "sale_order" } } },
        { $group: { _id: { y: { $year: "$date" }, m: { $month: "$date" } }, total: { $sum: "$totalAmount" } } },
      ]),
      Collection.aggregate([
        { $match: { salesman: salesman._id, date: { $gte: rangeStart }, status: { $ne: "rejected" } } },
        { $group: { _id: { y: { $year: "$date" }, m: { $month: "$date" } }, total: { $sum: "$amount" } } },
      ]),
      ExpenseClaim.aggregate([
        { $match: { salesman: salesman._id, date: { $gte: rangeStart } } },
        { $group: { _id: { y: { $year: "$date" }, m: { $month: "$date" } }, count: { $sum: 1 } } },
      ]),
      Ledger.countDocuments({ salesman: salesman._id, entityType: "dealer" }),
      ExpenseClaim.countDocuments({ salesman: salesman._id, status: { $in: ["pending", "admin_approved"] } }),
      RoutePlan.aggregate([
        { $match: { salesman: salesman._id, date: { $lte: new Date() } } },
        { $unwind: "$plannedParties" },
        { $match: { "plannedParties.visited": false } },
        { $count: "count" },
      ]),
    ]);

  const visitsMap = toMap(visitsByMonth, "count");
  const salesMap = toMap(salesByMonth, "total");
  const collectionsMap = toMap(collectionsByMonth, "total");
  const claimsMap = toMap(claimsByMonth, "count");

  const timeline = buckets.map(({ year, month }) => {
    const key = monthKey(year, month);
    return {
      period: key,
      visits: visitsMap.get(key) || 0,
      salesValue: salesMap.get(key) || 0,
      collectionsAmount: collectionsMap.get(key) || 0,
      expenseClaimsCount: claimsMap.get(key) || 0,
    };
  });

  res.json({
    salesman: { _id: salesman._id, name: salesman.name, email: salesman.email },
    timeline,
    summary: {
      dealersAssigned,
      pendingExpenseClaims,
      pendingRouteStops: pendingStopsAgg[0]?.count || 0,
    },
  });
});

module.exports = { listSalesmen, getSalesmanActivity };
