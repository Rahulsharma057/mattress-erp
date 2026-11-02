const { body } = require("express-validator");

const itemLineChecks = (prefix = "items") => [
  body(`${prefix}`).isArray({ min: 1 }).withMessage("At least one item line is required"),
  body(`${prefix}.*.item`).isMongoId().withMessage("Each line needs a valid item"),
  body(`${prefix}.*.variant`).isMongoId().withMessage("Each line needs a valid specification (variant)"),
  body(`${prefix}.*.quantity`).isFloat({ gt: 0 }).withMessage("Each line's quantity must be greater than 0"),
];

const createIssueValidator = [
  body("salesman").isMongoId().withMessage("A valid salesman is required"),
  ...itemLineChecks(),
  body("purpose").optional().isString(),
  body("remarks").optional().isString(),
  body("date").optional().isISO8601().withMessage("Invalid date"),
];

const createReturnValidator = [
  body("sourceMovement").isMongoId().withMessage("A valid source issue is required"),
  body("salesman").isMongoId().withMessage("A valid salesman is required"),
  ...itemLineChecks(),
  body("items.*.condition").isIn(["unused", "damaged", "missing", "retained"]).withMessage("Each returned line needs a valid condition"),
  body("remarks").optional().isString(),
];

const createTransferValidator = [
  body("sourceMovement").isMongoId().withMessage("A valid source issue is required"),
  body("salesman").isMongoId().withMessage("A valid sending salesman is required"),
  body("toSalesman").isMongoId().withMessage("A valid receiving salesman is required"),
  ...itemLineChecks(),
  body("remarks").optional().isString(),
];

module.exports = { createIssueValidator, createReturnValidator, createTransferValidator };
