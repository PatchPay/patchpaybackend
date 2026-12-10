const express = require("express");

const router = express.Router();

const {
    authenticateAdmin
} = require("../middlewares/adminMiddleware.js");

const {
    getAdminOverview
} = require("../Controllers/adminOverview.js");

router.get("/", authenticateAdmin, getAdminOverview);

module.exports = router;