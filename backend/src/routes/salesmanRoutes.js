const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { allowRoles } = require("../middleware/rbac");
const validate = require("../middleware/validate");
const {
  createVisitValidator, createRoutePlanValidator, toggleRoutePlanStopValidator, createExpenseClaimValidator,
  reviewExpenseClaimValidator, payExpenseClaimValidator, reviewCollectionValidator, assignDealerValidator,
} = require("../validators/salesmanValidators");
const { createIssueValidator, createReturnValidator, createTransferValidator } = require("../validators/sampleMovementValidators");

const { createRoutePlan, getRoutePlans, toggleRoutePlanStop } = require("../controllers/routePlanController");
const { createVisit, getVisits } = require("../controllers/visitController");
const { createExpenseClaim, getExpenseClaims, reviewExpenseClaim, payExpenseClaim } = require("../controllers/expenseClaimController");
const { getCollections, reviewCollection } = require("../controllers/collectionController");
const { assignDealerToSelf } = require("../controllers/ledgerController");
const {
  createIssue, acknowledgeIssue, createReturn, createTransfer, listMovements, getCustodyBalance, listSalesmen, ISSUING_ROLES,
} = require("../controllers/sampleMovementController");

router.use(protect);

// Route Plans
router.route("/route-plans")
  .get(allowRoles("super_admin", "admin", "salesman"), getRoutePlans)
  .post(allowRoles("super_admin", "admin", "salesman"), createRoutePlanValidator, validate, createRoutePlan);
router.put("/route-plans/:id/stops/:partyId", allowRoles("super_admin", "admin", "salesman"), toggleRoutePlanStopValidator, validate, toggleRoutePlanStop);

// Visit Logging
router.route("/visits")
  .get(allowRoles("super_admin", "admin", "salesman"), getVisits)
  .post(allowRoles("super_admin", "admin", "salesman"), createVisitValidator, validate, createVisit);

// Expense Claims
router.route("/expense-claims")
  .get(allowRoles("super_admin", "admin", "salesman"), getExpenseClaims)
  .post(allowRoles("super_admin", "admin", "salesman"), createExpenseClaimValidator, validate, createExpenseClaim);
router.put("/expense-claims/:id/review", allowRoles("super_admin", "admin"), reviewExpenseClaimValidator, validate, reviewExpenseClaim);
router.put("/expense-claims/:id/pay", allowRoles("super_admin", "admin"), payExpenseClaimValidator, validate, payExpenseClaim);

// Collections (field collections awaiting accounts approval before they post to the ledger).
// Created automatically by createVisit above - there is no direct POST /collections.
router.get("/collections", allowRoles("super_admin", "admin", "accountant", "salesman"), getCollections);
router.put("/collections/:id/review", allowRoles("super_admin", "admin", "accountant"), reviewCollectionValidator, validate, reviewCollection);

// Dealer self-assignment: a salesman picking up an UNASSIGNED dealer themselves. Moving a
// dealer away from its current salesman stays admin-only (PUT /masters/ledgers/:id) - see
// ledgerController.assignDealerToSelf for the exact rules.
router.post("/dealers/:ledgerId/assign", allowRoles("salesman"), assignDealerValidator, validate, assignDealerToSelf);

// Sample Distribution / Salesman Custody. Issuing, recording a return, and arranging a
// transfer are all warehouse/supervisory actions (see ISSUING_ROLES in the controller for
// why "salesman" is deliberately excluded from that list - separation of duties). Viewing
// (history/custody balance) and acknowledging a received issue are open to a salesman too,
// scoped to their own records inside the controller.
router.get("/sample-movements/salesmen", allowRoles(...ISSUING_ROLES), listSalesmen);
router.post("/sample-movements/issue", allowRoles(...ISSUING_ROLES), createIssueValidator, validate, createIssue);
router.post("/sample-movements/return", allowRoles(...ISSUING_ROLES), createReturnValidator, validate, createReturn);
router.post("/sample-movements/transfer", allowRoles(...ISSUING_ROLES), createTransferValidator, validate, createTransfer);
router.put("/sample-movements/:id/acknowledge", acknowledgeIssue);
router.get("/sample-movements/custody-balance", allowRoles("super_admin", "admin", "floor_manager", "dispatch_manager", "accountant", "salesman"), getCustodyBalance);
router.get("/sample-movements", allowRoles("super_admin", "admin", "floor_manager", "dispatch_manager", "accountant", "salesman"), listMovements);

module.exports = router;
