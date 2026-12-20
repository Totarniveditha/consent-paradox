const crypto = require("crypto");
const { queryAll, queryOne, withTransaction } = require("../config/database");
const { countActiveOrders } = require("./consentService");
const { logAudit } = require("./auditService");
const { executeDeletionForUser } = require("./deletionService");
const AppError = require("../utils/AppError");
const {
    ORDER_STATUSES,
    ALLOWED_ORDER_TRANSITIONS,
    validateOrderItems,
    validateName,
    validatePhone,
    validateAddress,
    toSqliteUtc,
    roundCurrency
} = require("../utils/validators");

function generateOrderUid() {
    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
    return `ORD-${suffix}`;
}

function hydrateOrders(orderRows) {
    if (!orderRows || orderRows.length === 0) return [];

    const orderIds = orderRows.map((o) => o.id);
    const placeholders = orderIds.map(() => "?").join(", ");

    const itemRows = queryAll(
        `SELECT
            oi.order_id,
            oi.product_id,
            oi.quantity,
            oi.unit_price,
            p.name AS product_name,
            p.category AS product_category,
            p.image_url AS product_image_url
         FROM order_items oi
         INNER JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id IN (${placeholders})
         ORDER BY oi.id ASC`,
        orderIds
    );

    const deliveryRows = queryAll(
        `SELECT order_id, recipient_name, phone, delivery_address, created_at
         FROM order_delivery_info
         WHERE order_id IN (${placeholders})`,
        orderIds
    );

    const itemsByOrder = new Map();
    for (const item of itemRows) {
        if (!itemsByOrder.has(item.order_id)) {
            itemsByOrder.set(item.order_id, []);
        }
        itemsByOrder.get(item.order_id).push({
            product_id: item.product_id,
            product_name: item.product_name,
            product_category: item.product_category,
            product_image_url: item.product_image_url,
            quantity: item.quantity,
            unit_price: roundCurrency(item.unit_price),
            line_total: roundCurrency(item.unit_price * item.quantity)
        });
    }

    const deliveryByOrder = new Map();
    for (const row of deliveryRows) {
        deliveryByOrder.set(row.order_id, {
            recipient_name: row.recipient_name,
            phone: row.phone,
            delivery_address: row.delivery_address,
            captured_at: row.created_at
        });
    }

    return orderRows.map((order) => ({
        order_uid: order.order_uid,
        total_amount: roundCurrency(order.total_amount),
        status: order.status,
        created_at: order.created_at,
        updated_at: order.updated_at,
        delivered_at: order.delivered_at || null,
        allowed_transitions: ALLOWED_ORDER_TRANSITIONS[order.status] || [],
        items: itemsByOrder.get(order.id) || [],
        delivery_info: deliveryByOrder.get(order.id) || null
    }));
}

function createOrder(user, payload) {
    // Enforce consent strictly without ever changing it silently
    const currentUser = queryOne(
        "SELECT id, user_uid, consent_type FROM users WHERE id = ?",
        [user.id]
    );
    if (!currentUser) {
        throw new AppError("Account not found.", 404, "USER_NOT_FOUND");
    }

    if (currentUser.consent_type !== "ONCE" && currentUser.consent_type !== "STORE") {
        logAudit({
            userUid: currentUser.user_uid,
            actor: "USER",
            action: "CHECKOUT_BLOCKED",
            triggerReason: "CONSENT_UPDATE_REQUIRED",
            result: "DENIED"
        });
        throw new AppError(
            "Please update your consent to ONCE or STORE before checkout.",
            403,
            "CONSENT_CHECKOUT_BLOCKED"
        );
    }

    const { error: itemsErr, items } = validateOrderItems(payload?.items);
    if (itemsErr) {
        throw new AppError(itemsErr, 400, "VALIDATION_ERROR", { items: itemsErr });
    }

    // Fallback to saved profile values only if omitted in request payload
    const profile = queryOne(
        "SELECT name, phone, address FROM personal_information WHERE user_id = ?",
        [user.id]
    );

    const recipientName =
        payload?.delivery?.recipient_name ?? payload?.recipient_name ?? profile?.name ?? "";
    const phone =
        payload?.delivery?.phone ?? payload?.phone ?? profile?.phone ?? "";
    const deliveryAddress =
        payload?.delivery?.delivery_address ??
        payload?.delivery_address ??
        profile?.address ??
        "";

    const fieldErrors = {};
    const nameErr = validateName(recipientName, "Recipient name");
    if (nameErr) fieldErrors.recipient_name = nameErr;

    const phoneErr = validatePhone(phone, { required: true });
    if (phoneErr) fieldErrors.phone = phoneErr;

    const addressErr = validateAddress(deliveryAddress, { required: true });
    if (addressErr) fieldErrors.delivery_address = addressErr;

    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(
            "Please provide valid delivery details.",
            400,
            "VALIDATION_ERROR",
            fieldErrors
        );
    }

    const nowUtc = toSqliteUtc(new Date());
    const orderUid = generateOrderUid();

    const createdOrderRow = withTransaction((tx) => {
        let totalAmount = 0;
        const resolvedItems = [];

        for (const item of items) {
            const product = tx.queryOne(
                `SELECT id, name, price, stock, is_active
                 FROM products
                 WHERE id = ?`,
                [item.product_id]
            );

            if (!product || Number(product.is_active) !== 1) {
                throw new AppError(
                    `Product ID ${item.product_id} is unavailable.`,
                    404,
                    "PRODUCT_UNAVAILABLE"
                );
            }

            if (Number(product.stock) < item.quantity) {
                throw new AppError(
                    `Insufficient stock for "${product.name}". Available: ${product.stock}.`,
                    409,
                    "INSUFFICIENT_STOCK",
                    {
                        product_id: product.id,
                        available: Number(product.stock)
                    }
                );
            }

            const unitPrice = roundCurrency(product.price);
            totalAmount = roundCurrency(totalAmount + unitPrice * item.quantity);

            resolvedItems.push({
                product_id: product.id,
                quantity: item.quantity,
                unit_price: unitPrice
            });
        }

        const profileUpdate = tx.execute(
            `UPDATE personal_information
             SET name = ?, phone = ?, address = ?,
                 retention_status = CASE WHEN ? = 'STORE' THEN 'ACTIVE' ELSE retention_status END,
                 updated_at = ?
             WHERE user_id = ? AND retention_status != 'DELETED'`,
            [
                recipientName.trim(),
                phone.trim(),
                deliveryAddress.trim(),
                currentUser.consent_type,
                nowUtc,
                currentUser.id
            ]
        );
        if (profileUpdate.changes !== 1) {
            throw new AppError(
                "Personal information record is unavailable for checkout.",
                409,
                "PERSONAL_INFO_UNAVAILABLE"
            );
        }

        // Insert pseudonymous order (zero PII stored on orders table)
        const orderInsert = tx.execute(
            `INSERT INTO orders
                (order_uid, user_id, total_amount, status, created_at, updated_at)
             VALUES (?, ?, ?, 'PLACED', ?, ?)`,
            [orderUid, currentUser.id, totalAmount, nowUtc, nowUtc]
        );
        const orderId = orderInsert.lastInsertRowid;

        // Store per-order delivery snapshot separately from orders
        tx.execute(
            `INSERT INTO order_delivery_info
                (order_id, user_id, recipient_name, phone, delivery_address, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                orderId,
                currentUser.id,
                recipientName.trim(),
                phone.trim(),
                deliveryAddress.trim(),
                nowUtc
            ]
        );

        // Insert line items and decrement stock atomically
        for (const line of resolvedItems) {
            tx.execute(
                `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
                 VALUES (?, ?, ?, ?)`,
                [orderId, line.product_id, line.quantity, line.unit_price]
            );

            const stockUpdate = tx.execute(
                `UPDATE products
                 SET stock = stock - ?
                 WHERE id = ? AND stock >= ?`,
                [line.quantity, line.product_id, line.quantity]
            );
            if (stockUpdate.changes !== 1) {
                throw new AppError(
                    "Stock changed during checkout. Please try again.",
                    409,
                    "INSUFFICIENT_STOCK"
                );
            }
        }

        // For ONCE users, protect personal information while any active order needs delivery
        if (currentUser.consent_type === "ONCE") {
            tx.execute(
                `UPDATE personal_information
                 SET retention_status = 'REQUIRED_FOR_DELIVERY', updated_at = ?
                 WHERE user_id = ? AND retention_status != 'DELETED'`,
                [nowUtc, currentUser.id]
            );

            logAudit(
                {
                    userUid: currentUser.user_uid,
                    actor: "SYSTEM",
                    action: "DELIVERY_DATA_RETAINED",
                    triggerReason: `ORDER_PLACED_${orderUid}`,
                    result: "REQUIRED_FOR_DELIVERY"
                },
                tx
            );
        }

        logAudit(
            {
                userUid: currentUser.user_uid,
                actor: "USER",
                action: "ORDER_PLACED",
                triggerReason: `${orderUid}_CONSENT_${currentUser.consent_type}`,
                result: "SUCCESS"
            },
            tx
        );

        return tx.queryOne(
            `SELECT id, order_uid, total_amount, status, created_at, updated_at, delivered_at
             FROM orders
             WHERE id = ?`,
            [orderId]
        );
    });

    return hydrateOrders([createdOrderRow])[0];
}

function listUserOrders(userId) {
    const orderRows = queryAll(
        `SELECT id, order_uid, total_amount, status, created_at, updated_at, delivered_at
         FROM orders
         WHERE user_id = ?
         ORDER BY id DESC`,
        [userId]
    );

    return hydrateOrders(orderRows);
}

function getUserOrderByUid(userId, orderUid) {
    if (typeof orderUid !== "string" || !/^ORD-[A-Z0-9-]{4,40}$/.test(orderUid.trim())) {
        throw new AppError("Invalid order ID.", 400, "INVALID_ORDER_ID");
    }

    const orderRow = queryOne(
        `SELECT id, order_uid, total_amount, status, created_at, updated_at, delivered_at
         FROM orders
         WHERE order_uid = ? AND user_id = ?`,
        [orderUid.trim(), userId]
    );

    if (!orderRow) {
        throw new AppError("Order not found.", 404, "ORDER_NOT_FOUND");
    }

    return hydrateOrders([orderRow])[0];
}

function updateOrderStatus(userId, orderUid, payload) {
    if (typeof orderUid !== "string" || !/^ORD-[A-Z0-9-]{4,40}$/.test(orderUid.trim())) {
        throw new AppError("Invalid order ID.", 400, "INVALID_ORDER_ID");
    }

    const rawStatus = payload?.status;
    if (typeof rawStatus !== "string" || !ORDER_STATUSES.includes(rawStatus.trim().toUpperCase())) {
        throw new AppError(
            `Status must be one of: ${ORDER_STATUSES.join(", ")}.`,
            400,
            "VALIDATION_ERROR"
        );
    }

    const nextStatus = rawStatus.trim().toUpperCase();
    const nowUtc = toSqliteUtc(new Date());

    const result = withTransaction((tx) => {
        const order = tx.queryOne(
            `SELECT o.id, o.order_uid, o.user_id, o.status, u.user_uid, u.consent_type
             FROM orders o
             INNER JOIN users u ON u.id = o.user_id
             WHERE o.order_uid = ? AND o.user_id = ?`,
            [orderUid.trim(), userId]
        );

        if (!order) {
            throw new AppError("Order not found.", 404, "ORDER_NOT_FOUND");
        }

        const allowed = ALLOWED_ORDER_TRANSITIONS[order.status] || [];
        if (!allowed.includes(nextStatus)) {
            throw new AppError(
                `Cannot transition order from ${order.status} to ${nextStatus}.`,
                409,
                "INVALID_STATUS_TRANSITION"
            );
        }

        const deliveredAt = nextStatus === "DELIVERED" ? nowUtc : null;
        tx.execute(
            `UPDATE orders
             SET status = ?,
                 updated_at = ?,
                 delivered_at = COALESCE(?, delivered_at)
             WHERE id = ?`,
            [nextStatus, nowUtc, deliveredAt, order.id]
        );

        // Restore product stock when an order is cancelled
        if (nextStatus === "CANCELLED") {
            const items = tx.queryAll(
                "SELECT product_id, quantity FROM order_items WHERE order_id = ?",
                [order.id]
            );
            for (const item of items) {
                tx.execute(
                    "UPDATE products SET stock = stock + ? WHERE id = ?",
                    [item.quantity, item.product_id]
                );
            }
        }

        logAudit(
            {
                userUid: order.user_uid,
                actor: "FULFILLMENT",
                action: "ORDER_STATUS_UPDATED",
                triggerReason: `${order.order_uid}_${order.status}_TO_${nextStatus}`,
                result: "SUCCESS"
            },
            tx
        );

        // Evaluate ONCE retention state
        const remainingActiveOrders = countActiveOrders(userId, tx);
        let retentionStatus = null;
        let triggerAutoDeletion = false;

        if (order.consent_type === "ONCE") {
            if (remainingActiveOrders > 0) {
                retentionStatus = "REQUIRED_FOR_DELIVERY";
                tx.execute(
                    `UPDATE personal_information
                     SET retention_status = 'REQUIRED_FOR_DELIVERY', updated_at = ?
                     WHERE user_id = ? AND retention_status != 'DELETED'`,
                    [nowUtc, userId]
                );
                if (nextStatus === "DELIVERED" || nextStatus === "CANCELLED") {
                    logAudit(
                        {
                            userUid: order.user_uid,
                            actor: "SYSTEM",
                            action: "DELIVERY_DATA_RETAINED",
                            triggerReason: `ACTIVE_ORDERS_REMAIN_${remainingActiveOrders}`,
                            result: "REQUIRED_FOR_DELIVERY"
                        },
                        tx
                    );
                }
            } else {
                retentionStatus = "ELIGIBLE_FOR_DELETION";
                triggerAutoDeletion = true;
                tx.execute(
                    `UPDATE personal_information
                     SET retention_status = 'ELIGIBLE_FOR_DELETION', updated_at = ?
                     WHERE user_id = ? AND retention_status != 'DELETED'`,
                    [nowUtc, userId]
                );
                logAudit(
                    {
                        userUid: order.user_uid,
                        actor: "SYSTEM",
                        action: "DELETION_ELIGIBILITY_MARKED",
                        triggerReason: "ALL_ACTIVE_ORDERS_COMPLETED",
                        result: "ELIGIBLE_FOR_DELETION"
                    },
                    tx
                );
            }
        }

        const updatedOrder = tx.queryOne(
            `SELECT id, order_uid, total_amount, status, created_at, updated_at, delivered_at
             FROM orders
             WHERE id = ?`,
            [order.id]
        );

        return { updatedOrder, remainingActiveOrders, retentionStatus, triggerAutoDeletion };
    });

    let autoDeletion = null;
    if (result.triggerAutoDeletion) {
        autoDeletion = executeDeletionForUser(userId, {
            triggerType: "AUTOMATIC_ONCE",
            actor: "SYSTEM",
            triggerReason: "AUTOMATIC_ONCE",
            requireCompletedOrder: true
        });
    }

    return {
        order: hydrateOrders([result.updatedOrder])[0],
        active_order_count: result.remainingActiveOrders,
        retention_status:
            autoDeletion && autoDeletion.executed ? "DELETED" : result.retentionStatus,
        auto_deletion: autoDeletion
    };
}

module.exports = {
    createOrder,
    listUserOrders,
    getUserOrderByUid,
    updateOrderStatus
};
