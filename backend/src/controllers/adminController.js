const env = require("../config/env");
const deletionService = require("../services/deletionService");
const {
    safeKeyEquals,
    issueRoleToken,
    getRoleCookieOptions
} = require("../middleware/roleAuth");
const AppError = require("../utils/AppError");

function createSession(req, res) {
    const accessKey = req.body?.access_key;
    if (!accessKey || !safeKeyEquals(String(accessKey), env.ADMIN_ACCESS_KEY)) {
        throw new AppError("Invalid admin access key.", 401, "INVALID_ADMIN_KEY");
    }

    const { token, maxAgeMs } = issueRoleToken("ADMIN");
    res.cookie(env.ADMIN_COOKIE_NAME, token, getRoleCookieOptions(maxAgeMs));

    return res.status(200).json({
        success: true,
        message: "Admin session established.",
        data: { role: "ADMIN" }
    });
}

function logout(req, res) {
    res.clearCookie(env.ADMIN_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/"
    });
    return res.status(200).json({
        success: true,
        message: "Admin session cleared."
    });
}

function getDeletions(req, res) {
    const data = deletionService.getAdminDeletionOverview();
    return res.status(200).json({
        success: true,
        data
    });
}

function runOnceSweep(req, res) {
    const data = deletionService.processEligibleOnceDeletions();
    return res.status(200).json({
        success: true,
        message: `Processed ${data.completed_count} eligible ONCE deletion(s).`,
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
    getDeletions,
    runOnceSweep,
    verifyDeletion
};
