const env = require("../config/env");
const auditService = require("../services/auditService");
const deletionService = require("../services/deletionService");
const {
    safeKeyEquals,
    issueRoleToken,
    getRoleCookieOptions
} = require("../middleware/roleAuth");
const AppError = require("../utils/AppError");

function createSession(req, res) {
    const accessKey = req.body?.access_key;
    if (!accessKey || !safeKeyEquals(String(accessKey), env.AUDITOR_ACCESS_KEY)) {
        throw new AppError("Invalid auditor access key.", 401, "INVALID_AUDITOR_KEY");
    }

    const { token, maxAgeMs } = issueRoleToken("AUDITOR");
    res.cookie(env.AUDITOR_COOKIE_NAME, token, getRoleCookieOptions(maxAgeMs));

    return res.status(200).json({
        success: true,
        message: "Auditor session established.",
        data: { role: "AUDITOR" }
    });
}

function logout(req, res) {
    res.clearCookie(env.AUDITOR_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/"
    });
    return res.status(200).json({
        success: true,
        message: "Auditor session cleared."
    });
}

function getLogs(req, res) {
    const data = auditService.getAuditLogsForAuditor({
        action: req.query.action,
        result: req.query.result,
        userUid: req.query.user_uid,
        limit: req.query.limit
    });
    return res.status(200).json({
        success: true,
        data
    });
}

function verifyDeletion(req, res) {
    const report = deletionService.verifyDeletionByUserUid(req.params.userUid);
    return res.status(200).json({
        success: true,
        data: { verification_report: report }
    });
}

module.exports = {
    createSession,
    logout,
    getLogs,
    verifyDeletion
};
