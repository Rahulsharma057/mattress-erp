const asyncHandler = require("express-async-handler");
const Employee = require("../models/Employee");
const EmployeeGroup = require("../models/EmployeeGroup");
const Attendance = require("../models/Attendance");
const { buildAttendanceUpserts } = require("../utils/employeeGroupAttendance");

// @desc Create an ad-hoc employee group for bulk attendance marking.
// @route POST /api/employee-groups
// @body { name, members: [employeeId] }
const createGroup = asyncHandler(async (req, res) => {
  const { name, members } = req.body;

  const validCount = await Employee.countDocuments({ _id: { $in: members } });
  if (validCount !== members.length) {
    res.status(400);
    throw new Error("One or more selected employees could not be found");
  }

  const group = await EmployeeGroup.create({ name, members, createdBy: req.user._id });
  const populated = await group.populate("members", "name shortName");
  res.status(201).json(populated);
});

// @desc List all employee groups with their members populated for display.
// @route GET /api/employee-groups
const getGroups = asyncHandler(async (req, res) => {
  const groups = await EmployeeGroup.find().populate("members", "name shortName").sort({ createdAt: -1 }).lean();
  res.json(groups);
});

// @desc Delete a group. This only removes the grouping itself - any Attendance records
//       already marked through it are independent documents and are untouched.
// @route DELETE /api/employee-groups/:id
const deleteGroup = asyncHandler(async (req, res) => {
  const group = await EmployeeGroup.findByIdAndDelete(req.params.id);
  if (!group) {
    res.status(404);
    throw new Error("Group not found");
  }
  res.json({ message: "Group deleted" });
});

// @desc Mark the SAME attendance values for every member of a group in one action. Reuses
//       the exact upsert-by-{employee,date} semantics markAttendance uses individually, so
//       running this twice for the same date EDITS every member's entry in place instead of
//       duplicating it - no transaction needed (attendance isn't financial data), but any
//       member that fails is reported by id rather than silently dropped.
// @route POST /api/employee-groups/:id/mark-attendance
// @body { date, status, shift?, workingHours?, overtimeHours? }
const markGroupAttendance = asyncHandler(async (req, res) => {
  const group = await EmployeeGroup.findById(req.params.id);
  if (!group) {
    res.status(404);
    throw new Error("Group not found");
  }

  const { date, status, shift, workingHours, overtimeHours } = req.body;
  const ops = buildAttendanceUpserts({
    memberIds: group.members, date, status, shift, workingHours, overtimeHours, markedBy: req.user._id,
  });

  const failed = [];
  let marked = 0;
  for (const op of ops) {
    try {
      await Attendance.findOneAndUpdate(op.filter, op.update, { upsert: true, runValidators: true });
      marked += 1;
    } catch (err) {
      failed.push({ employee: String(op.filter.employee), reason: err.message });
    }
  }

  res.status(failed.length ? 207 : 201).json({ group: group.name, date, marked, total: ops.length, failed });
});

module.exports = { createGroup, getGroups, deleteGroup, markGroupAttendance };
