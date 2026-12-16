// A voucher's ledger balance effect stays arithmetically correct however old the voucher is
// (deleting it just applies the exact inverse $inc) - the real risk of an unguarded hard
// delete is to the AUDIT TRAIL: an old voucher may already be reflected in a closed
// reconciliation, a filed GST return, or a bank statement match, and deleting it with no
// trace silently breaks that already-reported history. This grace window lets same-day typos
// be cleanly removed (the normal "I made a mistake five minutes ago" case) while blocking a
// delete of anything from an earlier day - correcting that instead means posting an equal and
// opposite voucher, which is always one click away in this UI.
//
// Keyed off `createdAt` (the real system timestamp of when the record was entered), never the
// user-editable `date` field - otherwise a backdated voucher would be either wrongly blocked
// or, worse, wrongly deletable well after the fact just by what `date` happens to say.
const isWithinDeleteGraceWindow = (createdAt, now = new Date()) => {
  const created = new Date(createdAt);
  return (
    created.getFullYear() === now.getFullYear() &&
    created.getMonth() === now.getMonth() &&
    created.getDate() === now.getDate()
  );
};

module.exports = { isWithinDeleteGraceWindow };
