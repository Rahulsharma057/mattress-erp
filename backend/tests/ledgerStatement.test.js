// Regression tests for the Ledger Statement fix (see utils/ledgerStatement.js and
// controllers/ledgerController.getLedgerTransactions - the function actually powering the
// Ledger Master "View Statement" / Dealer 360 drawer in the frontend).
//
// Root causes being guarded against:
//   1. Same-date entries were sorted by `date` alone, relying on whatever order three
//      separate, unsorted Mongo queries (SalesBill/PurchaseBill/Voucher) happened to return -
//      never a guaranteed-stable order. Fixed with a deterministic secondary (createdAt) and
//      tertiary (reference) sort.
//   2. There was no date-range filtering at all, and a naive post-hoc filter would show a
//      wrong running balance at the start of the range (ignoring everything that happened
//      before it). Fixed by deriving the range's own opening balance from the full history.
const test = require("node:test");
const assert = require("node:assert/strict");
const { sortAndBalance, filterByDateRange } = require("../src/utils/ledgerStatement");

const d = (s) => new Date(s);

// ---- sortAndBalance ----

test("opening balance: with no events, the running balance is just the opening balance", () => {
  const { rows, closingBalance } = sortAndBalance([], 5000);
  assert.deepEqual(rows, []);
  assert.equal(closingBalance, 5000);
});

test("multiple transactions accumulate the running balance correctly, in order", () => {
  const events = [
    { date: d("2026-01-01"), amount: 10000, drCr: "debit", reference: "SB-1" }, // sale
    { date: d("2026-01-05"), amount: 4000, drCr: "credit", reference: "RCP-1" }, // receipt
    { date: d("2026-01-10"), amount: 6000, drCr: "credit", reference: "RCP-2" }, // receipt
  ];
  const { rows, closingBalance } = sortAndBalance(events, 0);
  assert.deepEqual(rows.map((r) => r.runningBalance), [10000, 6000, 0]);
  assert.equal(closingBalance, 0);
});

test("same-date transactions get a DETERMINISTIC order via createdAt, not left to input order", () => {
  const sameDate = d("2026-03-01");
  const events = [
    { date: sameDate, createdAt: d("2026-03-01T10:00:00Z"), amount: 500, drCr: "credit", reference: "RCP-B" },
    { date: sameDate, createdAt: d("2026-03-01T08:00:00Z"), amount: 1000, drCr: "debit", reference: "SB-A" },
  ];
  // Fed in "B then A" order, but A was created earlier in the day - must sort to A, then B.
  const { rows } = sortAndBalance(events, 0);
  assert.deepEqual(rows.map((r) => r.reference), ["SB-A", "RCP-B"]);
  assert.deepEqual(rows.map((r) => r.runningBalance), [1000, 500]);
});

test("same date AND same createdAt falls back to a reference string tiebreak - never arbitrary", () => {
  const sameDate = d("2026-03-01");
  const events = [
    { date: sameDate, amount: 100, drCr: "debit", reference: "SB-2026-00099" },
    { date: sameDate, amount: 50, drCr: "debit", reference: "SB-2026-00002" },
  ];
  const { rows } = sortAndBalance(events, 0);
  assert.deepEqual(rows.map((r) => r.reference), ["SB-2026-00002", "SB-2026-00099"]);
});

test("Credit Note (credit) and Debit Note (debit) both affect the running balance correctly", () => {
  const events = [
    { date: d("2026-02-01"), amount: 10000, drCr: "debit", reference: "SB-1", type: "sales_bill" },
    { date: d("2026-02-05"), amount: 2000, drCr: "credit", reference: "CN-1", type: "credit_note" },
  ];
  const { rows } = sortAndBalance(events, 0);
  assert.equal(rows[1].runningBalance, 8000, "a credit note must reduce what the customer owes, same direction as a receipt");
});

test("does not mutate the input array", () => {
  const events = [{ date: d("2026-01-01"), amount: 100, drCr: "debit" }];
  const frozenCopy = JSON.parse(JSON.stringify(events));
  sortAndBalance(events, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(events)), frozenCopy);
});

// ---- filterByDateRange ----

const buildHistory = () => sortAndBalance([
  { date: d("2026-01-01"), amount: 10000, drCr: "debit", reference: "SB-1" }, // bal 10000
  { date: d("2026-01-10"), amount: 4000, drCr: "credit", reference: "RCP-1" }, // bal 6000
  { date: d("2026-02-01"), amount: 5000, drCr: "debit", reference: "SB-2" }, // bal 11000
  { date: d("2026-02-15"), amount: 3000, drCr: "credit", reference: "RCP-2" }, // bal 8000
], 0).rows;

test("no date range returns everything, opening balance is the true ledger opening balance", () => {
  const rows = buildHistory();
  const { rows: filtered, openingBalanceForRange } = filterByDateRange(rows, 0, undefined, undefined);
  assert.equal(filtered.length, 4);
  assert.equal(openingBalanceForRange, 0);
});

test("a date range's opening balance reflects everything BEFORE it, not just the ledger's original opening balance", () => {
  const rows = buildHistory();
  // Range starts Feb 1 - must "open" at 6000 (the running balance after RCP-1 on Jan 10),
  // not at the ledger's true opening balance of 0.
  const { rows: filtered, openingBalanceForRange, closingBalance } = filterByDateRange(rows, 0, "2026-02-01", "2026-02-28");
  assert.equal(openingBalanceForRange, 6000);
  assert.deepEqual(filtered.map((r) => r.reference), ["SB-2", "RCP-2"]);
  assert.equal(closingBalance, 8000, "closing balance for the range must match the last row's real running balance");
});

test("a range with no transactions in it still reports the correct opening=closing balance", () => {
  const rows = buildHistory();
  const { rows: filtered, openingBalanceForRange, closingBalance } = filterByDateRange(rows, 0, "2026-03-01", "2026-03-31");
  assert.deepEqual(filtered, []);
  assert.equal(openingBalanceForRange, 8000);
  assert.equal(closingBalance, 8000, "an empty range's closing balance must equal its opening balance, not 0 or undefined");
});

test("a fully unpaid invoice does not get excluded by filtering - outstanding transactions still show", () => {
  const rows = buildHistory();
  const { rows: filtered } = filterByDateRange(rows, 0, "2026-01-01", "2026-01-31");
  assert.deepEqual(filtered.map((r) => r.reference), ["SB-1", "RCP-1"]);
});

test("a bare 'to' date includes same-day transactions through end of day, not just midnight - real bug found via live testing", () => {
  const rows = sortAndBalance([
    { date: d("2026-10-17T11:56:01.614Z"), amount: 142072, drCr: "debit", reference: "SB-2026-00022" },
    { date: d("2026-10-17T23:00:00.000Z"), amount: 2000, drCr: "credit", reference: "RCP-2026-00027" },
  ], 0).rows;
  const { rows: filtered } = filterByDateRange(rows, 0, "2026-10-17", "2026-10-17");
  assert.equal(filtered.length, 2, "both same-day transactions (11:56 AM and 11:00 PM) must be included for to=2026-10-17, not excluded as if 'to' meant midnight");
});

test("a 'to' value that already carries its own time component is respected exactly, not pushed to end of day", () => {
  const rows = sortAndBalance([
    { date: d("2026-10-17T10:00:00.000Z"), amount: 100, drCr: "debit", reference: "A" },
    { date: d("2026-10-17T14:00:00.000Z"), amount: 50, drCr: "credit", reference: "B" },
  ], 0).rows;
  const { rows: filtered } = filterByDateRange(rows, 0, "2026-10-17", "2026-10-17T12:00:00.000Z");
  assert.deepEqual(filtered.map((r) => r.reference), ["A"]);
});
