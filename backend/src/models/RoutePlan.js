const mongoose = require("mongoose");

const routePlanSchema = new mongoose.Schema(
  {
    salesman: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    date: { type: Date, required: true },
    // Each stop tracks its own visited/pending state (and, once visited via a real Visit log,
    // which Visit that was) - so an admin can see "kahan gaya, kahan baaki hai" per plan
    // instead of just a flat list of intended dealers with no outcome. A stop is either
    // auto-completed by visitController.createVisit (a real visit was logged against that
    // party on this plan's date) or manually toggled via routePlanController.toggleStop (the
    // shop was closed, nothing to log, but the salesman did go).
    plannedParties: [
      {
        party: { type: mongoose.Schema.Types.ObjectId, ref: "Ledger", required: true },
        visited: { type: Boolean, default: false },
        visitedAt: { type: Date },
        visit: { type: mongoose.Schema.Types.ObjectId, ref: "Visit" },
        _id: false,
      },
    ],
  },
  { timestamps: true }
);

// getRoutePlans' dominant query shape: a specific salesman's plan for a specific date (either
// self-filtered by a salesman-role user, or looked up by an approver) - was an unindexed
// collection scan before this.
routePlanSchema.index({ salesman: 1, date: 1 });

module.exports = mongoose.model("RoutePlan", routePlanSchema);
