const express = require("express");
const adminController = require("../controllers/adminController");
const { requireAdmin } = require("../middleware/roleAuth");
const { noStore } = require("../middleware/security");

const router = express.Router();

router.use(noStore);

router.post("/session", adminController.createSession);
router.post("/logout", requireAdmin, adminController.logout);
router.get("/deletions", requireAdmin, adminController.getDeletions);
router.post("/deletions/run-once-sweep", requireAdmin, adminController.runOnceSweep);
router.get("/deletions/:userUid/verify", requireAdmin, adminController.verifyDeletion);

module.exports = router;
