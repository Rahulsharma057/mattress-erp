const mongoose = require("mongoose");

// An ad-hoc, admin-defined set of employees for bulk actions (currently: marking attendance
// for all of them in one go). Deliberately separate from Department - Department is a formal
// one-per-employee organizational field managed on the Employee form; a Group is a loose,
// multi-select bucket an admin can reshuffle anytime with no effect on anyone's employee record.
const employeeGroupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("EmployeeGroup", employeeGroupSchema);
