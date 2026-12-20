const env = require("../config/env");
const AppError = require("../utils/AppError");

function errorHandler(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }

    // Handle malformed JSON request bodies cleanly
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return res.status(400).json({
            success: false,
            error: {
                code: "INVALID_JSON",
                message: "Request body contains invalid JSON."
            }
        });
    }

    if (err instanceof AppError) {
        const payload = {
            success: false,
            error: {
                code: err.code,
                message: err.message
            }
        };
        if (err.details) {
            payload.error.details = err.details;
        }
        return res.status(err.statusCode).json(payload);
    }

    // Log safe error summary without dumping request payloads or PII
    console.error(`[error] ${req.method} ${req.originalUrl.split("?")[0]}:`, err.message);
    if (!env.IS_PRODUCTION && err.stack) {
        console.error(err.stack.split("\n").slice(0, 4).join("\n"));
    }

    return res.status(500).json({
        success: false,
        error: {
            code: "INTERNAL_ERROR",
            message: "An unexpected error occurred. Please try again later."
        }
    });
}

module.exports = errorHandler;
