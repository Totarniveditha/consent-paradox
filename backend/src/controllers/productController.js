const productService = require("../services/productService");

function listProducts(req, res) {
    const data = productService.listProducts({
        category: req.query.category,
        search: req.query.q
    });
    return res.status(200).json({
        success: true,
        data
    });
}

function getProduct(req, res) {
    const product = productService.getProductById(req.params.id);
    return res.status(200).json({
        success: true,
        data: { product }
    });
}

module.exports = {
    listProducts,
    getProduct
};
