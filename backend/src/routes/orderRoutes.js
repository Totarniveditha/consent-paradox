const express = require("express");
const orderController = require("../controllers/orderController");
const { requireAuth } = require("../middleware/auth");
const { noStore } = require("../middleware/security");

const router = express.Router();

router.use(noStore);
router.use(requireAuth);

router.post("/", orderController.createOrder);
router.get("/", orderController.listOrders);
router.get("/:orderUid", orderController.getOrder);
router.patch("/:orderUid/status", orderController.updateOrderStatus);

module.exports = router;
