// Builds the last N {year, month} buckets ending at the current month, oldest first - so a
// salesman with zero activity in a given month still shows a 0 bar on the chart instead of a
// gap (see controllers/salesmanDashboardController.getSalesmanActivity, which fills these
// buckets from several aggregation pipelines keyed by the same monthKey).
const buildMonthBuckets = (monthsBack, now = new Date()) => {
  const buckets = [];
  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
  }
  return buckets;
};

const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

module.exports = { buildMonthBuckets, monthKey };
