const env = require("../config/env");
const authService = require("../services/authService");

function getCookieOptions(maxAgeMs) {
    return {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/",
        maxAge: maxAgeMs
    };
}

async function register(req, res) {
    const { data, session } = await authService.registerUser(req.body);
    res.cookie(env.SESSION_COOKIE_NAME, session.token, getCookieOptions(session.maxAgeMs));
    return res.status(201).json({
        success: true,
        message: "Account created successfully.",
        data
    });
}

async function login(req, res) {
    const { data, session } = await authService.loginUser(req.body);
    res.cookie(env.SESSION_COOKIE_NAME, session.token, getCookieOptions(session.maxAgeMs));
    return res.status(200).json({
        success: true,
        message: "Logged in successfully.",
        data
    });
}

function logout(req, res) {
    authService.logoutSession({
        tokenHash: req.sessionTokenHash,
        userUid: req.user?.userUid
    });
    res.clearCookie(env.SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/"
    });
    return res.status(200).json({
        success: true,
        message: "Logged out and session revoked."
    });
}

function me(req, res) {
    const data = authService.getCurrentUser(req.user.id);
    return res.status(200).json({
        success: true,
        data
    });
}

module.exports = {
    register,
    login,
    logout,
    me
};
