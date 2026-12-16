const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveEmployeeFilter } = require("../src/utils/ownershipScope");

const PRIVILEGED = ["super_admin", "admin"];

test("a privileged role with no requested employee gets no filter (list everyone)", () => {
  const filter = resolveEmployeeFilter({ role: "admin", privilegedRoles: PRIVILEGED, ownEmployeeId: null, requestedEmployeeId: undefined });
  assert.deepEqual(filter, {});
});

test("a privileged role can filter by any employee id it asks for", () => {
  const filter = resolveEmployeeFilter({ role: "super_admin", privilegedRoles: PRIVILEGED, ownEmployeeId: "own-emp", requestedEmployeeId: "someone-else-emp" });
  assert.deepEqual(filter, { employee: "someone-else-emp" });
});

test("a self-scoped role is always forced to its own employee id, even with no request filter", () => {
  const filter = resolveEmployeeFilter({ role: "salesman", privilegedRoles: PRIVILEGED, ownEmployeeId: "own-emp", requestedEmployeeId: undefined });
  assert.deepEqual(filter, { employee: "own-emp" });
});

test("a self-scoped role trying to request someone else's employee id is still forced to its own", () => {
  const filter = resolveEmployeeFilter({ role: "employee", privilegedRoles: PRIVILEGED, ownEmployeeId: "own-emp", requestedEmployeeId: "someone-else-emp" });
  assert.deepEqual(filter, { employee: "own-emp" });
});

test("a self-scoped role with no linked Employee profile gets null (caller must return empty, not query)", () => {
  const filter = resolveEmployeeFilter({ role: "salesman", privilegedRoles: PRIVILEGED, ownEmployeeId: null, requestedEmployeeId: "someone-else-emp" });
  assert.equal(filter, null);
});
