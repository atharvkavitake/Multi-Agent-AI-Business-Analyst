/**
 * Multi-Agent BI Platform - Global Application State & Utilities
 */

const AppState = {
    currentDatasetId: localStorage.getItem("bi_active_dataset_id") || null,
    currentDatasetName: localStorage.getItem("bi_active_dataset_name") || null,
    currentAnalysisId: localStorage.getItem("bi_active_analysis_id") || null,

    setActiveDataset(id, name) {
        this.currentDatasetId = id;
        this.currentDatasetName = name;
        if (id) {
            localStorage.setItem("bi_active_dataset_id", id);
            localStorage.setItem("bi_active_dataset_name", name || "Dataset");
        } else {
            localStorage.removeItem("bi_active_dataset_id");
            localStorage.removeItem("bi_active_dataset_name");
        }
        this.updateSidebarActiveDataset();
    },

    setActiveAnalysis(analysisId) {
        this.currentAnalysisId = analysisId;
        if (analysisId) {
            localStorage.setItem("bi_active_analysis_id", analysisId);
        } else {
            localStorage.removeItem("bi_active_analysis_id");
        }
    },

    updateSidebarActiveDataset() {
        const pill = document.getElementById("activeDatasetIndicator");
        if (pill) {
            if (this.currentDatasetId && this.currentDatasetName) {
                pill.innerHTML = `<i class="bi bi-file-earmark-check-fill text-success"></i> <span>${this.currentDatasetName}</span>`;
                pill.title = `Active: ${this.currentDatasetName} (${this.currentDatasetId})`;
            } else {
                pill.innerHTML = `<i class="bi bi-circle text-muted"></i> <span>No dataset loaded</span>`;
                pill.title = "No active dataset loaded";
            }
        }
    },
};

// Theme Management (Light / Dark)
const ThemeManager = {
    STORAGE_KEY: "bi_theme",

    getTheme() {
        return localStorage.getItem(this.STORAGE_KEY) || "light";
    },

    applyTheme(theme, dispatch = false) {
        const normalized = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", normalized);
        document.documentElement.setAttribute("data-bs-theme", normalized);
        localStorage.setItem(this.STORAGE_KEY, normalized);
        updateThemeIcon(normalized);
        if (dispatch) {
            window.dispatchEvent(new CustomEvent("themeChanged", { detail: { theme: normalized } }));
        }
        return normalized;
    },

    toggleTheme() {
        const current = document.documentElement.getAttribute("data-theme") || this.getTheme();
        const next = current === "light" ? "dark" : "light";
        return this.applyTheme(next, true);
    },

    getChartTokens() {
        const styles = getComputedStyle(document.documentElement);
        const isDark = (document.documentElement.getAttribute("data-theme") || "light") === "dark";
        return {
            isDark,
            textPrimary: styles.getPropertyValue("--text-primary").trim() || (isDark ? "#f8fafc" : "#0f172a"),
            textSecondary: styles.getPropertyValue("--text-secondary").trim() || (isDark ? "#cbd5e1" : "#475569"),
            textMuted: styles.getPropertyValue("--text-muted").trim() || (isDark ? "#94a3b8" : "#64748b"),
            bgCard: styles.getPropertyValue("--bg-card").trim() || (isDark ? "#172033" : "#ffffff"),
            borderColor: styles.getPropertyValue("--border-color").trim() || (isDark ? "#263248" : "#e2e8f0"),
            gridColor: isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(148, 163, 184, 0.18)",
        };
    },
};

window.ThemeManager = ThemeManager;

function initTheme() {
    ThemeManager.applyTheme(ThemeManager.getTheme(), false);

    const toggleBtn = document.getElementById("themeToggleBtn");
    if (toggleBtn && !toggleBtn.dataset.themeBound) {
        toggleBtn.dataset.themeBound = "true";
        toggleBtn.addEventListener("click", () => {
            ThemeManager.toggleTheme();
        });
    }
}

function updateThemeIcon(theme) {
    const toggleBtn = document.getElementById("themeToggleBtn");
    if (toggleBtn) {
        toggleBtn.innerHTML = theme === "dark"
            ? '<i class="bi bi-sun-fill text-warning"></i>'
            : '<i class="bi bi-moon-stars-fill"></i>';
        toggleBtn.title = theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
        toggleBtn.setAttribute("aria-label", toggleBtn.title);
    }
}

// Toast Notifications
function showToast(message, type = "info") {
    let container = document.getElementById("toastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        container.className = "toast-container-custom";
        document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `toast-custom border-${type}`;

    let icon = "bi-info-circle-fill text-info";
    if (type === "success") icon = "bi-check-circle-fill text-success";
    if (type === "warning") icon = "bi-exclamation-triangle-fill text-warning";
    if (type === "danger") icon = "bi-x-circle-fill text-danger";

    toast.innerHTML = `
        <i class="bi ${icon} fs-5 flex-shrink-0"></i>
        <div class="flex-grow-1 small">${message}</div>
        <button type="button" class="btn-close btn-close-sm flex-shrink-0" style="font-size: 0.7rem;" aria-label="Close"></button>
    `;

    toast.querySelector(".btn-close").addEventListener("click", () => toast.remove());
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}

// Formatting Helpers
function formatCurrency(val) {
    if (val === null || val === undefined) return "N/A";
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(val);
}

function formatNumber(val) {
    if (val === null || val === undefined) return "N/A";
    return new Intl.NumberFormat("en-US").format(val);
}

function formatPct(val) {
    if (val === null || val === undefined) return "N/A";
    return `${Number(val).toFixed(2)}%`;
}

// Mobile sidebar toggle with backdrop overlay
function initMobileSidebar() {
    const toggle = document.querySelector(".mobile-menu-toggle");
    const sidebar = document.querySelector(".app-sidebar");
    let backdrop = document.getElementById("sidebarBackdrop");
    
    if (!backdrop) {
        backdrop = document.createElement("div");
        backdrop.id = "sidebarBackdrop";
        backdrop.className = "sidebar-backdrop";
        document.body.appendChild(backdrop);
    }

    if (toggle && sidebar) {
        toggle.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = sidebar.classList.toggle("show");
            backdrop.classList.toggle("show", isOpen);
        });

        backdrop.addEventListener("click", () => {
            sidebar.classList.remove("show");
            backdrop.classList.remove("show");
        });

        // Close on ESC key
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && sidebar.classList.contains("show")) {
                sidebar.classList.remove("show");
                backdrop.classList.remove("show");
            }
        });
    }
}

// On DOM Loaded
document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    AppState.updateSidebarActiveDataset();
    initMobileSidebar();
    if (window.Auth) {
        Auth.renderSidebarUserProfile();
    }
});
