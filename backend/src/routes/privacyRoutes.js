const express = require("express");
const privacyController = require("../controllers/privacyController");
const { requireAuth } = require("../middleware/auth");
const { noStore } = require("../middleware/security");

const router = express.Router();

router.use(noStore);
router.use(requireAuth);

router.post("/delete-my-data", privacyController.deleteMyData);

module.exports = router;
