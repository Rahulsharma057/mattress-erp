const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const { listSalesmen, getSalesmanActivity } = require("../controllers/salesmanDashboardController");

// Admin-only read-only view of a salesman's activity - see controller for exactly what's
// aggregated and why. Distinct from /api/salesman (the salesman's own working app).
router.use(protect, allowRoles("super_admin", "admin"));

router.get("/salesmen", listSalesmen);
router.get("/:salesmanId/activity", getSalesmanActivity);

module.exports = router;
