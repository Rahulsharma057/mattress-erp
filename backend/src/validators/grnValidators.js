const { body } = require("express-validator");

const createGRNValidator = [
  body("supplier").isMongoId().withMessage("A valid supplier (ledger) is required"),
  body("items").isArray({ min: 1 }).withMessage("At least one item line is required"),
  body("items.*.item").isMongoId().withMessage("Each line needs a valid item"),
  body("items.*.quantity").isFloat({ gt: 0 }).withMessage("Quantity must be greater than 0"),
];

module.exports = { createGRNValidator };
