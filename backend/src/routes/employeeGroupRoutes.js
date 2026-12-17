const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const validate = require("../middleware/validate");
const { createEmployeeGroupValidator, markGroupAttendanceValidator } = require("../validators/hrValidators");
const { createGroup, getGroups, deleteGroup, markGroupAttendance } = require("../controllers/employeeGroupController");

router.use(protect);
// Pure admin/management tool - not something floor_manager/employee/salesman should see.
router.use(allowRoles("super_admin", "admin"));

router.route("/")
  .get(getGroups)
  .post(createEmployeeGroupValidator, validate, createGroup);
router.delete("/:id", deleteGroup);
router.post("/:id/mark-attendance", markGroupAttendanceValidator, validate, markGroupAttendance);

module.exports = router;
