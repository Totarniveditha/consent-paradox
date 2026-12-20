const env = require("../config/env");
const deletionService = require("../services/deletionService");

function deleteMyData(req, res) {
    const result = deletionService.requestUserDeletion(req.user.id, req.body);

    // Clear user session cookie since all sessions have been revoked
    res.clearCookie(env.SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/"
    });

    return res.status(200).json({
        success: true,
        message: result.already_deleted
            ? "Personal information was already deleted."
            : "Personal and delivery information deleted and verified.",
        data: result
    });
}

module.exports = {
    deleteMyData
};
