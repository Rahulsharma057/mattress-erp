const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const validate = require("../middleware/validate");
const { markAttendanceValidator } = require("../validators/hrValidators");
const { markAttendance, getAttendance, getAttendanceSummary } = require("../controllers/attendanceController");

router.use(protect);

// GET here is open to every staff-facing role, but getAttendance/getAttendanceSummary force
// a non-privileged caller (employee/salesman) to their own Employee record regardless of any
// ?employee= they pass - see utils/ownershipScope.js.
const ATTENDANCE_READ_ROLES = ["super_admin", "admin", "floor_manager", "employee", "salesman"];

router.get("/summary", allowRoles(...ATTENDANCE_READ_ROLES), getAttendanceSummary);
router.route("/")
  .get(allowRoles(...ATTENDANCE_READ_ROLES), getAttendance)
  .post(allowRoles("super_admin", "admin", "floor_manager"), markAttendanceValidator, validate, markAttendance);

module.exports = router;
