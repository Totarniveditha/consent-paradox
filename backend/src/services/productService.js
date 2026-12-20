const { queryAll, queryOne } = require("../config/database");
const AppError = require("../utils/AppError");
const { validatePositiveInt } = require("../utils/validators");

function listProducts({ category, search } = {}) {
    const conditions = ["is_active = 1"];
    const params = [];

    if (typeof category === "string" && category.trim() && category.trim().toLowerCase() !== "all") {
        conditions.push("LOWER(category) = LOWER(?)");
        params.push(category.trim());
    }

    if (typeof search === "string" && search.trim()) {
        const keyword = `%${search.trim().slice(0, 80)}%`;
        conditions.push("(name LIKE ? OR description LIKE ? OR category LIKE ?)");
        params.push(keyword, keyword, keyword);
    }

    const products = queryAll(
        `SELECT id, name, category, description, price, image_url, stock, created_at
         FROM products
         WHERE ${conditions.join(" AND ")}
         ORDER BY id ASC`,
        params
    );

    const categories = queryAll(
        `SELECT DISTINCT category
         FROM products
         WHERE is_active = 1
         ORDER BY category ASC`
    ).map((row) => row.category);

    return { products, categories };
}

function getProductById(rawId) {
    const productId = validatePositiveInt(rawId);
    if (!productId) {
        throw new AppError("Invalid product ID.", 400, "INVALID_PRODUCT_ID");
    }

    const product = queryOne(
        `SELECT id, name, category, description, price, image_url, stock, created_at
         FROM products
         WHERE id = ? AND is_active = 1`,
        [productId]
    );

    if (!product) {
        throw new AppError("Product not found.", 404, "PRODUCT_NOT_FOUND");
    }

    return product;
}

module.exports = {
    listProducts,
    getProductById
};
