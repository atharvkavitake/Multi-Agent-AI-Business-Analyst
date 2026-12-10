/**
 * Multi-Agent BI Platform - Dashboard Controller
 */

let trendChart = null;
let categoryChart = null;
let regionChart = null;
let dashboardContext = {
    isHistoricalMode: false,
    canRunNewAnalysis: false,
    datasetId: null,
    analysisId: null,
};

async function initDashboard() {
    const urlParams = new URLSearchParams(window.location.search);
    const paramAnalysisId = urlParams.get("analysis_id");
    const paramDatasetId = urlParams.get("dataset_id");

    // -----------------------------------------------------------------
    // WORKFLOW B: Historical Analysis Mode (?analysis_id=...)
    // Strictly loads saved results without triggering any AI execution
    // -----------------------------------------------------------------
    if (paramAnalysisId) {
        dashboardContext.isHistoricalMode = true;
        dashboardContext.analysisId = paramAnalysisId;

        let detail = null;
        try {
            detail = await API.getAnalysisHistoryDetail(paramAnalysisId);
        } catch (err) {
            console.warn("Unable to retrieve historical analysis detail:", err);
            AppState.setActiveAnalysis(null);
            AppState.setActiveDataset(null, null);
            updateRunButtonState(false, "Historical analysis could not be loaded.");
            showEmptyDashboard(
                "Historical Analysis Unavailable",
                "Historical analysis results or the associated dataset are no longer available."
            );
            return;
        }

        // Restore verified analysis & dataset context
        AppState.setActiveAnalysis(detail.analysis_id);
        if (detail.dataset_id) {
            AppState.setActiveDataset(detail.dataset_id, detail.dataset_name || "Dataset");
        } else {
            AppState.setActiveDataset(null, detail.dataset_name || null);
        }

        dashboardContext.datasetId = detail.dataset_id || null;
        dashboardContext.canRunNewAnalysis = Boolean(detail.dataset_available && detail.dataset_id);

        if (!detail.results_available) {
            updateRunButtonState(false, "No saved results or dataset file available.");
            showEmptyDashboard(
                "Historical Analysis Unavailable",
                "Historical analysis results or the associated dataset are no longer available."
            );
            return;
        }

        // Retrieve saved MultiAgentAnalysisState (server restores from DB snapshot or dataset)
        let savedState = null;
        try {
            savedState = await API.getAnalysisResults(detail.analysis_id);
        } catch (err) {
            console.warn("Saved results state retrieval failed:", err);
        }

        // Only fetch live dataset profile if needed AND available
        let liveProfile = null;
        const needsLiveProfile = (
            !savedState
            || !savedState.deterministic_payload
            || (savedState.deterministic_payload.category_breakdown?.length === 0
                && savedState.deterministic_payload.region_breakdown?.length === 0
                && savedState.deterministic_payload.outliers?.length === 0)
        );
        if (needsLiveProfile && detail.dataset_available && detail.dataset_id) {
            try {
                liveProfile = await API.getDatasetProfile(detail.dataset_id);
            } catch (err) {
                console.warn("Optional live dataset profile retrieval skipped:", err);
            }
        }

        const payloadToRender = liveProfile || (savedState ? savedState.deterministic_payload : null) || {
            kpis: {
                total_revenue: detail.total_revenue,
                total_profit: detail.total_profit,
                profit_margin_pct: detail.profit_margin_pct,
                total_transactions: detail.insights_json?.kpi_summary?.total_transactions ?? detail.row_count ?? 0,
                avg_transaction_value: detail.insights_json?.kpi_summary?.avg_transaction_value ?? null,
            },
            category_breakdown: [],
            region_breakdown: [],
            outliers: [],
        };

        hideEmptyDashboard();
        renderHistoricalBanner(detail);
        renderDashboardData(payloadToRender, savedState);

        const trajectory = savedState?.trend_result?.overall_trajectory || detail.insights_json?.trajectory;
        if (trajectory) {
            const badge = document.getElementById("trendBadge");
            if (badge) badge.innerText = trajectory;
        }

        updateRunButtonState(
            dashboardContext.canRunNewAnalysis,
            dashboardContext.canRunNewAnalysis
                ? "Run a fresh multi-agent analysis on this dataset"
                : "Original dataset file expired on server — upload a dataset to run a new analysis."
        );
        return;
    }

    // -----------------------------------------------------------------
    // WORKFLOW A: Active Dataset / New Analysis Mode
    // -----------------------------------------------------------------
    dashboardContext.isHistoricalMode = false;
    let analysisId = AppState.currentAnalysisId;
    let datasetId = paramDatasetId || AppState.currentDatasetId;

    if (!datasetId && !analysisId) {
        updateRunButtonState(false, "Upload or select a dataset first.");
        showEmptyDashboard();
        return;
    }

    let loadedProfile = null;
    let loadedAnalysisState = null;

    if (datasetId) {
        try {
            loadedProfile = await API.getDatasetProfile(datasetId);
            dashboardContext.datasetId = datasetId;
            dashboardContext.canRunNewAnalysis = true;
        } catch (err) {
            console.warn("Dataset profile load failed:", err);
            dashboardContext.canRunNewAnalysis = false;
        }
    }

    if (analysisId) {
        try {
            loadedAnalysisState = await API.getAnalysisResults(analysisId);
            dashboardContext.analysisId = loadedAnalysisState.analysis_id;
        } catch (err) {
            console.warn("Active analysis state load failed:", err);
        }
    }

    if (loadedProfile) {
        hideEmptyDashboard();
        hideHistoricalBanner();
        renderDashboardData(loadedProfile, loadedAnalysisState);

        if (loadedAnalysisState?.trend_result?.overall_trajectory) {
            const badge = document.getElementById("trendBadge");
            if (badge) badge.innerText = loadedAnalysisState.trend_result.overall_trajectory;
        }
        updateRunButtonState(true, "Execute 7 AI agents on the active dataset");
        return;
    }

    // Fallback: saved analysis state exists even though temporary dataset file is gone
    if (loadedAnalysisState && loadedAnalysisState.deterministic_payload) {
        hideEmptyDashboard();
        if (loadedAnalysisState.dataset_id) {
            AppState.setActiveDataset(loadedAnalysisState.dataset_id, loadedAnalysisState.dataset_name);
        }
        renderHistoricalBanner({
            analysis_id: loadedAnalysisState.analysis_id,
            analysis_title: loadedAnalysisState.report_result?.report_title || `${loadedAnalysisState.dataset_name} Analysis`,
            dataset_name: loadedAnalysisState.dataset_name,
            created_at: loadedAnalysisState.started_at,
            dataset_available: false,
        });
        renderDashboardData(loadedAnalysisState.deterministic_payload, loadedAnalysisState);

        if (loadedAnalysisState.trend_result?.overall_trajectory) {
            const badge = document.getElementById("trendBadge");
            if (badge) badge.innerText = loadedAnalysisState.trend_result.overall_trajectory;
        }
        updateRunButtonState(false, "Original dataset file expired — upload a new dataset to re-run analysis.");
        return;
    }

    // Neither live dataset nor persisted analysis is valid -> clear stale localStorage state cleanly
    AppState.setActiveDataset(null, null);
    AppState.setActiveAnalysis(null);
    updateRunButtonState(false, "Upload or select a dataset first.");
    showEmptyDashboard(
        "Dataset or Analysis Unavailable",
        "Historical analysis results or the associated dataset are no longer available."
    );
}

function renderHistoricalBanner(detail) {
    const banner = document.getElementById("historicalContextBanner");
    if (!banner) return;

    const titleEl = document.getElementById("historicalTitleText");
    const noteEl = document.getElementById("historicalDatasetNote");
    const insightsLink = document.getElementById("historicalInsightsLink");
    const reportLink = document.getElementById("historicalReportLink");

    if (titleEl) {
        titleEl.innerText = detail.analysis_title || detail.dataset_name || "Saved Analysis";
    }
    if (noteEl) {
        const dsLabel = detail.dataset_name ? `Dataset: ${detail.dataset_name}` : "";
        const availabilityNote = detail.dataset_available
            ? "(Dataset active)"
            : "(Viewing saved results — original file expired/removed)";
        noteEl.innerText = `${dsLabel} ${availabilityNote}`.trim();
    }
    if (insightsLink && detail.analysis_id) {
        insightsLink.href = `insights.html?analysis_id=${encodeURIComponent(detail.analysis_id)}`;
    }
    if (reportLink && detail.analysis_id) {
        reportLink.href = `reports.html?analysis_id=${encodeURIComponent(detail.analysis_id)}`;
    }

    banner.classList.remove("d-none");
}

function hideHistoricalBanner() {
    document.getElementById("historicalContextBanner")?.classList.add("d-none");
}

function updateRunButtonState(enabled, titleText = "") {
    const runBtn = document.getElementById("runAnalysisBtn");
    if (!runBtn) return;
    runBtn.disabled = !enabled;
    runBtn.classList.toggle("opacity-50", !enabled);
    if (titleText) {
        runBtn.title = titleText;
    }
}

function showEmptyDashboard(titleText = null, messageText = null) {
    hideHistoricalBanner();
    const alertBox = document.getElementById("noDatasetAlert");
    const titleEl = document.getElementById("noDatasetTitle");
    const msgEl = document.getElementById("noDatasetMessage");

    if (titleText && titleEl) titleEl.innerText = titleText;
    if (messageText && msgEl) msgEl.innerText = messageText;
    alertBox?.classList.remove("d-none");
    document.getElementById("kpiSection")?.classList.add("opacity-50");
}

function hideEmptyDashboard() {
    document.getElementById("noDatasetAlert")?.classList.add("d-none");
    document.getElementById("kpiSection")?.classList.remove("opacity-50");
}

function renderDashboardData(profile, analysisState = null) {
    const kpis = profile.kpis || {};

    // 1. Render KPI values
    const revEl = document.getElementById("kpiRevenue");
    const profEl = document.getElementById("kpiProfit");
    const marginEl = document.getElementById("kpiMargin");
    const txnsEl = document.getElementById("kpiTransactions");
    const aovEl = document.getElementById("kpiAovSub");

    if (revEl) revEl.innerText = formatCurrency(kpis.total_revenue);
    if (profEl) profEl.innerText = formatCurrency(kpis.total_profit);
    if (marginEl) marginEl.innerText = formatPct(kpis.profit_margin_pct);
    if (txnsEl) txnsEl.innerText = formatNumber(kpis.total_transactions);
    if (aovEl) aovEl.innerText = `AOV: ${formatCurrency(kpis.avg_transaction_value)}`;

    // 2. Render Category Doughnut Chart
    renderCategoryChart(profile.category_breakdown);

    // 3. Render Regional Bar Chart
    renderRegionChart(profile.region_breakdown);

    // 4. Render Outliers Table
    renderOutliersTable(profile.outliers);

    // 5. Render Trend Chart from real TrendAgentResult when available
    const monthlyTrends = analysisState?.trend_result?.monthly_trends || [];
    renderTrendChart(monthlyTrends);
}

function getDashboardChartTheme() {
    if (window.ThemeManager) {
        return window.ThemeManager.getChartTokens();
    }
    const isDark = (document.documentElement.getAttribute("data-theme") || "light") === "dark";
    return {
        isDark,
        textPrimary: isDark ? "#f8fafc" : "#0f172a",
        textSecondary: isDark ? "#cbd5e1" : "#475569",
        textMuted: isDark ? "#94a3b8" : "#64748b",
        bgCard: isDark ? "#172033" : "#ffffff",
        borderColor: isDark ? "#263248" : "#e2e8f0",
        gridColor: isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(148, 163, 184, 0.18)",
    };
}

function applyThemeToChart(chart, { isDoughnut = false } = {}) {
    if (!chart) return;
    const t = getDashboardChartTheme();

    if (isDoughnut && chart.data?.datasets?.[0]) {
        chart.data.datasets[0].borderColor = t.bgCard;
    }

    if (chart.options?.plugins?.legend?.labels) {
        chart.options.plugins.legend.labels.color = t.textSecondary;
    }

    if (chart.options?.plugins?.tooltip) {
        chart.options.plugins.tooltip.backgroundColor = t.isDark ? "#0f172a" : "#1e293b";
        chart.options.plugins.tooltip.titleColor = "#f8fafc";
        chart.options.plugins.tooltip.bodyColor = "#e2e8f0";
        chart.options.plugins.tooltip.borderColor = t.borderColor;
        chart.options.plugins.tooltip.borderWidth = 1;
    }

    if (chart.options?.scales) {
        if (chart.options.scales.y?.ticks) {
            chart.options.scales.y.ticks.color = t.textMuted;
        }
        if (chart.options.scales.y?.grid) {
            chart.options.scales.y.grid.color = t.gridColor;
        }
        if (chart.options.scales.x?.ticks) {
            chart.options.scales.x.ticks.color = t.textMuted;
        }
    }

    chart.update();
}

function renderCategoryChart(categories) {
    const canvas = document.getElementById("categoryChartCanvas");
    if (!canvas || !categories || categories.length === 0) return;

    if (categoryChart) categoryChart.destroy();

    const labels = categories.map(c => c.segment);
    const data = categories.map(c => c.revenue || 0);
    const t = getDashboardChartTheme();

    const colors = [
        "#4f46e5", "#06b6d4", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6"
    ];

    categoryChart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels,
            datasets: [{
                data,
                backgroundColor: colors.slice(0, labels.length),
                borderWidth: 2,
                borderColor: t.bgCard,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: {
                        color: t.textSecondary,
                        font: { family: "Inter", size: 12 },
                    },
                },
                tooltip: {
                    backgroundColor: t.isDark ? "#0f172a" : "#1e293b",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    borderColor: t.borderColor,
                    borderWidth: 1,
                    callbacks: {
                        label: (ctx) => ` ${ctx.label}: ${formatCurrency(ctx.raw)}`,
                    },
                },
            },
            cutout: "68%",
        },
    });
}

function renderRegionChart(regions) {
    const canvas = document.getElementById("regionChartCanvas");
    if (!canvas || !regions || regions.length === 0) return;

    if (regionChart) regionChart.destroy();

    const labels = regions.map(r => r.segment);
    const data = regions.map(r => r.revenue || 0);
    const t = getDashboardChartTheme();

    regionChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                label: "Revenue",
                data,
                backgroundColor: "rgba(79, 70, 229, 0.85)",
                borderRadius: 6,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (v) => `$${v >= 1000 ? (v / 1000).toFixed(0) + 'k' : v}`,
                        color: t.textMuted,
                    },
                    grid: { color: t.gridColor },
                },
                x: {
                    ticks: { color: t.textMuted },
                    grid: { display: false },
                },
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: t.isDark ? "#0f172a" : "#1e293b",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    borderColor: t.borderColor,
                    borderWidth: 1,
                    callbacks: {
                        label: (ctx) => ` Revenue: ${formatCurrency(ctx.raw)}`,
                    },
                },
            },
        },
    });
}

function renderTrendChart(monthlyTrends = []) {
    const canvas = document.getElementById("trendChartCanvas");
    if (!canvas) return;

    if (trendChart) trendChart.destroy();

    const t = getDashboardChartTheme();

    const hasRealTrends = Array.isArray(monthlyTrends) && monthlyTrends.length > 0;
    const months = hasRealTrends ? monthlyTrends.map(m => m.period) : ["No Trend Data Yet"];
    const revenues = hasRealTrends ? monthlyTrends.map(m => m.revenue || 0) : [0];
    const profits = hasRealTrends ? monthlyTrends.map(m => m.profit || 0) : [0];

    trendChart = new Chart(canvas, {
        type: "line",
        data: {
            labels: months,
            datasets: [
                {
                    label: "Revenue",
                    data: revenues,
                    borderColor: t.isDark ? "#818cf8" : "#4f46e5",
                    backgroundColor: t.isDark ? "rgba(129, 140, 248, 0.14)" : "rgba(79, 70, 229, 0.1)",
                    fill: true,
                    tension: 0.35,
                    borderWidth: 2.5,
                },
                {
                    label: "Profit",
                    data: profits,
                    borderColor: t.isDark ? "#34d399" : "#10b981",
                    backgroundColor: "transparent",
                    borderDash: [5, 5],
                    tension: 0.35,
                    borderWidth: 2,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (v) => `$${v >= 1000 ? (v / 1000).toFixed(0) + 'k' : v}`,
                        color: t.textMuted,
                    },
                    grid: { color: t.gridColor },
                },
                x: {
                    ticks: { color: t.textMuted },
                    grid: { display: false },
                },
            },
            plugins: {
                legend: {
                    position: "top",
                    labels: {
                        color: t.textSecondary,
                        font: { family: "Inter" },
                    },
                },
                tooltip: {
                    backgroundColor: t.isDark ? "#0f172a" : "#1e293b",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    borderColor: t.borderColor,
                    borderWidth: 1,
                    callbacks: {
                        label: (ctx) => ` ${ctx.dataset.label}: ${formatCurrency(ctx.raw)}`,
                    },
                },
            },
        },
    });
}

function renderOutliersTable(outliers) {
    const tbody = document.getElementById("outlierTableBody");
    const countBadge = document.getElementById("outlierCountBadge");
    if (!tbody) return;

    if (!outliers || outliers.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">No outliers detected in dataset.</td></tr>`;
        if (countBadge) countBadge.innerText = "0 Flagged";
        return;
    }

    if (countBadge) countBadge.innerText = `${outliers.length} Flagged`;

    tbody.innerHTML = outliers.slice(0, 5).map(o => {
        let badgeClass = "badge-warning";
        if (o.severity === "Extreme") badgeClass = "badge-danger";
        if (o.severity === "Mild") badgeClass = "badge-primary";

        return `
            <tr>
                <td class="fw-semibold">#${o.row_index}</td>
                <td><span class="badge bg-secondary-subtle text-secondary">${o.primary_metric}</span></td>
                <td class="fw-bold">${formatCurrency(o.metric_value)}</td>
                <td><small class="text-secondary">${o.detection_method}</small></td>
                <td><span class="badge-custom ${badgeClass}">${o.severity}</span></td>
            </tr>
        `;
    }).join("");
}

// Wire up "Run Analysis" button
document.addEventListener("DOMContentLoaded", () => {
    if (window.Auth && !Auth.requireAuth()) return;
    initDashboard();

    const runBtn = document.getElementById("runAnalysisBtn");
    if (runBtn) {
        runBtn.addEventListener("click", async () => {
            const datasetId = dashboardContext.datasetId || AppState.currentDatasetId;
            if (!datasetId) {
                showToast("Please upload or select a dataset first.", "warning");
                return;
            }
            if (!dashboardContext.canRunNewAnalysis) {
                showToast(
                    "The raw dataset file is no longer on server storage. Please upload the dataset again to run a new analysis.",
                    "warning"
                );
                return;
            }

            try {
                runBtn.disabled = true;
                runBtn.innerHTML = `<span class="spinner-border spinner-border-sm"></span> Orchestrating Agents...`;
                showToast("Launching 7 Specialized AI Agents...", "info");

                const result = await API.runAnalysis(datasetId);
                AppState.setActiveAnalysis(result.analysis_id);

                showToast(`Analysis completed in ${result.total_execution_time_seconds}s!`, "success");
                window.location.href = `insights.html?analysis_id=${encodeURIComponent(result.analysis_id)}`;
            } catch (error) {
                console.error("Run analysis failed:", error);
                showToast(`Analysis failed: ${error.message}`, "danger");
            } finally {
                runBtn.disabled = !dashboardContext.canRunNewAnalysis;
                runBtn.innerHTML = `<i class="bi bi-play-circle-fill"></i> Run Analysis`;
            }
        });
    }

    // Load Sample Dataset shortcut button
    const loadSampleBtn = document.getElementById("loadSampleDatasetBtn");
    if (loadSampleBtn) {
        loadSampleBtn.addEventListener("click", async () => {
            try {
                // Fetch datasets list or redirect to upload
                window.location.href = "upload.html";
            } catch (e) {
                window.location.href = "upload.html";
            }
        });
    }

    // Re-render charts on theme toggle
    window.addEventListener("themeChanged", () => {
        applyThemeToChart(categoryChart, { isDoughnut: true });
        applyThemeToChart(regionChart);
        applyThemeToChart(trendChart);
        if (trendChart && trendChart.data?.datasets?.length >= 2) {
            const t = getDashboardChartTheme();
            trendChart.data.datasets[0].borderColor = t.isDark ? "#818cf8" : "#4f46e5";
            trendChart.data.datasets[0].backgroundColor = t.isDark ? "rgba(129, 140, 248, 0.14)" : "rgba(79, 70, 229, 0.1)";
            trendChart.data.datasets[1].borderColor = t.isDark ? "#34d399" : "#10b981";
            trendChart.update();
        }
    });
});

