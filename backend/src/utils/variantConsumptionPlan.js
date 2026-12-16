// Decides how a Work Order's BOM raw-material consumption should be split across a
// component's EXISTING ItemVariant rows, since a BOM component carries no size info to target
// one specific variant (unlike a Sales line, which always picks one). Oldest variant first,
// each capped at what it actually has - never pushes a variant negative.
//
// Any amount that still can't be covered once every variant is exhausted is stock this item
// has in total (Item.stockQty) that was never attributed to any variant at all - e.g. added
// through the manual Stock Receive path, which has never touched variants (see
// stockController.applyStockDelta). That portion is reported back as `unattributedQty` so the
// caller can fall back to the old Item-only decrement for it, instead of inventing a negative
// number on a variant that was never really holding it.
//
// @param variants - the component's ItemVariant docs (or plain {_id, stockQty} objects),
//                    oldest first.
// @param qtyNeeded - total quantity this Work Order needs to consume from this component.
// @returns { allocations: [{variantId, quantity}], unattributedQty }
const buildVariantConsumptionPlan = (variants, qtyNeeded) => {
  let remaining = qtyNeeded;
  const allocations = [];
  for (const variant of variants) {
    if (remaining <= 0) break;
    const take = Math.min(variant.stockQty, remaining);
    if (take > 0) {
      allocations.push({ variantId: variant._id, quantity: take });
      remaining -= take;
    }
  }
  return { allocations, unattributedQty: remaining };
};

module.exports = { buildVariantConsumptionPlan };
