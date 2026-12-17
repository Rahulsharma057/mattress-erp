const asyncHandler = require("express-async-handler");
const Employee = require("../models/Employee");
const EmployeeAdvance = require("../models/EmployeeAdvance");
const { resolveEmployeeFilter } = require("../utils/ownershipScope");
const { computeOutstandingBalance } = require("../utils/employeeAdvanceCalc");

const ADVANCE_PRIVILEGED_ROLES = ["super_admin", "admin"];

// @desc Record that an employee was given a cash advance (super_admin/admin only - this is
//       money actually handed out, not a self-service request).
// @route POST /api/employee-advances
// @body { employee, amount, remarks?, date? }
const createAdvance = asyncHandler(async (req, res) => {
  const { employee: employeeId, amount, remarks, date } = req.body;

  const employee = await Employee.findById(employeeId);
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }

  const advance = await EmployeeAdvance.create({
    employee: employeeId, type: "advance", amount,
    date: date ? new Date(date) : new Date(),
    remarks, createdBy: req.user._id,
  });

  res.status(201).json(advance);
});

// @desc List an employee's advance/recovery history plus their current outstanding balance.
//       A self-scoped caller (employee/salesman) always gets forced to their OWN employee id
//       - identity comes from req.user.employee, never from ?employee= (see
//       utils/ownershipScope.js, same pattern as attendance/salary-slips).
// @route GET /api/employee-advances?employee=<id>
const getEmployeeAdvances = asyncHandler(async (req, res) => {
  const employeeFilter = resolveEmployeeFilter({
    role: req.user.role,
    privilegedRoles: ADVANCE_PRIVILEGED_ROLES,
    ownEmployeeId: req.user.employee,
    requestedEmployeeId: req.query.employee,
  });
  if (employeeFilter === null) return res.json({ transactions: [], outstanding: 0 });

  const transactions = await EmployeeAdvance.find(employeeFilter).sort({ date: -1 }).limit(500).lean();
  // Only meaningful when scoped to exactly one employee (a privileged caller listing
  // everyone with no filter gets the raw mixed list and no single "outstanding" number).
  const outstanding = employeeFilter.employee ? computeOutstandingBalance(transactions) : null;
  res.json({ transactions, outstanding });
});

module.exports = { createAdvance, getEmployeeAdvances };
