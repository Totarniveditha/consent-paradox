const express = require("express");
const auditorController = require("../controllers/auditorController");
const { requireAuditor } = require("../middleware/roleAuth");
const { noStore } = require("../middleware/security");

const router = express.Router();

router.use(noStore);

router.post("/session", auditorController.createSession);
router.post("/logout", requireAuditor, auditorController.logout);
router.get("/logs", requireAuditor, auditorController.getLogs);
router.get("/deletions/:userUid/verify", requireAuditor, auditorController.verifyDeletion);

module.exports = router;
