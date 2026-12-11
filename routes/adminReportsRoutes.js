
const express = require("express");
const router = express.Router();

const {
  getReportsOverview,
  getReportTransactions,
} = require("../Controllers/adminReportsController");

const { authenticateAdmin } = require("../middlewares/adminMiddleware");

router.use(authenticateAdmin);

router.get("/overview", getReportsOverview);
router.get("/transactions", getReportTransactions);

module.exports = router;
