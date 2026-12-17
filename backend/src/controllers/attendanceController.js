const asyncHandler = require("express-async-handler");
const Attendance = require("../models/Attendance");
const { resolveEmployeeFilter } = require("../utils/ownershipScope");

const ATTENDANCE_PRIVILEGED_ROLES = ["super_admin", "admin", "floor_manager"];

// @desc Mark/create daily attendance entry
const markAttendance = asyncHandler(async (req, res) => {
  const { employee, date, status, shift, checkIn, checkOut, workingHours, overtimeHours } = req.body;

  // upsert by {employee, date} - calling this again for a day already marked EDITS it in
  // place (e.g. adding overtime hours that were only known later) rather than duplicating.
  const entry = await Attendance.findOneAndUpdate(
    { employee, date },
    { status, shift, checkIn, checkOut, workingHours, overtimeHours, markedBy: req.user._id },
    { new: true, upsert: true, runValidators: true }
  );

  res.status(201).json(entry);
});

// @desc Get attendance log, filterable by employee/date range. A non-privileged caller
//       (employee/salesman) can only ever get their OWN attendance - the employee filter is
//       derived from their own linked Employee profile (req.user.employee), never trusted
//       from the query string, so passing someone else's id here cannot leak their records.
const getAttendance = asyncHandler(async (req, res) => {
  const employeeFilter = resolveEmployeeFilter({
    role: req.user.role,
    privilegedRoles: ATTENDANCE_PRIVILEGED_ROLES,
    ownEmployeeId: req.user.employee,
    requestedEmployeeId: req.query.employee,
  });
  if (employeeFilter === null) return res.json([]); // self-scoped caller with no Employee profile linked

  const filter = { ...employeeFilter };
  if (req.query.from || req.query.to) {
    filter.date = {};
    if (req.query.from) filter.date.$gte = new Date(req.query.from);
    if (req.query.to) filter.date.$lte = new Date(req.query.to);
  }

  const logs = await Attendance.find(filter).populate("employee", "name shortName").sort({ date: -1 }).limit(500).lean();
  res.json(logs);
});

// @desc Attendance summary per employee for a given month/year (for salary computation).
//       Same ownership rule as getAttendance - a self-scoped caller always gets their own
//       summary regardless of any ?employee= they pass.
const getAttendanceSummary = asyncHandler(async (req, res) => {
  const { month, year } = req.query;
  const employeeFilter = resolveEmployeeFilter({
    role: req.user.role,
    privilegedRoles: ATTENDANCE_PRIVILEGED_ROLES,
    ownEmployeeId: req.user.employee,
    requestedEmployeeId: req.query.employee,
  });
  const employee = employeeFilter ? employeeFilter.employee : null;

  if (!employee || !month || !year) {
    res.status(400);
    throw new Error("employee, month and year are required");
  }

  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59);

  const logs = await Attendance.find({ employee, date: { $gte: start, $lte: end } });

  const summary = logs.reduce(
    (acc, log) => {
      acc.totalDays += 1;
      if (log.status === "present") acc.presentDays += 1;
      if (log.status === "half_day") acc.presentDays += 0.5;
      if (log.status === "absent") acc.absentDays += 1;
      if (log.status === "leave") acc.leaveDays += 1;
      acc.overtimeHours += log.overtimeHours || 0;
      return acc;
    },
    { totalDays: 0, presentDays: 0, absentDays: 0, leaveDays: 0, overtimeHours: 0 }
  );

  res.json(summary);
});

module.exports = { markAttendance, getAttendance, getAttendanceSummary };
