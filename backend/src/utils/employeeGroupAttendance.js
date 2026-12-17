// Pure builder for a group attendance mark - turns a group's member list + the submitted
// values into the exact {filter, update} pairs markAttendance itself would upsert with, one
// per member, so a group-mark and an individual mark behave identically (same upsert-by-
// {employee,date} key - running this twice for the same date EDITS each member's entry in
// place rather than duplicating it, exactly like markAttendance).
const buildAttendanceUpserts = ({ memberIds, date, status, shift, workingHours, overtimeHours, markedBy }) => {
  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    throw new Error("A group must have at least one member to mark attendance for");
  }

  return memberIds.map((employee) => ({
    filter: { employee, date },
    update: { status, shift, workingHours, overtimeHours, markedBy },
  }));
};

module.exports = { buildAttendanceUpserts };
