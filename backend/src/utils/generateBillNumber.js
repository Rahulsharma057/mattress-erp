const Counter = require("../models/Counter");

// Atomically generates the next sequential number for a given prefix+year, e.g.
// SB-2026-00001 (or DLR-2026-000125 with padLength=6).
//
// Previously this counted existing documents (`Model.countDocuments(...) + 1`) - a
// read-then-write done as two SEPARATE steps, so two concurrent requests could read the SAME
// count and both compute the SAME "next" number, each then racing to insert it. Confirmed
// live: 5 truly concurrent Sales Bill creations produced exactly 1 success and 4 raw,
// ungraceful 500s from a `billNumber` duplicate-key error. This uses a dedicated Counter
// document (models/Counter.js) with a single atomic `$inc`, which MongoDB guarantees is
// race-free regardless of how many requests hit it at once - no retry loop needed, no window
// where two callers can ever compute the same number.
//
// Backward compatibility / one-time seeding: the very first call for a given prefix+year
// seeds its Counter from whatever already exists in the real collection (via `Model`/`field`,
// still the same reason those parameters are required), so it can never regenerate a number
// that's already in use by a bill created before this fix shipped. The seed step is itself
// race-safe (`$setOnInsert` is a no-op if another concurrent caller already created the
// counter), and every call after that first one is a single atomic increment.
//
// Trade-off, documented: once seeded, the counter no longer "self-heals" if a document is
// ever hard-deleted (the old count-based approach would have regenerated that number; this
// won't). This app never hard-deletes bills/vouchers (only ever marks them "cancelled" - see
// cancelSalesBill/cancelPurchaseBill/deleteVoucher), so that trade-off has no practical effect
// here; it's the standard, correct pattern for race-free sequential IDs in MongoDB.
const generateBillNumber = async (Model, prefix, field = "billNumber", padLength = 5) => {
  const year = new Date().getFullYear();
  const counterId = `${prefix}-${year}`;

  let counter = await Counter.findById(counterId);
  if (!counter) {
    const existingCount = await Model.countDocuments({ [field]: new RegExp(`^${prefix}-${year}-`) });
    counter = await Counter.findOneAndUpdate(
      { _id: counterId },
      { $setOnInsert: { seq: existingCount } },
      { upsert: true, new: true },
    );
  }

  const updated = await Counter.findOneAndUpdate(
    { _id: counterId },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  const seq = String(updated.seq).padStart(padLength, "0");
  return `${prefix}-${year}-${seq}`;
};

module.exports = generateBillNumber;
