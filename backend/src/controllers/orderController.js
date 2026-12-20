const env = require("../config/env");
const orderService = require("../services/orderService");

function createOrder(req, res) {
    const order = orderService.createOrder(req.user, req.body);
    return res.status(201).json({
        success: true,
        message: "Order placed successfully.",
        data: { order }
    });
}

function listOrders(req, res) {
    const orders = orderService.listUserOrders(req.user.id);
    return res.status(200).json({
        success: true,
        data: { orders }
    });
}

function getOrder(req, res) {
    const order = orderService.getUserOrderByUid(req.user.id, req.params.orderUid);
    return res.status(200).json({
        success: true,
        data: { order }
    });
}

function updateOrderStatus(req, res) {
    const result = orderService.updateOrderStatus(
        req.user.id,
        req.params.orderUid,
        req.body
    );
    const autoDeleted = Boolean(result.auto_deletion && result.auto_deletion.executed);
    if (autoDeleted) {
        res.clearCookie(env.SESSION_COOKIE_NAME, {
            httpOnly: true,
            sameSite: "lax",
            secure: env.IS_PRODUCTION,
            path: "/"
        });
    }
    return res.status(200).json({
        success: true,
        message: autoDeleted
            ? `Order status updated to ${result.order.status}. All active orders are complete — personal data automatically deleted.`
            : `Order status updated to ${result.order.status}.`,
        data: result
    });
}

module.exports = {
    createOrder,
    listOrders,
    getOrder,
    updateOrderStatus
};
