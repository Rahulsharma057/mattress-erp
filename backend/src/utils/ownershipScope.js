// Shared "own-data-only" filter logic for endpoints where a privileged role (HR/accounts
// staff) may list/filter by any employee, but a self-scoped role (the employee/salesman
// themselves) must only ever see their OWN records - no matter what ?employee= they pass.
// Used by attendanceController and salarySlipController, which both key off Employee._id,
// NOT User._id (a User's own Employee profile lives at req.user.employee).

// @returns
//   { employee: <id> } - privileged caller with a requested employee filter
//   {}                  - privileged caller, no filter (list everyone)
//   { employee: <ownEmployeeId> } - self-scoped caller, forced to their own id
//   null                - self-scoped caller with no linked Employee profile at all
//                         (caller should return an empty list, not run the query)
const resolveEmployeeFilter = ({ role, privilegedRoles, ownEmployeeId, requestedEmployeeId }) => {
  if (privilegedRoles.includes(role)) {
    return requestedEmployeeId ? { employee: requestedEmployeeId } : {};
  }
  return ownEmployeeId ? { employee: String(ownEmployeeId) } : null;
};

module.exports = { resolveEmployeeFilter };
