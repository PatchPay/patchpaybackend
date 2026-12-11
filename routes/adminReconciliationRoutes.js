
const express = require("express");
const router = express.Router();

const {
  getReconciliation,
  getReconciliationById,
} = require("../Controllers/adminReconciliationController");

const { authenticateAdmin } = require("../middlewares/adminMiddleware");

router.use(authenticateAdmin);

router.get("/", getReconciliation);
router.get("/:id", getReconciliationById);

module.exports = router;
