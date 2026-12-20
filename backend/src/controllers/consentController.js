const env = require("../config/env");
const consentService = require("../services/consentService");

function getConsent(req, res) {
    const data = consentService.getConsentStatus(req.user.id);
    return res.status(200).json({
        success: true,
        data
    });
}

function updateConsent(req, res) {
    const data = consentService.updateConsent(req.user.id, req.body);
    if (data.auto_deletion && data.auto_deletion.executed) {
        res.clearCookie(env.SESSION_COOKIE_NAME, {
            httpOnly: true,
            sameSite: "lax",
            secure: env.IS_PRODUCTION,
            path: "/"
        });
    }
    return res.status(200).json({
        success: true,
        message:
            data.auto_deletion && data.auto_deletion.executed
                ? "Consent updated to ONCE. All completed orders triggered automatic personal-data deletion."
                : "Consent preference updated.",
        data
    });
}

module.exports = {
    getConsent,
    updateConsent
};
