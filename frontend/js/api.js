// Consent Paradox — REST API Client
// Uses HttpOnly cookie sessions via credentials: "include".
// Never stores auth tokens or PII in localStorage/sessionStorage.

window.CPApi = (function () {
    async function request(path, options = {}) {
        const config = {
            method: options.method || "GET",
            credentials: "include",
            headers: {
                Accept: "application/json",
                ...(options.headers || {})
            }
        };

        if (options.body !== undefined) {
            config.headers["Content-Type"] = "application/json";
            config.body = JSON.stringify(options.body);
        }

        let response;
        try {
            response = await fetch(`/api${path}`, config);
        } catch {
            const err = new Error("Unable to reach the server. Please verify the backend is running.");
            err.status = 0;
            err.code = "NETWORK_ERROR";
            throw err;
        }

        let payload = null;
        try {
            payload = await response.json();
        } catch {
            payload = null;
        }

        if (!response.ok || (payload && payload.success === false)) {
            const message =
                payload?.error?.message ||
                payload?.message ||
                `Request failed (${response.status})`;
            const err = new Error(message);
            err.status = response.status;
            err.code = payload?.error?.code || "REQUEST_FAILED";
            err.details = payload?.error?.details || null;
            throw err;
        }

        return payload;
    }

    return {
        // Products (public)
        listProducts({ category, q } = {}) {
            const params = new URLSearchParams();
            if (category && category !== "All") params.set("category", category);
            if (q && q.trim()) params.set("q", q.trim());
            const query = params.toString();
            return request(`/products${query ? `?${query}` : ""}`);
        },
        getProduct(id) {
            return request(`/products/${encodeURIComponent(id)}`);
        },

        // Auth (HttpOnly cookie session)
        register(body) {
            return request("/auth/register", { method: "POST", body });
        },
        login(body) {
            return request("/auth/login", { method: "POST", body });
        },
        logout() {
            return request("/auth/logout", { method: "POST" });
        },
        me() {
            return request("/auth/me");
        },

        // Consent
        getConsent() {
            return request("/consent");
        },
        updateConsent(consentType) {
            return request("/consent", {
                method: "PATCH",
                body: { consent_type: consentType }
            });
        },

        // Orders
        createOrder(body) {
            return request("/orders", { method: "POST", body });
        },
        listOrders() {
            return request("/orders");
        },
        getOrder(orderUid) {
            return request(`/orders/${encodeURIComponent(orderUid)}`);
        },
        updateOrderStatus(orderUid, status) {
            return request(`/orders/${encodeURIComponent(orderUid)}/status`, {
                method: "PATCH",
                body: { status }
            });
        },

        // Privacy / User-requested Deletion
        deleteMyData(confirmationText) {
            return request("/privacy/delete-my-data", {
                method: "POST",
                body: {
                    confirm: true,
                    confirmation_text: confirmationText
                }
            });
        },

        // Admin Deletion Dashboard (non-PII, separate role cookie)
        adminLogin(accessKey) {
            return request("/admin/session", {
                method: "POST",
                body: { access_key: accessKey }
            });
        },
        adminLogout() {
            return request("/admin/logout", { method: "POST" });
        },
        adminGetDeletions() {
            return request("/admin/deletions");
        },
        adminRunOnceSweep() {
            return request("/admin/deletions/run-once-sweep", { method: "POST" });
        },
        adminVerifyDeletion(userUid) {
            return request(`/admin/deletions/${encodeURIComponent(userUid)}/verify`);
        },

        // Auditor Dashboard (non-PII, separate role cookie)
        auditorLogin(accessKey) {
            return request("/auditor/session", {
                method: "POST",
                body: { access_key: accessKey }
            });
        },
        auditorLogout() {
            return request("/auditor/logout", { method: "POST" });
        },
        auditorGetLogs({ action, result, user_uid, limit = 100 } = {}) {
            const params = new URLSearchParams();
            if (action && action !== "ALL") params.set("action", action);
            if (result && result !== "ALL") params.set("result", result);
            if (user_uid && user_uid.trim()) params.set("user_uid", user_uid.trim());
            if (limit) params.set("limit", String(limit));
            const qs = params.toString();
            return request(`/auditor/logs${qs ? `?${qs}` : ""}`);
        },
        auditorVerifyDeletion(userUid) {
            return request(`/auditor/deletions/${encodeURIComponent(userUid)}/verify`);
        }
    };
})();
