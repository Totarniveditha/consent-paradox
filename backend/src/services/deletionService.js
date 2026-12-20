const crypto = require("crypto");
const { queryAll, queryOne, execute, withTransaction } = require("../config/database");
const { logAudit } = require("./auditService");
const AppError = require("../utils/AppError");
const { ACTIVE_ORDER_STATUSES, toSqliteUtc, roundCurrency } = require("../utils/validators");

const USER_UID_REGEX = /^USR-[A-Z0-9-]{4,60}$/;

function generateRequestUid() {
    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
    return `DEL-${suffix}`;
}

function countUserOrderBreakdown(userId, runner = null) {
    const qOne = runner ? runner.queryOne : queryOne;
    const placeholders = ACTIVE_ORDER_STATUSES.map(() => "?").join(", ");
    const activeRow = qOne(
        `SELECT COUNT(*) AS count
         FROM orders
         WHERE user_id = ? AND status IN (${placeholders})`,
        [userId, ...ACTIVE_ORDER_STATUSES]
    );
    const completedRow = qOne(
        `SELECT COUNT(*) AS count
         FROM orders
         WHERE user_id = ? AND status IN ('DELIVERED', 'CANCELLED')`,
        [userId]
    );
    return {
        activeOrders: activeRow ? Number(activeRow.count) : 0,
        completedOrders: completedRow ? Number(completedRow.count) : 0
    };
}

function formatDeletionRequest(row) {
    if (!row) return null;
    return {
        request_uid: row.request_uid,
        user_uid: row.user_uid,
        trigger_type: row.trigger_type,
        status: row.status,
        personal_info_deleted: Number(row.personal_info_deleted),
        delivery_info_deleted: Number(row.delivery_info_deleted),
        sessions_revoked: Number(row.sessions_revoked),
        orders_preserved: Number(row.orders_preserved),
        order_items_preserved: Number(row.order_items_preserved),
        failure_reason: row.failure_reason || null,
        requested_at: row.requested_at,
        completed_at: row.completed_at || null
    };
}

/**
 * Independently verify deletion state for a pseudonymous user_uid.
 * Returns zero PII — strictly existence checks, counts, and pseudonymous order summaries.
 */
function verifyDeletionByUserUid(userUid) {
    if (typeof userUid !== "string" || !USER_UID_REGEX.test(userUid.trim())) {
        throw new AppError("Invalid pseudonymous user ID.", 400, "INVALID_USER_UID");
    }

    const normalizedUid = userUid.trim();
    const userRow = queryOne(
        `SELECT id, user_uid, consent_type, account_status, created_at, deleted_at
         FROM users
         WHERE user_uid = ?`,
        [normalizedUid]
    );

    if (!userRow) {
        throw new AppError("Pseudonymous user record not found.", 404, "USER_NOT_FOUND");
    }

    const personalInfoCount = Number(
        queryOne(
            "SELECT COUNT(*) AS count FROM personal_information WHERE user_id = ?",
            [userRow.id]
        ).count
    );

    const deliveryInfoCount = Number(
        queryOne(
            "SELECT COUNT(*) AS count FROM order_delivery_info WHERE user_id = ?",
            [userRow.id]
        ).count
    );

    const activeSessionsCount = Number(
        queryOne(
            "SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND revoked_at IS NULL",
            [userRow.id]
        ).count
    );

    const totalSessionsCount = Number(
        queryOne(
            "SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?",
            [userRow.id]
        ).count
    );

    const preservedOrders = queryAll(
        `SELECT order_uid, total_amount, status, created_at, delivered_at
         FROM orders
         WHERE user_id = ?
         ORDER BY id DESC`,
        [userRow.id]
    ).map((o) => ({
        order_uid: o.order_uid,
        total_amount: roundCurrency(o.total_amount),
        status: o.status,
        created_at: o.created_at,
        delivered_at: o.delivered_at || null
    }));

    const preservedOrderItemsCount = Number(
        queryOne(
            `SELECT COUNT(*) AS count
             FROM order_items oi
             INNER JOIN orders o ON o.id = oi.order_id
             WHERE o.user_id = ?`,
            [userRow.id]
        ).count
    );

    const deletionAuditRow = queryOne(
        `SELECT actor, action, trigger_reason, result, created_at
         FROM audit_logs
         WHERE user_uid = ? AND action = 'PERSONAL_DATA_DELETED' AND result = 'COMPLETED'
         ORDER BY id DESC
         LIMIT 1`,
        [userRow.user_uid]
    );

    const latestRequest = queryOne(
        `SELECT request_uid, user_uid, trigger_type, status,
                personal_info_deleted, delivery_info_deleted, sessions_revoked,
                orders_preserved, order_items_preserved, failure_reason,
                requested_at, completed_at
         FROM deletion_requests
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 1`,
        [userRow.id]
    );

    const checks = {
        personal_information_deleted: {
            passed: personalInfoCount === 0,
            remaining_rows: personalInfoCount
        },
        delivery_info_deleted: {
            passed: deliveryInfoCount === 0,
            remaining_rows: deliveryInfoCount
        },
        sessions_revoked: {
            passed: activeSessionsCount === 0,
            active_sessions: activeSessionsCount,
            total_sessions: totalSessionsCount
        },
        pseudonymous_identity_preserved: {
            passed: Boolean(userRow.user_uid) && userRow.account_status === "DELETED",
            account_status: userRow.account_status,
            deleted_at: userRow.deleted_at || null
        },
        orders_preserved: {
            passed: true,
            order_count: preservedOrders.length,
            orders: preservedOrders
        },
        order_items_preserved: {
            passed: preservedOrders.length === 0 || preservedOrderItemsCount > 0,
            item_count: preservedOrderItemsCount
        },
        audit_record_exists: {
            passed: Boolean(deletionAuditRow),
            latest_event: deletionAuditRow || null
        }
    };

    const allChecksPassed =
        checks.personal_information_deleted.passed &&
        checks.delivery_info_deleted.passed &&
        checks.sessions_revoked.passed &&
        checks.pseudonymous_identity_preserved.passed &&
        checks.orders_preserved.passed &&
        checks.order_items_preserved.passed &&
        checks.audit_record_exists.passed;

    return {
        user_uid: userRow.user_uid,
        consent_type: userRow.consent_type,
        account_status: userRow.account_status,
        verified_at: toSqliteUtc(new Date()),
        all_checks_passed: allChecksPassed,
        deletion_request: formatDeletionRequest(latestRequest),
        checks,
        scope_note:
            "This verification confirms deletion from active application database tables (personal_information and order_delivery_info) and revocation of active sessions. It does not claim erasure of external copies, screenshots, or pre-existing backups."
    };
}

/**
 * Execute an atomic, idempotent personal-data deletion for a user.
 * Preserves pseudonymous user identity (users), orders, order_items, and audit_logs.
 */
function executeDeletionForUser(userId, { triggerType, actor, triggerReason, requireCompletedOrder = false }) {
    if (!["AUTOMATIC_ONCE", "USER_REQUESTED"].includes(triggerType)) {
        throw new AppError("Invalid deletion trigger type.", 400, "INVALID_TRIGGER_TYPE");
    }

    const userRow = queryOne(
        `SELECT id, user_uid, consent_type, account_status, deleted_at
         FROM users
         WHERE id = ?`,
        [userId]
    );

    if (!userRow) {
        throw new AppError("Account not found.", 404, "USER_NOT_FOUND");
    }

    // Idempotency: if already deleted, return existing completed record + live verification
    if (userRow.account_status === "DELETED") {
        const existingReq = queryOne(
            `SELECT request_uid, user_uid, trigger_type, status,
                    personal_info_deleted, delivery_info_deleted, sessions_revoked,
                    orders_preserved, order_items_preserved, failure_reason,
                    requested_at, completed_at
             FROM deletion_requests
             WHERE user_id = ? AND status = 'COMPLETED'
             ORDER BY id DESC
             LIMIT 1`,
            [userRow.id]
        );
        return {
            executed: false,
            already_deleted: true,
            deletion_request: formatDeletionRequest(existingReq),
            verification_report: verifyDeletionByUserUid(userRow.user_uid)
        };
    }

    // Safety guard for automatic ONCE deletion: never delete while active orders need delivery
    if (triggerType === "AUTOMATIC_ONCE") {
        if (userRow.consent_type !== "ONCE") {
            return { executed: false, skipped: true, reason: "NOT_ONCE_CONSENT" };
        }
        const { activeOrders, completedOrders } = countUserOrderBreakdown(userRow.id);
        if (activeOrders > 0) {
            return { executed: false, skipped: true, reason: "ACTIVE_ORDERS_REMAIN", active_orders: activeOrders };
        }
        if (requireCompletedOrder && completedOrders === 0) {
            return { executed: false, skipped: true, reason: "NO_COMPLETED_ORDERS_YET" };
        }
    }

    // Persist PENDING deletion request FIRST so failures remain durably tracked even after rollback
    const nowUtc = toSqliteUtc(new Date());
    const requestUid = generateRequestUid();

    execute(
        `INSERT INTO deletion_requests
            (request_uid, user_id, user_uid, trigger_type, status, requested_at)
         VALUES (?, ?, ?, ?, 'PENDING', ?)`,
        [requestUid, userRow.id, userRow.user_uid, triggerType, nowUtc]
    );

    try {
        withTransaction((tx) => {
            // Re-check inside transaction to avoid races
            if (triggerType === "AUTOMATIC_ONCE") {
                const { activeOrders } = countUserOrderBreakdown(userRow.id, tx);
                if (activeOrders > 0) {
                    throw new Error("ACTIVE_ORDERS_PRESENT");
                }
            }

            // 1. Delete per-order delivery information
            const deliveryRes = tx.execute(
                "DELETE FROM order_delivery_info WHERE user_id = ?",
                [userRow.id]
            );

            // 2. Delete personal information
            const personalRes = tx.execute(
                "DELETE FROM personal_information WHERE user_id = ?",
                [userRow.id]
            );

            // 3. Revoke all active sessions
            const sessionsRes = tx.execute(
                `UPDATE sessions
                 SET revoked_at = ?
                 WHERE user_id = ? AND revoked_at IS NULL`,
                [nowUtc, userRow.id]
            );

            // 4. Count preserved pseudonymous order history & line items
            const ordersPreserved = Number(
                tx.queryOne("SELECT COUNT(*) AS count FROM orders WHERE user_id = ?", [userRow.id]).count
            );
            const orderItemsPreserved = Number(
                tx.queryOne(
                    `SELECT COUNT(*) AS count
                     FROM order_items oi
                     INNER JOIN orders o ON o.id = oi.order_id
                     WHERE o.user_id = ?`,
                    [userRow.id]
                ).count
            );

            // 5. Mark pseudonymous account DELETED and overwrite password hash with unusable sentinel
            tx.execute(
                `UPDATE users
                 SET account_status = 'DELETED',
                     password_hash = 'DELETED',
                     deleted_at = ?,
                     updated_at = ?
                 WHERE id = ?`,
                [nowUtc, nowUtc, userRow.id]
            );

            // 6. Finalize deletion request record
            tx.execute(
                `UPDATE deletion_requests
                 SET status = 'COMPLETED',
                     personal_info_deleted = ?,
                     delivery_info_deleted = ?,
                     sessions_revoked = ?,
                     orders_preserved = ?,
                     order_items_preserved = ?,
                     completed_at = ?
                 WHERE request_uid = ?`,
                [
                    personalRes.changes,
                    deliveryRes.changes,
                    sessionsRes.changes,
                    ordersPreserved,
                    orderItemsPreserved,
                    nowUtc,
                    requestUid
                ]
            );

            // 7. Write privacy-safe audit log (zero PII)
            logAudit(
                {
                    userUid: userRow.user_uid,
                    actor: actor || (triggerType === "AUTOMATIC_ONCE" ? "SYSTEM" : "USER"),
                    action: "PERSONAL_DATA_DELETED",
                    triggerReason: triggerReason || triggerType,
                    result: "COMPLETED"
                },
                tx
            );
        });
    } catch (error) {
        const sanitizedReason =
            error.message === "ACTIVE_ORDERS_PRESENT"
                ? "Active orders still require delivery."
                : "Deletion transaction failed and was rolled back safely.";

        execute(
            `UPDATE deletion_requests
             SET status = 'FAILED',
                 failure_reason = ?,
                 completed_at = ?
             WHERE request_uid = ?`,
            [sanitizedReason, toSqliteUtc(new Date()), requestUid]
        );

        logAudit({
            userUid: userRow.user_uid,
            actor: actor || (triggerType === "AUTOMATIC_ONCE" ? "SYSTEM" : "USER"),
            action: "PERSONAL_DATA_DELETED",
            triggerReason: triggerReason || triggerType,
            result: "FAILED"
        });

        throw new AppError(sanitizedReason, 500, "DELETION_FAILED");
    }

    const completedRow = queryOne(
        `SELECT request_uid, user_uid, trigger_type, status,
                personal_info_deleted, delivery_info_deleted, sessions_revoked,
                orders_preserved, order_items_preserved, failure_reason,
                requested_at, completed_at
         FROM deletion_requests
         WHERE request_uid = ?`,
        [requestUid]
    );

    const verificationReport = verifyDeletionByUserUid(userRow.user_uid);

    if (!verificationReport.all_checks_passed) {
        // Never falsely claim deletion succeeded if verification fails
        execute(
            `UPDATE deletion_requests
             SET status = 'FAILED',
                 failure_reason = 'Post-deletion verification check failed.'
             WHERE request_uid = ?`,
            [requestUid]
        );
        logAudit({
            userUid: userRow.user_uid,
            actor: "SYSTEM",
            action: "DELETION_VERIFICATION_FAILED",
            triggerReason: requestUid,
            result: "FAILED"
        });
        throw new AppError(
            "Deletion could not be fully verified.",
            500,
            "DELETION_VERIFICATION_FAILED"
        );
    }

    return {
        executed: true,
        already_deleted: false,
        deletion_request: formatDeletionRequest(completedRow),
        verification_report: verificationReport
    };
}

/**
 * User-requested erasure endpoint logic with explicit confirmation validation.
 */
function requestUserDeletion(userId, payload) {
    const confirmed = payload?.confirm === true;
    const confirmationText = String(payload?.confirmation_text || "")
        .trim()
        .toUpperCase();

    if (!confirmed || confirmationText !== "DELETE MY DATA") {
        throw new AppError(
            'Explicit confirmation required. Check the acknowledgement box and type "DELETE MY DATA".',
            400,
            "CONFIRMATION_REQUIRED"
        );
    }

    return executeDeletionForUser(userId, {
        triggerType: "USER_REQUESTED",
        actor: "USER",
        triggerReason: "USER_REQUESTED"
    });
}

/**
 * Sweep all active ONCE users whose orders are all DELIVERED/CANCELLED
 * (with at least 1 completed order) and execute automatic deletion.
 */
function processEligibleOnceDeletions() {
    const candidates = queryAll(
        `SELECT u.id, u.user_uid
         FROM users u
         WHERE u.account_status = 'ACTIVE'
           AND u.consent_type = 'ONCE'
           AND NOT EXISTS (
               SELECT 1 FROM orders o
               WHERE o.user_id = u.id
                 AND o.status IN ('PLACED', 'PROCESSING', 'SHIPPED')
           )
           AND EXISTS (
               SELECT 1 FROM orders o
               WHERE o.user_id = u.id
                 AND o.status IN ('DELIVERED', 'CANCELLED')
           )
           AND (
               EXISTS (SELECT 1 FROM personal_information pi WHERE pi.user_id = u.id)
               OR EXISTS (SELECT 1 FROM order_delivery_info od WHERE od.user_id = u.id)
           )`
    );

    const processed = [];
    const failed = [];

    for (const candidate of candidates) {
        try {
            const result = executeDeletionForUser(candidate.id, {
                triggerType: "AUTOMATIC_ONCE",
                actor: "SYSTEM",
                triggerReason: "AUTOMATIC_ONCE",
                requireCompletedOrder: true
            });
            if (result.executed) {
                processed.push({
                    user_uid: candidate.user_uid,
                    request_uid: result.deletion_request.request_uid,
                    status: result.deletion_request.status
                });
            }
        } catch (err) {
            failed.push({
                user_uid: candidate.user_uid,
                error: err.message
            });
        }
    }

    return {
        checked_count: candidates.length,
        completed_count: processed.length,
        failed_count: failed.length,
        processed,
        failed
    };
}

/**
 * Admin overview: strictly non-PII counts and deletion request history.
 */
function getAdminDeletionOverview() {
    const summaryRow = queryOne(
        `SELECT
            COUNT(*) AS total_requests,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_deletions,
            SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_deletions,
            SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed_deletions
         FROM deletion_requests`
    );

    const eligibleRow = queryOne(
        `SELECT COUNT(*) AS count
         FROM users u
         WHERE u.account_status = 'ACTIVE'
           AND u.consent_type = 'ONCE'
           AND NOT EXISTS (
               SELECT 1 FROM orders o
               WHERE o.user_id = u.id
                 AND o.status IN ('PLACED', 'PROCESSING', 'SHIPPED')
           )
           AND EXISTS (
               SELECT 1 FROM orders o
               WHERE o.user_id = u.id
                 AND o.status IN ('DELIVERED', 'CANCELLED')
           )`
    );

    const requests = queryAll(
        `SELECT request_uid, user_uid, trigger_type, status,
                personal_info_deleted, delivery_info_deleted, sessions_revoked,
                orders_preserved, order_items_preserved, failure_reason,
                requested_at, completed_at
         FROM deletion_requests
         ORDER BY id DESC
         LIMIT 200`
    ).map(formatDeletionRequest);

    return {
        summary: {
            total_requests: Number(summaryRow?.total_requests || 0),
            completed_deletions: Number(summaryRow?.completed_deletions || 0),
            pending_deletions: Number(summaryRow?.pending_deletions || 0),
            failed_deletions: Number(summaryRow?.failed_deletions || 0),
            eligible_once_users: Number(eligibleRow?.count || 0)
        },
        requests,
        privacy_note:
            "This admin view exposes only pseudonymous user IDs, deletion statuses, timestamps, and aggregate counts. Personal information is never displayed."
    };
}

module.exports = {
    verifyDeletionByUserUid,
    executeDeletionForUser,
    requestUserDeletion,
    processEligibleOnceDeletions,
    getAdminDeletionOverview
};
