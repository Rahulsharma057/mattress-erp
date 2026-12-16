const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const validate = require("../middleware/validate");
const { createGRNValidator } = require("../validators/grnValidators");
const { createGRN, getGRNs, getGRNById, cancelGRN } = require("../controllers/grnController");

// Same roles as Purchase (super_admin/admin) plus floor_manager, who is the one who actually
// verifies physical receipt on a real warehouse floor - unlike the Purchase Bill itself
// (pricing/GST/payable), which stays admin/super_admin-only.
router.use(protect, allowRoles("super_admin", "admin", "floor_manager"));

router.route("/").get(getGRNs).post(createGRNValidator, validate, createGRN);
router.get("/:id", getGRNById);
router.put("/:id/cancel", cancelGRN);

module.exports = router;
