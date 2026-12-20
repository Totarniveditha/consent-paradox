const express = require("express");
const productController = require("../controllers/productController");

const router = express.Router();

// Public product browsing (no authentication required)
router.get("/", productController.listProducts);
router.get("/:id", productController.getProduct);

module.exports = router;
