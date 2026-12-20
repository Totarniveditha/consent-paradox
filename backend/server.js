const path = require("path");
const express = require("express");
const cors = require("cors");

const env = require("./src/config/env");
const connectDatabase = require("./src/config/database");
const { securityHeaders, safeRequestLogger } = require("./src/middleware/security");
const errorHandler = require("./src/middleware/errorHandler");

const authRoutes = require("./src/routes/authRoutes");
const consentRoutes = require("./src/routes/consentRoutes");
const productRoutes = require("./src/routes/productRoutes");
const orderRoutes = require("./src/routes/orderRoutes");
const privacyRoutes = require("./src/routes/privacyRoutes");
const adminRoutes = require("./src/routes/adminRoutes");
const auditorRoutes = require("./src/routes/auditorRoutes");
const { processEligibleOnceDeletions } = require("./src/services/deletionService");

function createApp() {
    const app = express();
    app.disable("x-powered-by");

    // Baseline security & safe logging
    app.use(securityHeaders);
    app.use(safeRequestLogger);

    // Allow credentialed requests from configured origin (same-origin works automatically)
    const allowedOrigins = new Set([
        env.FRONTEND_ORIGIN,
        `http://localhost:${env.PORT}`,
        `http://127.0.0.1:${env.PORT}`
    ]);
    app.use(
        cors({
            origin(origin, callback) {
                if (!origin || allowedOrigins.has(origin)) {
                    return callback(null, true);
                }
                return callback(null, false);
            },
            credentials: true
        })
    );

    app.use(express.json({ limit: "100kb" }));

    // Health check endpoint
    app.get("/api/health", (req, res) => {
        res.status(200).json({
            success: true,
            message: "Consent Paradox backend is running!",
            database: "connected"
        });
    });

    // API routes
    app.use("/api/auth", authRoutes);
    app.use("/api/consent", consentRoutes);
    app.use("/api/products", productRoutes);
    app.use("/api/orders", orderRoutes);
    app.use("/api/privacy", privacyRoutes);
    app.use("/api/admin", adminRoutes);
    app.use("/api/auditor", auditorRoutes);

    // Unknown API route handler
    app.use("/api", (req, res) => {
        res.status(404).json({
            success: false,
            error: {
                code: "NOT_FOUND",
                message: "API endpoint not found."
            }
        });
    });

    // Serve vanilla HTML/CSS/JS frontend (same-origin with API)
    app.use(express.static(env.FRONTEND_DIR));

    // Non-API fallback serves index.html (Express 5 compatible)
    app.use((req, res) => {
        if (req.method === "GET" || req.method === "HEAD") {
            return res.sendFile(path.join(env.FRONTEND_DIR, "index.html"));
        }
        return res.status(404).json({
            success: false,
            error: {
                code: "NOT_FOUND",
                message: "Endpoint not found."
            }
        });
    });

    // Centralized error handler
    app.use(errorHandler);

    return app;
}

async function startServer() {
    try {
        const db = await connectDatabase();

        // Execute automatic deletion sweep on startup for any previously eligible ONCE accounts
        const sweep = processEligibleOnceDeletions();
        if (sweep.completed_count > 0 || sweep.failed_count > 0) {
            console.log(
                `[deletion-engine] Startup ONCE sweep: ${sweep.completed_count} completed, ${sweep.failed_count} failed.`
            );
        }

        const app = createApp();
        app.locals.db = db;

        app.listen(env.PORT, () => {
            console.log(`Consent Paradox running at http://localhost:${env.PORT}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
}

if (require.main === module) {
    startServer();
}

module.exports = { createApp, startServer };
