const asyncHandler = require("express-async-handler");
const HsnSac = require("../models/HsnSac");
const Item = require("../models/Item");
const { findReferenceBlockers, buildDeleteBlockMessage } = require("../utils/referentialGuard");

const createHsn = asyncHandler(async (req, res) => {
  const hsn = await HsnSac.create(req.body); // igst auto-computed in pre-save hook
  res.status(201).json(hsn);
});

const getHsnList = asyncHandler(async (req, res) => {
  const list = await HsnSac.find();
  res.json(list);
});

const updateHsn = asyncHandler(async (req, res) => {
  const hsn = await HsnSac.findById(req.params.id);
  if (!hsn) {
    res.status(404);
    throw new Error("HSN/SAC not found");
  }
  Object.assign(hsn, req.body);
  await hsn.save(); // re-runs pre-save hook to recompute igst
  res.json(hsn);
});

const deleteHsn = asyncHandler(async (req, res) => {
  const hsn = await HsnSac.findById(req.params.id);
  if (!hsn) {
    res.status(404);
    throw new Error("HSN/SAC not found");
  }

  const blockers = await findReferenceBlockers([
    { model: Item, query: { hsn: hsn._id }, label: "Item(s)" },
  ]);
  const blockMessage = buildDeleteBlockMessage("HSN/SAC", blockers);
  if (blockMessage) {
    res.status(409);
    throw new Error(blockMessage);
  }

  await hsn.deleteOne();
  res.json({ message: "HSN/SAC deleted" });
});

module.exports = { createHsn, getHsnList, updateHsn, deleteHsn };
