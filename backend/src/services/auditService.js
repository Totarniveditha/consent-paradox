const { execute, queryAll } = require("../config/database");

/**
 * Record a non-PII operational or privacy event in audit_logs.
 * Only pseudonymous user_uid and structured action labels are stored.
 */
function logAudit({ userUid = null, actor, action, triggerReason = null, result }, runner = null) {
    const execFn = runner ? runner.execute : execute;
    execFn(
        `INSERT INTO audit_logs (user_uid, actor, action, trigger_reason, result)
         VALUES (?, ?, ?, ?, ?)`,
        [
            userUid ? String(userUid) : null,
            String(actor || "SYSTEM").slice(0, 64),
            String(action || "UNKNOWN").slice(0, 100),
            triggerReason ? String(triggerReason).slice(0, 200) : null,
            String(result || "SUCCESS").slice(0, 64)
        ]
    );
}

function getRecentAuditEvents(userUid, limit = 15) {
    const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);
    return queryAll(
        `SELECT actor, action, trigger_reason, result, created_at
         FROM audit_logs
         WHERE user_uid = ?
         ORDER BY id DESC
         LIMIT ?`,
        [userUid, safeLimit]
    );
}

/**
 * Auditor query returning strictly non-PII audit log records with optional filters.
 */
function getAuditLogsForAuditor({ action, result, userUid, limit = 100 } = {}) {
    const conditions = [];
    const params = [];

    if (typeof action === "string" && action.trim() && action.trim().toUpperCase() !== "ALL") {
        conditions.push("action = ?");
        params.push(action.trim().toUpperCase());
    }

    if (typeof result === "string" && result.trim() && result.trim().toUpperCase() !== "ALL") {
        conditions.push("result = ?");
        params.push(result.trim().toUpperCase());
    }

    if (typeof userUid === "string" && userUid.trim()) {
        conditions.push("user_uid LIKE ?");
        params.push(`%${userUid.trim().slice(0, 60)}%`);
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const logs = queryAll(
        `SELECT id, user_uid, actor, action, trigger_reason, result, created_at
         FROM audit_logs
         ${whereClause}
         ORDER BY id DESC
         LIMIT ?`,
        [...params, safeLimit]
    );

    const actions = queryAll(
        "SELECT DISTINCT action FROM audit_logs ORDER BY action ASC"
    ).map((r) => r.action);

    const results = queryAll(
        "SELECT DISTINCT result FROM audit_logs ORDER BY result ASC"
    ).map((r) => r.result);

    return {
        logs,
        filters: { actions, results },
        privacy_note:
            "Audit logs contain strictly pseudonymous user IDs, actions, triggers, timestamps, and outcomes — no names, emails, phones, or addresses."
    };
}

module.exports = {
    logAudit,
    getRecentAuditEvents,
    getAuditLogsForAuditor
};
