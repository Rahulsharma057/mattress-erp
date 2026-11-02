// Pure sort + running-balance + date-range logic for a Ledger Statement, used by
// ledgerController.getLedgerTransactions - the function actually powering the Ledger Master
// "View Statement" / Dealer 360 drawer in the frontend (masters/ledger/page.tsx's
// openStatement, which calls GET /masters/ledgers/:id/transactions). Kept DB-free so it's
// directly unit-testable - see tests/ledgerStatement.test.js.
//
// `getLedgerTransactions` already correctly gathers one event per Sales Bill (credit sales
// only), Purchase Bill, Receipt, Payment, Contra, Journal, Credit Note and Debit Note
// belonging to this ledger, with cancelled bills and hard-deleted vouchers already excluded
// by the underlying queries - this module does not re-derive any of that. It fixes the two
// remaining gaps:
//   1. The events were sorted by `date` ALONE, relying on whatever order three separate,
//      unsorted Mongo queries (SalesBill/PurchaseBill/Voucher) happened to return for same-
//      date entries - not a guaranteed-stable order. `sortAndBalance` adds a deterministic
//      secondary (createdAt) and tertiary (reference) sort.
//   2. There was no date-range filtering at all. `filterByDateRange` adds it correctly: the
//      filtered view's "opening balance" reflects everything that happened BEFORE the range,
//      not just the ledger's original opening balance - otherwise a date-filtered statement
//      would show a wrong running balance from its very first row.
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// @param events - [{ date, createdAt?, reference, amount, drCr, ... }] - any extra fields
//   (type, description, voucherNumber, etc.) pass through untouched. Does not mutate the
//   input array.
// @param openingBalance - the ledger's own stored opening balance.
// @returns { rows, closingBalance } - rows sorted chronologically with `runningBalance`
//   added; closingBalance is the balance after the full (unfiltered) history.
const sortAndBalance = (events, openingBalance) => {
  const sorted = [...(events || [])].sort((a, b) => {
    const dateDiff = new Date(a.date) - new Date(b.date);
    if (dateDiff !== 0) return dateDiff;
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (aCreated !== bCreated) return aCreated - bCreated;
    return String(a.reference || "").localeCompare(String(b.reference || ""));
  });

  let running = openingBalance || 0;
  const rows = sorted.map((e) => {
    running = round2(running + (e.drCr === "debit" ? e.amount : -e.amount));
    return { ...e, runningBalance: running };
  });

  return { rows, closingBalance: running };
};

// A plain "YYYY-MM-DD" (no time component) `to` value must mean "through the END of that
// day", not midnight at its start - otherwise every same-day transaction after midnight
// (i.e. nearly all of them) would be silently excluded from an inclusive end date. Only a
// bare date string gets this treatment; a value that already carries a time (e.g. an ISO
// timestamp from a Voucher's own `date`) is left exactly as given.
const endOfDayIfBareDate = (value) => {
  const bareDate = /^\d{4}-\d{2}-\d{2}$/.test(String(value).trim());
  // "Z" is required: a date-only string ("2026-10-17") is UTC midnight per the ECMAScript
  // spec, but a date+time string with no zone designator parses in the SERVER's LOCAL
  // timezone instead - without "Z" here, this would silently cut the range off hours early
  // (or late) depending on wherever this process happens to be running.
  return bareDate ? new Date(`${value}T23:59:59.999Z`) : new Date(value);
};

// Slices an already-sorted-and-balanced statement (see sortAndBalance) to an optional date
// range (inclusive), deriving the correct "opening balance for this range" from the last row
// strictly before `from` - or the ledger's true opening balance if nothing precedes the range.
// @param rows - the `rows` from sortAndBalance (already date-sorted).
// @param trueOpeningBalance - the ledger's own stored opening balance.
// @param from, to - optional Date (or date-parsable) bounds.
const filterByDateRange = (rows, trueOpeningBalance, from, to) => {
  if (!from && !to) return { rows, openingBalanceForRange: trueOpeningBalance || 0, closingBalance: rows.length > 0 ? rows[rows.length - 1].runningBalance : (trueOpeningBalance || 0) };

  const fromTime = from ? new Date(from).getTime() : null;
  const toTime = to ? endOfDayIfBareDate(to).getTime() : null;

  let openingBalanceForRange = trueOpeningBalance || 0;
  for (const row of rows) {
    if (fromTime !== null && new Date(row.date).getTime() < fromTime) openingBalanceForRange = row.runningBalance;
  }

  const filtered = rows.filter((row) => {
    const t = new Date(row.date).getTime();
    if (fromTime !== null && t < fromTime) return false;
    if (toTime !== null && t > toTime) return false;
    return true;
  });

  const closingBalance = filtered.length > 0 ? filtered[filtered.length - 1].runningBalance : openingBalanceForRange;
  return { rows: filtered, openingBalanceForRange, closingBalance };
};

module.exports = { sortAndBalance, filterByDateRange };
