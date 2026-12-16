// Pure "can this dealer see this Sales Bill" logic for salesBillController, kept separate from
// the DB calls so it's unit-testable without a database - see resolveEmployeeFilter in
// ownershipScope.js for the equivalent pattern used for employee self-scoping.

// @returns the Mongo filter to apply for the list endpoint. A dealer with no linked Ledger at
// all gets `{ party: null }`, which matches nothing (SalesBill.party is required, so no real
// document ever has a null party) - never "everyone", even on a misconfigured account.
const resolveDealerBillFilter = (role, dealerLedgerId) => {
  if (role !== "dealer") return {};
  return { party: dealerLedgerId || null };
};

// @returns true if a non-dealer role, or a dealer reading a bill that is actually theirs;
// false if a dealer trying to read someone else's bill (or a dealer with no linked Ledger at
// all, since there is then no bill that could ever be "theirs").
const dealerOwnsBill = (role, dealerLedgerId, billPartyId) => {
  if (role !== "dealer") return true;
  if (!dealerLedgerId || !billPartyId) return false;
  return String(dealerLedgerId) === String(billPartyId);
};

module.exports = { resolveDealerBillFilter, dealerOwnsBill };
