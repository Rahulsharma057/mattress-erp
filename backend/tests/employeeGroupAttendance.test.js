const test = require("node:test");
const assert = require("node:assert/strict");
const { buildAttendanceUpserts } = require("../src/utils/employeeGroupAttendance");

test("builds one upsert op per member, keyed by {employee, date}", () => {
  const ops = buildAttendanceUpserts({
    memberIds: ["emp1", "emp2", "emp3"], date: "2026-12-17", status: "present",
    shift: "Day", workingHours: 8, overtimeHours: 1, markedBy: "admin1",
  });
  assert.equal(ops.length, 3);
  assert.deepEqual(ops[0].filter, { employee: "emp1", date: "2026-12-17" });
  assert.deepEqual(ops[1].update, { status: "present", shift: "Day", workingHours: 8, overtimeHours: 1, markedBy: "admin1" });
});

test("every member gets the exact same submitted values - no per-member drift", () => {
  const ops = buildAttendanceUpserts({
    memberIds: ["a", "b"], date: "2026-12-01", status: "half_day", overtimeHours: 0, workingHours: 4, markedBy: "u",
  });
  assert.deepEqual(ops[0].update, ops[1].update);
});

test("rejects an empty member list instead of silently doing nothing", () => {
  assert.throws(() => buildAttendanceUpserts({ memberIds: [], date: "2026-12-01", status: "present", markedBy: "u" }));
});

test("rejects a non-array memberIds (e.g. a stray single id) instead of iterating characters/undefined", () => {
  assert.throws(() => buildAttendanceUpserts({ memberIds: undefined, date: "2026-12-01", status: "present", markedBy: "u" }));
});

test("re-running for the same date produces the SAME filter per member - second run upserts in place, not a duplicate", () => {
  const first = buildAttendanceUpserts({ memberIds: ["emp1"], date: "2026-12-05", status: "present", overtimeHours: 0, markedBy: "u" });
  const second = buildAttendanceUpserts({ memberIds: ["emp1"], date: "2026-12-05", status: "present", overtimeHours: 2, markedBy: "u" });
  assert.deepEqual(first[0].filter, second[0].filter);
  assert.notEqual(first[0].update.overtimeHours, second[0].update.overtimeHours);
});
