/**
 * Multi-Agent BI Platform - Authentication Manager & Navigation Guards
 */

const Auth = {
    TOKEN_KEY: "bi_access_token",
    USER_KEY: "bi_user_data",
    PROTECTED_PAGES: [
        "dashboard.html",
        "upload.html",
        "insights.html",
        "chat.html",
        "reports.html",
        "history.html",
        "profile.html",
    ],

    getCurrentPageName() {
        const path = (window.location.pathname || "").split("/").pop();
        return path ? path.toLowerCase() : "";
    },

    isProtectedPage() {
        return this.PROTECTED_PAGES.includes(this.getCurrentPageName());
    },

    getToken() {
        return localStorage.getItem(this.TOKEN_KEY) || "";
    },

    getUser() {
        try {
            const raw = localStorage.getItem(this.USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    },

    isAuthenticated() {
        return !!this.getToken();
    },

    setSession(token, user) {
        if (token) localStorage.setItem(this.TOKEN_KEY, token);
        if (user) localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        this.renderSidebarUserProfile();
    },

    clearClientSession() {
        localStorage.removeItem(this.TOKEN_KEY);
        localStorage.removeItem(this.USER_KEY);
        localStorage.removeItem("bi_active_dataset_id");
        localStorage.removeItem("bi_active_dataset_name");
        localStorage.removeItem("bi_active_analysis_id");
        sessionStorage.removeItem("redirect_after_login");
    },

    requestLogout() {
        const modalEl = this.ensureLogoutModal();
        if (modalEl && window.bootstrap && window.bootstrap.Modal) {
            const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
            modal.show();
            return;
        }

        // Fallback if Bootstrap JS is unavailable
        if (window.confirm("Are you sure you want to log out?")) {
            this.logout();
        }
    },

    ensureLogoutModal() {
        let modalEl = document.getElementById("logoutConfirmModal");
        if (modalEl) return modalEl;

        modalEl = document.createElement("div");
        modalEl.id = "logoutConfirmModal";
        modalEl.className = "modal fade";
        modalEl.tabIndex = -1;
        modalEl.setAttribute("aria-labelledby", "logoutConfirmModalLabel");
        modalEl.setAttribute("aria-hidden", "true");

        modalEl.innerHTML = `
            <div class="modal-dialog modal-dialog-centered modal-sm">
                <div class="modal-content card-custom">
                    <div class="modal-header">
                        <h5 class="modal-title fw-bold d-flex align-items-center gap-2" id="logoutConfirmModalLabel">
                            <i class="bi bi-box-arrow-right text-danger"></i> Confirm Logout
                        </h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                    </div>
                    <div class="modal-body">
                        <p class="mb-1 fw-medium">Are you sure you want to log out?</p>
                        <p class="small text-secondary mb-0">
                            You will need to sign in again to access your datasets, insights, and saved reports.
                        </p>
                    </div>
                    <div class="modal-footer">
                        <button type="button" id="cancelLogoutBtn" class="btn btn-outline-custom btn-sm" data-bs-dismiss="modal">
                            Cancel
                        </button>
                        <button type="button" id="confirmLogoutBtn" class="btn btn-danger btn-sm">
                            <i class="bi bi-box-arrow-right me-1"></i> Logout
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modalEl);

        const confirmBtn = document.getElementById("confirmLogoutBtn");
        if (confirmBtn) {
            confirmBtn.addEventListener("click", async () => {
                confirmBtn.disabled = true;
                confirmBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Logging out...`;
                await this.logout();
            });
        }

        return modalEl;
    },

    async logout() {
        try {
            if (typeof API !== "undefined" && typeof API.logout === "function") {
                await API.logout();
            } else {
                const endpoint = (typeof API !== "undefined" && API.getEndpoint)
                    ? API.getEndpoint("/api/auth/logout")
                    : "/api/auth/logout";
                await fetch(endpoint, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Authorization": `Bearer ${this.getToken()}`,
                    },
                });
            }
        } catch (e) {
            // Proceed with local session cleanup even if network call fails
        } finally {
            this.clearClientSession();
            window.location.replace("login.html?logged_out=1");
        }
    },

    requireAuth() {
        if (!this.isAuthenticated()) {
            const currentPath = this.getCurrentPageName();
            if (currentPath && this.isProtectedPage()) {
                sessionStorage.setItem("redirect_after_login", window.location.href);
            }
            window.location.replace("login.html");
            return false;
        }
        return true;
    },

    redirectIfAuthenticated() {
        if (this.isAuthenticated()) {
            const target = sessionStorage.getItem("redirect_after_login") || "dashboard.html";
            sessionStorage.removeItem("redirect_after_login");
            window.location.replace(target);
            return true;
        }
        return false;
    },

    renderSidebarUserProfile() {
        const user = this.getUser();
        const profileBox = document.getElementById("sidebarUserProfile");
        if (!profileBox) return;

        if (user && this.isAuthenticated()) {
            const name = user.full_name || user.username || "Analyst";
            const email = user.email || "user@enterprise.com";
            const initial = name.charAt(0).toUpperCase();

            profileBox.innerHTML = `
                <a href="profile.html" class="sidebar-user-avatar" title="View Profile">
                    ${initial}
                </a>
                <div class="sidebar-user-meta">
                    <div class="sidebar-user-name" title="${name}">${name}</div>
                    <div class="sidebar-user-email" title="${email}">${email}</div>
                </div>
                <button id="sidebarLogoutBtn" type="button" class="sidebar-logout-btn js-logout-trigger" title="Log Out" aria-label="Log Out">
                    <i class="bi bi-box-arrow-right"></i>
                </button>
            `;
        } else {
            profileBox.innerHTML = `
                <div class="d-flex align-items-center justify-content-between w-100">
                    <a href="login.html" class="btn btn-sm btn-outline-primary w-100">
                        <i class="bi bi-box-arrow-in-right"></i> Sign In
                    </a>
                </div>
            `;
        }
    },
};

// Immediate route protection on protected pages (before page scripts initialize)
if (Auth.isProtectedPage() && !Auth.isAuthenticated()) {
    Auth.requireAuth();
}

// Block Back-Forward Cache (bfcache) restoration after logout
window.addEventListener("pageshow", () => {
    if (Auth.isProtectedPage() && !Auth.isAuthenticated()) {
        if (document.body) {
            document.body.style.display = "none";
        }
        window.location.replace("login.html");
    }
});

// Sync logout across multiple open browser tabs
window.addEventListener("storage", (event) => {
    if (event.key === Auth.TOKEN_KEY && !event.newValue && Auth.isProtectedPage()) {
        window.location.replace("login.html?logged_out=1");
    }
});

// Shared click delegation for all sidebar Logout triggers
document.addEventListener("click", (event) => {
    const logoutTrigger = event.target.closest(".js-logout-trigger");
    if (logoutTrigger) {
        event.preventDefault();
        // Close mobile sidebar drawer if open before showing modal
        const sidebar = document.querySelector(".app-sidebar");
        const backdrop = document.getElementById("sidebarBackdrop");
        if (sidebar && sidebar.classList.contains("show")) {
            sidebar.classList.remove("show");
        }
        if (backdrop && backdrop.classList.contains("show")) {
            backdrop.classList.remove("show");
        }
        Auth.requestLogout();
    }
});

// Auto-run on DOM ready for authenticated & auth pages
document.addEventListener("DOMContentLoaded", () => {
    if (Auth.isProtectedPage() && !Auth.requireAuth()) {
        return;
    }

    Auth.renderSidebarUserProfile();

    // Ensure theme sync & toggle work even on auth pages without app.js
    if (!window.ThemeManager) {
        const savedTheme = localStorage.getItem("bi_theme") || "light";
        const applyAuthTheme = (t) => {
            const normalized = t === "dark" ? "dark" : "light";
            document.documentElement.setAttribute("data-theme", normalized);
            document.documentElement.setAttribute("data-bs-theme", normalized);
            localStorage.setItem("bi_theme", normalized);
            const btn = document.getElementById("themeToggleBtn");
            if (btn) {
                btn.innerHTML = normalized === "dark"
                    ? '<i class="bi bi-sun-fill text-warning"></i>'
                    : '<i class="bi bi-moon-stars-fill"></i>';
                btn.title = normalized === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
                btn.setAttribute("aria-label", btn.title);
            }
        };

        applyAuthTheme(savedTheme);
        const toggleBtn = document.getElementById("themeToggleBtn");
        if (toggleBtn && !toggleBtn.dataset.themeBound) {
            toggleBtn.dataset.themeBound = "true";
            toggleBtn.addEventListener("click", () => {
                const current = document.documentElement.getAttribute("data-theme") || "light";
                applyAuthTheme(current === "light" ? "dark" : "light");
            });
        }
    }
});
