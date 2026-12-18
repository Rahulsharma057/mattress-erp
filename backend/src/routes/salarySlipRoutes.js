const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const { generateSalarySlipValidator } = require("../validators/hrValidators");
const validate = require("../middleware/validate");
const { generateSalarySlip, getSalarySlips, paySalarySlip } = require("../controllers/salarySlipController");

router.use(protect);

router.post("/generate", allowRoles("super_admin", "admin"), generateSalarySlipValidator, validate, generateSalarySlip);
// getSalarySlips forces a non-privileged caller (employee/salesman) to their own Employee
// record regardless of any ?employee= they pass - see utils/ownershipScope.js.
router.get("/", allowRoles("super_admin", "admin", "employee", "salesman"), getSalarySlips);
router.put("/:id/pay", allowRoles("super_admin", "admin"), paySalarySlip);

module.exports = router;
