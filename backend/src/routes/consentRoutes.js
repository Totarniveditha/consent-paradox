const express = require("express");
const consentController = require("../controllers/consentController");
const { requireAuth } = require("../middleware/auth");
const { noStore } = require("../middleware/security");

const router = express.Router();

router.use(noStore);
router.use(requireAuth);

router.get("/", consentController.getConsent);
router.patch("/", consentController.updateConsent);
router.put("/", consentController.updateConsent);

module.exports = router;
