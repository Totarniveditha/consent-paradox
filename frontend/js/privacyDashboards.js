// Consent Paradox — Deletion Engine UI, Verification Report, Admin & Auditor Views
// Zero PII is ever displayed in the Admin or Auditor dashboards.

window.CPPrivacyUI = (function () {
    const { escapeHtml, formatCurrency, formatDateTime, showToast } = window.CPUtils;
    const api = window.CPApi;

    function getModalRoot() {
        return document.getElementById("modal-root");
    }

    function closeModal() {
        const root = getModalRoot();
        if (root) root.innerHTML = "";
    }

    function renderVerificationChecksHtml(report) {
        if (!report || !report.checks) {
            return `<div class="banner banner-danger">Verification report unavailable.</div>`;
        }

        const c = report.checks;
        const rows = [
            {
                title: "Personal Information Deleted",
                passed: c.personal_information_deleted?.passed,
                detail: c.personal_information_deleted?.passed
                    ? "0 rows remaining in personal_information."
                    : `${c.personal_information_deleted?.remaining_rows} row(s) still present in personal_information.`
            },
            {
                title: "Delivery Information Deleted",
                passed: c.delivery_info_deleted?.passed,
                detail: c.delivery_info_deleted?.passed
                    ? "0 rows remaining in order_delivery_info."
                    : `${c.delivery_info_deleted?.remaining_rows} row(s) still present in order_delivery_info.`
            },
            {
                title: "Active Sessions Revoked",
                passed: c.sessions_revoked?.passed,
                detail: c.sessions_revoked?.passed
                    ? `All ${c.sessions_revoked?.total_sessions || 0} session(s) revoked (0 active).`
                    : `${c.sessions_revoked?.active_sessions} session(s) remain active.`
            },
            {
                title: "Pseudonymous Identity Preserved",
                passed: c.pseudonymous_identity_preserved?.passed,
                detail: `users row preserved with account_status = ${c.pseudonymous_identity_preserved?.account_status || "UNKNOWN"}.`
            },
            {
                title: "Order History Preserved (Non-PII)",
                passed: c.orders_preserved?.passed,
                detail: `${c.orders_preserved?.order_count || 0} pseudonymous order record(s) retained.`
            },
            {
                title: "Order Line Items Preserved",
                passed: c.order_items_preserved?.passed,
                detail: `${c.order_items_preserved?.item_count || 0} order item row(s) retained.`
            },
            {
                title: "Privacy-Safe Audit Record Exists",
                passed: c.audit_record_exists?.passed,
                detail: c.audit_record_exists?.passed
                    ? `Action ${c.audit_record_exists.latest_event.action} (${c.audit_record_exists.latest_event.result}) recorded ${formatDateTime(c.audit_record_exists.latest_event.created_at)}.`
                    : "No completed PERSONAL_DATA_DELETED audit record found."
            }
        ];

        const ordersListHtml =
            c.orders_preserved?.orders && c.orders_preserved.orders.length > 0
                ? `
                    <div class="card" style="padding:16px;margin-top:14px;">
                        <div class="delivery-box-title" style="margin-bottom:8px;">Preserved Pseudonymous Orders (No PII)</div>
                        ${c.orders_preserved.orders
                            .map(
                                (o) => `
                                    <div class="order-item-row">
                                        <div>
                                            <span class="mono" style="font-weight:700;">${escapeHtml(o.order_uid)}</span>
                                            <div class="audit-meta">${escapeHtml(formatDateTime(o.created_at))}</div>
                                        </div>
                                        <div style="display:flex;align-items:center;gap:10px;">
                                            <span class="badge badge-${escapeHtml(String(o.status).toLowerCase())}">${escapeHtml(o.status)}</span>
                                            <span class="mono" style="font-weight:600;">${formatCurrency(o.total_amount)}</span>
                                        </div>
                                    </div>
                                `
                            )
                            .join("")}
                    </div>
                `
                : "";

        return `
            <div class="verify-hero ${report.all_checks_passed ? "" : "failed"}">
                <div class="verify-icon">${report.all_checks_passed ? "&#10003;" : "!"}</div>
                <div>
                    <strong style="font-size:1.05rem;display:block;">
                        ${report.all_checks_passed ? "All Deletion Verification Checks Passed" : "Deletion Verification Incomplete"}
                    </strong>
                    <span style="font-size:0.84rem;">
                        Pseudonymous UID: <span class="mono">${escapeHtml(report.user_uid)}</span> · Verified ${escapeHtml(formatDateTime(report.verified_at))}
                    </span>
                </div>
            </div>

            <div class="verify-list">
                ${rows
                    .map(
                        (r) => `
                            <div class="verify-row ${r.passed ? "pass" : "fail"}">
                                <div>
                                    <div class="verify-title">${escapeHtml(r.title)}</div>
                                    <div class="verify-detail">${escapeHtml(r.detail)}</div>
                                </div>
                                <span class="badge ${r.passed ? "badge-completed" : "badge-failed"}">${r.passed ? "PASS" : "FAIL"}</span>
                            </div>
                        `
                    )
                    .join("")}
            </div>

            ${ordersListHtml}

            <div class="banner banner-slate" style="margin-top:16px;margin-bottom:0;">
                <div>
                    <strong>Scope &amp; Honesty Notice</strong>
                    ${escapeHtml(report.scope_note || "Verification covers active application database tables only and does not claim erasure of external copies, screenshots, or backups.")}
                </div>
            </div>
        `;
    }

    function openVerificationModal(report) {
        const root = getModalRoot();
        if (!root) return;

        root.innerHTML = `
            <div class="modal-backdrop" id="verify-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="verify-modal-title">
                <div class="modal-dialog modal-wide">
                    <div class="modal-header">
                        <div>
                            <h2 id="verify-modal-title">Deletion Verification Report</h2>
                            <p class="card-subtitle">Live verification against active SQLite tables (zero PII displayed).</p>
                        </div>
                        <button type="button" class="modal-close" id="btn-close-verify" aria-label="Close modal">&times;</button>
                    </div>
                    ${renderVerificationChecksHtml(report)}
                    <div class="modal-footer">
                        <button type="button" class="btn btn-dark" id="btn-close-verify-footer">Close Report</button>
                    </div>
                </div>
            </div>
        `;

        document.getElementById("btn-close-verify")?.addEventListener("click", closeModal);
        document.getElementById("btn-close-verify-footer")?.addEventListener("click", closeModal);
        document.getElementById("verify-modal-backdrop")?.addEventListener("click", (e) => {
            if (e.target.id === "verify-modal-backdrop") closeModal();
        });
    }

    function openDeleteConfirmModal(consentData, onCompleted) {
        const root = getModalRoot();
        if (!root) return;

        const activeWarning =
            consentData.active_order_count > 0
                ? `
                    <div class="banner banner-warn">
                        <div>
                            <strong>${consentData.active_order_count} active order(s) detected</strong>
                            Deleting your data now will also remove shipping details stored in <span class="mono">order_delivery_info</span>, which may interrupt active deliveries.
                        </div>
                    </div>
                `
                : "";

        root.innerHTML = `
            <div class="modal-backdrop" id="delete-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
                <div class="modal-dialog">
                    <div class="modal-header">
                        <div>
                            <h2 id="delete-modal-title" style="color:var(--danger);">Confirm Personal Data Deletion</h2>
                            <p class="card-subtitle">Account: <span class="mono">${escapeHtml(consentData.user_uid)}</span></p>
                        </div>
                        <button type="button" class="modal-close" id="btn-cancel-del-x" aria-label="Close modal">&times;</button>
                    </div>

                    ${activeWarning}

                    <div id="delete-modal-body">
                        <div class="erasure-grid">
                            <div class="erasure-box delete-box">
                                <strong>Will be deleted</strong>
                                <ul>
                                    <li><span class="mono">personal_information</span> (name, email, phone, address)</li>
                                    <li><span class="mono">order_delivery_info</span> snapshots</li>
                                    <li>All active login sessions (revoked)</li>
                                </ul>
                            </div>
                            <div class="erasure-box keep-box">
                                <strong>Will be preserved (non-PII)</strong>
                                <ul>
                                    <li>Pseudonymous <span class="mono">user_uid</span></li>
                                    <li><span class="mono">orders</span> &amp; <span class="mono">order_items</span></li>
                                    <li>Privacy-safe <span class="mono">audit_logs</span></li>
                                </ul>
                            </div>
                        </div>

                        <div class="banner banner-slate" style="margin-bottom:12px;">
                            <div>
                                <strong>Scope disclosure</strong>
                                Erasure applies to active application database records and sessions. It does not claim erasure of external copies, screenshots, or pre-existing backups.
                            </div>
                        </div>

                        <div id="delete-modal-error" class="banner banner-danger hidden"></div>

                        <label class="checkbox-row">
                            <input type="checkbox" id="del-ack-check" />
                            <span>I understand that my personal and delivery information will be permanently removed from the active database and all my sessions will be revoked.</span>
                        </label>

                        <div class="form-group">
                            <label class="form-label" for="del-confirm-input">
                                Type <span class="mono">DELETE MY DATA</span> to confirm
                            </label>
                            <input
                                class="form-control mono"
                                id="del-confirm-input"
                                type="text"
                                autocomplete="off"
                                placeholder="DELETE MY DATA"
                            />
                        </div>

                        <div class="modal-footer">
                            <button type="button" class="btn btn-outline" id="btn-cancel-del">Cancel</button>
                            <button type="button" class="btn btn-danger-solid" id="btn-confirm-del" disabled>
                                Permanently Delete My Data
                            </button>
                        </div>
                    </div>

                    <div id="delete-progress-body" class="hidden">
                        <p style="color:var(--ink-secondary);margin-top:0;">Executing atomic deletion transaction and running verification checks...</p>
                        <div class="deletion-steps">
                            <div class="deletion-step active" id="del-step-1"><span>1. Removing personal_information &amp; order_delivery_info</span><span>Running...</span></div>
                            <div class="deletion-step" id="del-step-2"><span>2. Revoking all active login sessions</span><span>Waiting</span></div>
                            <div class="deletion-step" id="del-step-3"><span>3. Preserving pseudonymous orders &amp; writing audit log</span><span>Waiting</span></div>
                            <div class="deletion-step" id="del-step-4"><span>4. Running post-deletion verification report</span><span>Waiting</span></div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const ackCheck = document.getElementById("del-ack-check");
        const confirmInput = document.getElementById("del-confirm-input");
        const confirmBtn = document.getElementById("btn-confirm-del");
        const errorBox = document.getElementById("delete-modal-error");
        const modalBody = document.getElementById("delete-modal-body");
        const progressBody = document.getElementById("delete-progress-body");

        function updateConfirmState() {
            const ok =
                ackCheck.checked &&
                confirmInput.value.trim().toUpperCase() === "DELETE MY DATA";
            confirmBtn.disabled = !ok;
        }

        ackCheck.addEventListener("change", updateConfirmState);
        confirmInput.addEventListener("input", updateConfirmState);

        document.getElementById("btn-cancel-del")?.addEventListener("click", closeModal);
        document.getElementById("btn-cancel-del-x")?.addEventListener("click", closeModal);

        confirmBtn.addEventListener("click", async () => {
            errorBox.classList.add("hidden");
            modalBody.classList.add("hidden");
            progressBody.classList.remove("hidden");

            const stepEls = [
                document.getElementById("del-step-1"),
                document.getElementById("del-step-2"),
                document.getElementById("del-step-3"),
                document.getElementById("del-step-4")
            ];

            function markStep(index) {
                stepEls.forEach((el, i) => {
                    if (!el) return;
                    const statusSpan = el.querySelectorAll("span")[1];
                    if (i < index) {
                        el.className = "deletion-step done";
                        statusSpan.textContent = "Done";
                    } else if (i === index) {
                        el.className = "deletion-step active";
                        statusSpan.textContent = "Running...";
                    } else {
                        el.className = "deletion-step";
                        statusSpan.textContent = "Waiting";
                    }
                });
            }

            try {
                markStep(0);
                const res = await api.deleteMyData(confirmInput.value.trim());
                markStep(2);
                await new Promise((r) => setTimeout(r, 180));
                markStep(4);
                await new Promise((r) => setTimeout(r, 180));
                closeModal();
                onCompleted(res.data);
            } catch (err) {
                progressBody.classList.add("hidden");
                modalBody.classList.remove("hidden");
                errorBox.innerHTML = `<div><strong>Deletion failed</strong>${escapeHtml(err.message)}</div>`;
                errorBox.classList.remove("hidden");
            }
        });
    }

    function renderDeletedSuccessView(container, result) {
        if (!result || !result.verification_report) {
            container.innerHTML = `
                <div class="container">
                    <div class="empty-state">
                        <h2>No recent deletion report in view</h2>
                        <p>Administrators and auditors can verify any pseudonymous account deletion from their respective dashboards.</p>
                        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                            <a href="#/" class="btn btn-dark">Return to Catalog</a>
                            <a href="#/admin" class="btn btn-outline">Admin Dashboard</a>
                            <a href="#/auditor" class="btn btn-outline">Auditor View</a>
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        const req = result.deletion_request;
        const report = result.verification_report;
        const triggerLabel =
            req?.trigger_type === "AUTOMATIC_ONCE"
                ? "Automatic (ONCE consent — all active orders completed)"
                : "User-Requested (explicit confirmation)";

        container.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Personal Data Deleted &amp; Verified</h1>
                        <p>Trigger: <strong>${escapeHtml(triggerLabel)}</strong></p>
                    </div>
                    ${req ? `<span class="badge badge-completed">${escapeHtml(req.request_uid)}</span>` : ""}
                </div>

                ${
                    req
                        ? `
                            <div class="stats-grid">
                                <div class="stat-card">
                                    <div class="stat-label">PII Rows Deleted</div>
                                    <div class="stat-value">${req.personal_info_deleted}</div>
                                </div>
                                <div class="stat-card">
                                    <div class="stat-label">Delivery Rows Deleted</div>
                                    <div class="stat-value">${req.delivery_info_deleted}</div>
                                </div>
                                <div class="stat-card">
                                    <div class="stat-label">Sessions Revoked</div>
                                    <div class="stat-value">${req.sessions_revoked}</div>
                                </div>
                                <div class="stat-card">
                                    <div class="stat-label">Orders Preserved</div>
                                    <div class="stat-value">${req.orders_preserved}</div>
                                </div>
                            </div>
                        `
                        : ""
                }

                <div class="card">
                    ${renderVerificationChecksHtml(report)}
                </div>

                <div style="margin-top:20px;display:flex;gap:10px;flex-wrap:wrap;">
                    <a href="#/" class="btn btn-dark">Return to Catalog</a>
                    <a href="#/register" class="btn btn-outline">Create New Account</a>
                    <a href="#/auditor" class="btn btn-outline">View in Auditor Dashboard</a>
                </div>
            </div>
        `;
    }

    // ─── Admin Deletion Dashboard ──────────────────────────────────────────────
    async function renderAdminView(container) {
        container.innerHTML = `<div class="container"><div class="loading-panel"><div class="spinner"></div><p>Checking admin authorization...</p></div></div>`;

        let overview;
        try {
            const res = await api.adminGetDeletions();
            overview = res.data;
        } catch (err) {
            if (err.status === 401 || err.status === 403) {
                renderRoleLoginGate(container, {
                    roleLabel: "Admin Deletion Dashboard",
                    description:
                        "Enter the ADMIN_ACCESS_KEY to inspect deletion metrics and verify erasures. Personal information is never shown here.",
                    placeholder: "Enter admin access key",
                    onSubmit: async (key) => {
                        await api.adminLogin(key);
                        await renderAdminView(container);
                    }
                });
                return;
            }
            container.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        const { summary, requests, privacy_note } = overview;

        const rowsHtml =
            requests.length > 0
                ? requests
                      .map(
                          (r) => `
                            <tr>
                                <td class="mono">${escapeHtml(r.request_uid)}</td>
                                <td class="mono">${escapeHtml(r.user_uid)}</td>
                                <td><span class="badge badge-${escapeHtml(r.trigger_type.toLowerCase())}">${escapeHtml(r.trigger_type)}</span></td>
                                <td><span class="badge badge-${escapeHtml(r.status.toLowerCase())}">${escapeHtml(r.status)}</span></td>
                                <td class="mono">${r.personal_info_deleted} / ${r.delivery_info_deleted} / ${r.sessions_revoked}</td>
                                <td class="mono">${r.orders_preserved} / ${r.order_items_preserved}</td>
                                <td>
                                    <div>${escapeHtml(formatDateTime(r.requested_at))}</div>
                                    ${r.completed_at ? `<div class="audit-meta">Done: ${escapeHtml(formatDateTime(r.completed_at))}</div>` : ""}
                                    ${r.failure_reason ? `<div class="field-error">${escapeHtml(r.failure_reason)}</div>` : ""}
                                </td>
                                <td>
                                    <button type="button" class="btn btn-outline btn-sm" data-admin-verify="${escapeHtml(r.user_uid)}">
                                        Verify
                                    </button>
                                </td>
                            </tr>
                        `
                      )
                      .join("")
                : `<tr><td colspan="8" style="text-align:center;color:var(--ink-muted);padding:26px;">No deletion requests recorded yet.</td></tr>`;

        container.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Admin Deletion Dashboard</h1>
                        <p>Non-PII operational overview of automatic ONCE and user-requested erasures.</p>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" id="btn-run-sweep">Run ONCE Sweep</button>
                        <button type="button" class="btn btn-outline btn-sm" id="btn-admin-refresh">Refresh</button>
                        <button type="button" class="btn btn-ghost btn-sm" id="btn-admin-logout">Lock Dashboard</button>
                    </div>
                </div>

                <div class="banner banner-info">
                    <div><strong>Zero-PII Admin View</strong>${escapeHtml(privacy_note)}</div>
                </div>

                <div class="stats-grid">
                    <div class="stat-card">
                        <div class="stat-label">Total Deletion Requests</div>
                        <div class="stat-value">${summary.total_requests}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Completed Deletions</div>
                        <div class="stat-value" style="color:var(--success);">${summary.completed_deletions}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Pending Deletions</div>
                        <div class="stat-value" style="color:var(--once);">${summary.pending_deletions}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Failed Deletions</div>
                        <div class="stat-value" style="color:var(--danger);">${summary.failed_deletions}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Eligible ONCE Queue</div>
                        <div class="stat-value">${summary.eligible_once_users}</div>
                    </div>
                </div>

                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Request UID</th>
                                <th>Pseudonymous User UID</th>
                                <th>Trigger</th>
                                <th>Result</th>
                                <th>Deleted (PII / Deliv / Sess)</th>
                                <th>Preserved (Ord / Items)</th>
                                <th>Timestamps</th>
                                <th>Proof</th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>
            </div>
        `;

        document.getElementById("btn-admin-refresh")?.addEventListener("click", () => renderAdminView(container));
        document.getElementById("btn-admin-logout")?.addEventListener("click", async () => {
            await api.adminLogout();
            showToast("Admin session closed.", "success");
            renderAdminView(container);
        });
        document.getElementById("btn-run-sweep")?.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
                const res = await api.adminRunOnceSweep();
                showToast(res.message, "success");
                renderAdminView(container);
            } catch (err) {
                showToast(err.message, "error");
                btn.disabled = false;
            }
        });
        container.querySelectorAll("[data-admin-verify]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const uid = btn.getAttribute("data-admin-verify");
                btn.disabled = true;
                try {
                    const res = await api.adminVerifyDeletion(uid);
                    openVerificationModal(res.data.verification_report);
                } catch (err) {
                    showToast(err.message, "error");
                } finally {
                    btn.disabled = false;
                }
            });
        });
    }

    // ─── Auditor Audit Log Dashboard ───────────────────────────────────────────
    const auditorFilters = { action: "ALL", result: "ALL", user_uid: "" };

    async function renderAuditorView(container) {
        container.innerHTML = `<div class="container"><div class="loading-panel"><div class="spinner"></div><p>Checking auditor authorization...</p></div></div>`;

        let data;
        try {
            const res = await api.auditorGetLogs(auditorFilters);
            data = res.data;
        } catch (err) {
            if (err.status === 401 || err.status === 403) {
                renderRoleLoginGate(container, {
                    roleLabel: "Auditor Audit Log View",
                    description:
                        "Enter the AUDITOR_ACCESS_KEY to inspect the immutable non-PII audit trail and verify deletions independently.",
                    placeholder: "Enter auditor access key",
                    onSubmit: async (key) => {
                        await api.auditorLogin(key);
                        await renderAuditorView(container);
                    }
                });
                return;
            }
            container.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        const actionOptions = ["ALL", ...(data.filters?.actions || [])]
            .map(
                (a) =>
                    `<option value="${escapeHtml(a)}" ${auditorFilters.action === a ? "selected" : ""}>${escapeHtml(a)}</option>`
            )
            .join("");

        const resultOptions = ["ALL", ...(data.filters?.results || [])]
            .map(
                (r) =>
                    `<option value="${escapeHtml(r)}" ${auditorFilters.result === r ? "selected" : ""}>${escapeHtml(r)}</option>`
            )
            .join("");

        const rowsHtml =
            data.logs.length > 0
                ? data.logs
                      .map((log) => {
                          const canVerify =
                              log.user_uid &&
                              (log.action === "PERSONAL_DATA_DELETED" ||
                                  log.action === "DELETION_ELIGIBILITY_MARKED");
                          const resCls = String(log.result || "").toLowerCase();
                          return `
                              <tr>
                                  <td class="mono">${escapeHtml(log.user_uid || "—")}</td>
                                  <td class="mono" style="font-weight:600;">${escapeHtml(log.action)}</td>
                                  <td>${escapeHtml(log.trigger_reason || "—")}</td>
                                  <td>${escapeHtml(log.actor)}</td>
                                  <td><span class="badge badge-${escapeHtml(resCls)}">${escapeHtml(log.result)}</span></td>
                                  <td>${escapeHtml(formatDateTime(log.created_at))}</td>
                                  <td>
                                      ${
                                          canVerify
                                              ? `<button type="button" class="btn btn-outline btn-sm" data-auditor-verify="${escapeHtml(log.user_uid)}">Verify</button>`
                                              : `<span class="audit-meta">—</span>`
                                      }
                                  </td>
                              </tr>
                          `;
                      })
                      .join("")
                : `<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);padding:26px;">No audit records match these filters.</td></tr>`;

        container.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Auditor Compliance View</h1>
                        <p>Read-only, non-PII event ledger for independent privacy verification.</p>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-outline btn-sm" id="btn-auditor-refresh">Refresh</button>
                        <button type="button" class="btn btn-ghost btn-sm" id="btn-auditor-logout">Lock View</button>
                    </div>
                </div>

                <div class="banner banner-slate">
                    <div><strong>No Personal Information Exposed</strong>${escapeHtml(data.privacy_note)}</div>
                </div>

                <form class="card filter-bar" id="auditor-filter-form">
                    <div class="form-group">
                        <label class="form-label" for="aud-action">Action</label>
                        <select class="form-control" id="aud-action">${actionOptions}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label" for="aud-result">Result</label>
                        <select class="form-control" id="aud-result">${resultOptions}</select>
                    </div>
                    <div class="form-group" style="flex:1;min-width:210px;">
                        <label class="form-label" for="aud-uid">Pseudonymous User UID</label>
                        <input class="form-control mono" id="aud-uid" type="text" placeholder="USR-..." value="${escapeHtml(auditorFilters.user_uid)}" />
                    </div>
                    <button type="submit" class="btn btn-dark">Apply Filters</button>
                    <button type="button" class="btn btn-outline" id="btn-aud-reset">Reset</button>
                </form>

                <div class="table-wrap" style="margin-top:16px;">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Pseudonymous User UID</th>
                                <th>Action</th>
                                <th>Trigger</th>
                                <th>Actor</th>
                                <th>Result</th>
                                <th>Timestamp</th>
                                <th>Proof</th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>
            </div>
        `;

        document.getElementById("btn-auditor-refresh")?.addEventListener("click", () => renderAuditorView(container));
        document.getElementById("btn-auditor-logout")?.addEventListener("click", async () => {
            await api.auditorLogout();
            showToast("Auditor session closed.", "success");
            renderAuditorView(container);
        });
        document.getElementById("btn-aud-reset")?.addEventListener("click", () => {
            auditorFilters.action = "ALL";
            auditorFilters.result = "ALL";
            auditorFilters.user_uid = "";
            renderAuditorView(container);
        });
        document.getElementById("auditor-filter-form")?.addEventListener("submit", (e) => {
            e.preventDefault();
            auditorFilters.action = document.getElementById("aud-action").value;
            auditorFilters.result = document.getElementById("aud-result").value;
            auditorFilters.user_uid = document.getElementById("aud-uid").value.trim();
            renderAuditorView(container);
        });
        container.querySelectorAll("[data-auditor-verify]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const uid = btn.getAttribute("data-auditor-verify");
                btn.disabled = true;
                try {
                    const res = await api.auditorVerifyDeletion(uid);
                    openVerificationModal(res.data.verification_report);
                } catch (err) {
                    showToast(err.message, "error");
                } finally {
                    btn.disabled = false;
                }
            });
        });
    }

    function renderRoleLoginGate(container, { roleLabel, description, placeholder, onSubmit }) {
        container.innerHTML = `
            <div class="container">
                <div class="auth-shell">
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <span class="badge badge-restricted" style="margin-bottom:8px;">Restricted Access</span>
                                <h1 class="card-title" style="font-size:1.4rem;">${escapeHtml(roleLabel)}</h1>
                                <p class="card-subtitle">${escapeHtml(description)}</p>
                            </div>
                        </div>

                        <div id="role-gate-error" class="banner banner-danger hidden"></div>

                        <form id="role-gate-form" novalidate>
                            <div class="form-group">
                                <label class="form-label" for="role-access-key">Access Key</label>
                                <input class="form-control mono" id="role-access-key" type="password" required placeholder="${escapeHtml(placeholder)}" autocomplete="off" />
                            </div>
                            <button type="submit" class="btn btn-dark btn-lg btn-block" id="btn-role-submit">
                                Unlock Dashboard
                            </button>
                        </form>
                        <p class="form-hint" style="margin-top:12px;">
                            In development, keys are loaded from <span class="mono">backend/.env</span> or printed once to the server console at startup.
                        </p>
                    </div>
                </div>
            </div>
        `;

        const form = document.getElementById("role-gate-form");
        const errorBox = document.getElementById("role-gate-error");
        const submitBtn = document.getElementById("btn-role-submit");

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            errorBox.classList.add("hidden");
            const key = document.getElementById("role-access-key").value.trim();
            if (!key) {
                errorBox.textContent = "Please enter an access key.";
                errorBox.classList.remove("hidden");
                return;
            }
            submitBtn.disabled = true;
            submitBtn.textContent = "Verifying...";
            try {
                await onSubmit(key);
            } catch (err) {
                errorBox.textContent = err.message;
                errorBox.classList.remove("hidden");
                submitBtn.disabled = false;
                submitBtn.textContent = "Unlock Dashboard";
            }
        });
    }

    return {
        openDeleteConfirmModal,
        openVerificationModal,
        renderDeletedSuccessView,
        renderAdminView,
        renderAuditorView
    };
})();
