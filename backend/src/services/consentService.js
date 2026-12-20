const { queryOne, withTransaction } = require("../config/database");
const { logAudit, getRecentAuditEvents } = require("./auditService");
const { executeDeletionForUser } = require("./deletionService");
const AppError = require("../utils/AppError");
const {
    ACTIVE_ORDER_STATUSES,
    validateConsentType,
    toSqliteUtc
} = require("../utils/validators");

function countActiveOrders(userId, runner = null) {
    const qOne = runner ? runner.queryOne : queryOne;
    const placeholders = ACTIVE_ORDER_STATUSES.map(() => "?").join(", ");
    const row = qOne(
        `SELECT COUNT(*) AS count
         FROM orders
         WHERE user_id = ? AND status IN (${placeholders})`,
        [userId, ...ACTIVE_ORDER_STATUSES]
    );
    return row ? Number(row.count) : 0;
}

function describeRetentionPolicy(consentType, retentionStatus, activeOrderCount) {
    if (consentType === "NO") {
        return "This account has a retired consent setting. Select ONCE or STORE to enable checkout.";
    }
    if (consentType === "STORE") {
        return "Personal information is retained until you explicitly request deletion.";
    }
    // ONCE mode
    if (activeOrderCount > 0 || retentionStatus === "REQUIRED_FOR_DELIVERY") {
        return `Your delivery information is temporarily retained because ${activeOrderCount} active order(s) require delivery.`;
    }
    if (retentionStatus === "ELIGIBLE_FOR_DELETION") {
        return "All active orders are completed. Your personal information is eligible for automatic deletion under ONCE consent.";
    }
    return "Personal information will be used only for active orders and automatically deleted once all active orders are delivered or cancelled.";
}

function getConsentStatus(userId) {
    const userRow = queryOne(
        `SELECT id, user_uid, consent_type, consent_updated_at, account_status
         FROM users
         WHERE id = ?`,
        [userId]
    );
    if (!userRow) {
        throw new AppError("Account not found.", 404, "USER_NOT_FOUND");
    }

    const piRow = queryOne(
        `SELECT retention_status, updated_at
         FROM personal_information
         WHERE user_id = ?`,
        [userId]
    );

    const activeOrderCount = countActiveOrders(userId);
    const retentionStatus = piRow ? piRow.retention_status : "DELETED";

    return {
        user_uid: userRow.user_uid,
        consent_type: userRow.consent_type,
        consent_updated_at: userRow.consent_updated_at,
        retention_status: retentionStatus,
        active_order_count: activeOrderCount,
        checkout_allowed: userRow.consent_type === "ONCE" || userRow.consent_type === "STORE",
        deletion_engine_pending: retentionStatus === "ELIGIBLE_FOR_DELETION",
        policy_summary: describeRetentionPolicy(
            userRow.consent_type,
            retentionStatus,
            activeOrderCount
        ),
        recent_events: getRecentAuditEvents(userRow.user_uid, 12)
    };
}

function updateConsent(userId, payload) {
    const rawConsentType = payload?.consent_type;
    const validationErr = validateConsentType(rawConsentType);
    if (validationErr) {
        throw new AppError(validationErr, 400, "VALIDATION_ERROR", {
            consent_type: validationErr
        });
    }

    const nextConsent = rawConsentType.trim().toUpperCase();
    const nowUtc = toSqliteUtc(new Date());
    let shouldAutoDelete = false;

    withTransaction((tx) => {
        const userRow = tx.queryOne(
            `SELECT id, user_uid, consent_type
             FROM users
             WHERE id = ?`,
            [userId]
        );
        if (!userRow) {
            throw new AppError("Account not found.", 404, "USER_NOT_FOUND");
        }

        const previousConsent = userRow.consent_type;
        if (previousConsent === nextConsent) {
            // Explicit no-op; never alter consent_updated_at or pretend it changed
            return;
        }

        tx.execute(
            `UPDATE users
             SET consent_type = ?, consent_updated_at = ?, updated_at = ?
             WHERE id = ?`,
            [nextConsent, nowUtc, nowUtc, userId]
        );

        const activeOrderCount = countActiveOrders(userId, tx);
        const completedRow = tx.queryOne(
            `SELECT COUNT(*) AS count
             FROM orders
             WHERE user_id = ? AND status IN ('DELIVERED', 'CANCELLED')`,
            [userId]
        );
        const completedOrderCount = completedRow ? Number(completedRow.count) : 0;

        let nextRetentionStatus = "ACTIVE";
        if (nextConsent === "ONCE") {
            if (activeOrderCount > 0) {
                nextRetentionStatus = "REQUIRED_FOR_DELIVERY";
            } else if (completedOrderCount > 0) {
                nextRetentionStatus = "ELIGIBLE_FOR_DELETION";
                shouldAutoDelete = true;
            } else {
                nextRetentionStatus = "ACTIVE";
            }
        }

        tx.execute(
            `UPDATE personal_information
             SET retention_status = ?, updated_at = ?
             WHERE user_id = ? AND retention_status != 'DELETED'`,
            [nextRetentionStatus, nowUtc, userId]
        );

        logAudit(
            {
                userUid: userRow.user_uid,
                actor: "USER",
                action: "CONSENT_UPDATED",
                triggerReason: `${previousConsent}_TO_${nextConsent}`,
                result: "SUCCESS"
            },
            tx
        );

        if (nextConsent === "ONCE" && activeOrderCount > 0) {
            logAudit(
                {
                    userUid: userRow.user_uid,
                    actor: "SYSTEM",
                    action: "DELIVERY_DATA_RETAINED",
                    triggerReason: `ACTIVE_ORDERS_${activeOrderCount}`,
                    result: "REQUIRED_FOR_DELIVERY"
                },
                tx
            );
        } else if (shouldAutoDelete) {
            logAudit(
                {
                    userUid: userRow.user_uid,
                    actor: "SYSTEM",
                    action: "DELETION_ELIGIBILITY_MARKED",
                    triggerReason: "ALL_ACTIVE_ORDERS_COMPLETED",
                    result: "ELIGIBLE_FOR_DELETION"
                },
                tx
            );
        }
    });

    let autoDeletion = null;
    if (shouldAutoDelete) {
        autoDeletion = executeDeletionForUser(userId, {
            triggerType: "AUTOMATIC_ONCE",
            actor: "SYSTEM",
            triggerReason: "AUTOMATIC_ONCE",
            requireCompletedOrder: true
        });
    }

    const status = getConsentStatus(userId);
    if (autoDeletion && autoDeletion.executed) {
        return {
            ...status,
            deletion_engine_pending: false,
            policy_summary:
                "All completed orders remain preserved under your pseudonymous ID, while your personal and delivery information have been automatically deleted under ONCE consent.",
            auto_deletion: autoDeletion
        };
    }

    return status;
}

module.exports = {
    countActiveOrders,
    getConsentStatus,
    updateConsent
};
