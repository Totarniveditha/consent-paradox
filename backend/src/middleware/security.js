/**
 * Apply baseline security headers to all HTTP responses.
 */
function securityHeaders(req, res, next) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
}

/**
 * Prevent caching of sensitive API responses (auth, consent, personal info, orders).
 */
function noStore(req, res, next) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
}

/**
 * Safe request logger: logs ONLY HTTP method, pathname (without query string),
 * status code, and duration. Never logs request bodies, cookies, tokens, or PII.
 */
function safeRequestLogger(req, res, next) {
    const start = Date.now();
    const safePath = req.originalUrl.split("?")[0];

    res.on("finish", () => {
        if (safePath.startsWith("/api/")) {
            const durationMs = Date.now() - start;
            console.log(`${req.method} ${safePath} ${res.statusCode} ${durationMs}ms`);
        }
    });

    next();
}

/**
 * Parse Cookie header safely without adding an external dependency.
 */
function parseCookies(cookieHeader) {
    const cookies = Object.create(null);
    if (!cookieHeader || typeof cookieHeader !== "string") {
        return cookies;
    }

    const pairs = cookieHeader.split(";");
    for (const pair of pairs) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx === -1) continue;
        const key = pair.slice(0, eqIdx).trim();
        const rawVal = pair.slice(eqIdx + 1).trim();
        if (!key) continue;
        try {
            cookies[key] = decodeURIComponent(rawVal);
        } catch {
            cookies[key] = rawVal;
        }
    }
    return cookies;
}

module.exports = {
    securityHeaders,
    noStore,
    safeRequestLogger,
    parseCookies
};
