
const express = require("express");
const router = express.Router();

const {
  getOperations,
  getOperationsStats,
} = require("../Controllers/adminOperationsController");

const { authenticateAdmin } = require("../middlewares/adminMiddleware");

router.use(authenticateAdmin);

router.get("/", getOperations);
router.get("/stats", getOperationsStats);

module.exports = router;
