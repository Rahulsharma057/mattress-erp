const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const { createAdvanceValidator } = require("../validators/hrValidators");
const validate = require("../middleware/validate");
const { createAdvance, getEmployeeAdvances } = require("../controllers/employeeAdvanceController");

router.use(protect);

router.post("/", allowRoles("super_admin", "admin"), createAdvanceValidator, validate, createAdvance);
// getEmployeeAdvances forces a non-privileged caller (employee/salesman) to their own
// Employee record regardless of any ?employee= they pass - see utils/ownershipScope.js.
router.get("/", allowRoles("super_admin", "admin", "employee", "salesman"), getEmployeeAdvances);

module.exports = router;
