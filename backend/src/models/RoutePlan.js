const mongoose = require("mongoose");

const routePlanSchema = new mongoose.Schema(
  {
    salesman: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    date: { type: Date, required: true },
    plannedParties: [{ type: mongoose.Schema.Types.ObjectId, ref: "Ledger" }],
  },
  { timestamps: true }
);

// getRoutePlans' dominant query shape: a specific salesman's plan for a specific date (either
// self-filtered by a salesman-role user, or looked up by an approver) - was an unindexed
// collection scan before this.
routePlanSchema.index({ salesman: 1, date: 1 });

module.exports = mongoose.model("RoutePlan", routePlanSchema);
