const mongoose = require("mongoose");

// Backs the atomic sequence number generator (utils/generateBillNumber.js) - one document per
// prefix+year (e.g. "SB-2026", "DSP-2026"), incremented with a single atomic $inc so two
// concurrent requests can never read-then-write the SAME "next" number (see that file's
// comment for the real, reproduced bug this replaces).
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // e.g. "SB-2026"
  seq: { type: Number, default: 0, required: true },
});

module.exports = mongoose.model("Counter", counterSchema);
