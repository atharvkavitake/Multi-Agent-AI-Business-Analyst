/**
 * Multi-Agent BI Platform - Dashboard Controller
 */

let trendChart = null;
let categoryChart = null;
let regionChart = null;
let dashboardContext = {
    isHistoricalMode: false,
    canRunNewAnalysis: false,
    datasetAvailable: false,
    expectedAnomalyCount: 0,
    datasetId: null,
    analysisId: null,
};

function convertVizTimeSeriesToMonthlyTrends(vizResp) {
    const ts = vizResp?.time_series;
    if (!ts || !Array.isArray(ts.labels) || ts.labels.length === 0 || !Array.isArray(ts.datasets)) {
        return [];
    }
    const revSeries = ts.datasets.find(d => /rev/i.test(d.label || "")) || ts.datasets[0];
    const profSeries = ts.datasets.find(d => /prof/i.test(d.label || ""));
    return ts.labels.map((period, idx) => ({
        period: String(period),
        revenue: Number(revSeries?.data?.[idx] ?? 0),
        profit: Number(profSeries?.data?.[idx] ?? 0),
        growth_rate_pct: null,
    }));
}

function mergeDeterministicPayloads(primary, secondary) {
    if (!primary) return secondary;
    if (!secondary) return primary;
    return {
        ...secondary,
        ...primary,
        kpis: (primary.kpis && (primary.kpis.total_revenue != null || primary.kpis.total_transactions))
            ? primary.kpis
            : secondary.kpis,
        category_breakdown: (Array.isArray(primary.category_breakdown) && primary.category_breakdown.length > 0)
            ? primary.category_breakdown
            : (secondary.category_breakdown || []),
        region_breakdown: (Array.isArray(primary.region_breakdown) && primary.region_breakdown.length > 0)
            ? primary.region_breakdown
            : (secondary.region_breakdown || []),
        outliers: (Array.isArray(primary.outliers) && primary.outliers.length > 0)
            ? primary.outliers
            : (secondary.outliers || []),
    };
}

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
        dashboardContext.datasetAvailable = Boolean(detail.dataset_available && detail.dataset_id);
        dashboardContext.canRunNewAnalysis = dashboardContext.datasetAvailable;
        dashboardContext.expectedAnomalyCount = Number(detail.insights_json?.anomalies_count ?? 0);

        if (!detail.results_available) {
            updateRunButtonState(false, "No saved results or dataset file available.");
            showEmptyDashboard(
                "Historical Analysis Unavailable",
                "Historical analysis results or the associated dataset are no longer available."
            );
            return;
        }

        // Retrieve saved MultiAgentAnalysisState (server restores from DB snapshot or regenerates from dataset)
        let savedState = null;
        try {
            savedState = await API.getAnalysisResults(detail.analysis_id);
        } catch (err) {
            console.warn("Saved results state retrieval failed:", err);
        }

        if (savedState?.anomaly_result?.total_anomalies_flagged != null) {
            dashboardContext.expectedAnomalyCount = Number(savedState.anomaly_result.total_anomalies_flagged);
        }

        // Only fetch live dataset profile as backup if any breakdown is missing AND dataset is available
        let liveProfile = null;
        const savedDet = savedState?.deterministic_payload || null;
        const needsLiveProfile = Boolean(
            detail.dataset_available
            && detail.dataset_id
            && (
                !savedDet
                || !savedDet.category_breakdown?.length
                || !savedDet.region_breakdown?.length
                || !savedDet.outliers?.length
            )
        );
        if (needsLiveProfile) {
            try {
                liveProfile = await API.getDatasetProfile(detail.dataset_id);
            } catch (err) {
                console.warn("Optional live dataset profile retrieval skipped:", err);
            }
        }

        const fallbackPayload = {
            kpis: {
                has_revenue: detail.total_revenue != null,
                total_revenue: detail.total_revenue,
                has_profit: detail.total_profit != null,
                total_profit: detail.total_profit,
                profit_margin_pct: detail.profit_margin_pct,
                total_transactions: detail.insights_json?.kpi_summary?.total_transactions ?? detail.row_count ?? 0,
                avg_transaction_value: detail.insights_json?.kpi_summary?.avg_transaction_value ?? null,
            },
            category_breakdown: [],
            region_breakdown: [],
            outliers: [],
        };

        const payloadToRender = mergeDeterministicPayloads(savedDet, liveProfile) || fallbackPayload;

        // Fetch live visualizations if monthly_trends are missing and dataset file is available
        let resolvedTrends = savedState?.trend_result?.monthly_trends || [];
        if (resolvedTrends.length === 0 && detail.dataset_available && detail.dataset_id) {
            try {
                const vizResp = await API.getDatasetVisualizations(detail.dataset_id);
                resolvedTrends = convertVizTimeSeriesToMonthlyTrends(vizResp);
            } catch (err) {
                console.warn("Optional live visualization trend retrieval skipped:", err);
            }
        }

        const renderState = savedState
            ? {
                ...savedState,
                trend_result: {
                    ...(savedState.trend_result || {}),
                    monthly_trends: resolvedTrends,
                },
            }
            : { trend_result: { monthly_trends: resolvedTrends } };

        hideEmptyDashboard();
        renderHistoricalBanner(detail);
        renderDashboardData(payloadToRender, renderState);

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
    dashboardContext.expectedAnomalyCount = 0;
    let analysisId = AppState.currentAnalysisId;
    let datasetId = paramDatasetId || AppState.currentDatasetId;

    if (!datasetId && !analysisId) {
        dashboardContext.datasetAvailable = false;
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
            dashboardContext.datasetAvailable = true;
            dashboardContext.canRunNewAnalysis = true;
        } catch (err) {
            console.warn("Dataset profile load failed:", err);
            dashboardContext.datasetAvailable = false;
            dashboardContext.canRunNewAnalysis = false;
        }
    }

    if (analysisId) {
        try {
            loadedAnalysisState = await API.getAnalysisResults(analysisId);
            dashboardContext.analysisId = loadedAnalysisState.analysis_id;
            if (loadedAnalysisState?.anomaly_result?.total_anomalies_flagged != null) {
                dashboardContext.expectedAnomalyCount = Number(loadedAnalysisState.anomaly_result.total_anomalies_flagged);
            }
        } catch (err) {
            console.warn("Active analysis state load failed:", err);
        }
    }

    if (loadedProfile) {
        hideEmptyDashboard();
        hideHistoricalBanner();

        // Populate monthly trends from visualization endpoint if not yet analyzed by agents
        let activeTrends = loadedAnalysisState?.trend_result?.monthly_trends || [];
        if (activeTrends.length === 0) {
            try {
                const vizResp = await API.getDatasetVisualizations(datasetId);
                activeTrends = convertVizTimeSeriesToMonthlyTrends(vizResp);
            } catch (err) {
                console.warn("Active dataset trend preview skipped:", err);
            }
        }

        const activeState = loadedAnalysisState
            ? {
                ...loadedAnalysisState,
                trend_result: {
                    ...(loadedAnalysisState.trend_result || {}),
                    monthly_trends: activeTrends,
                },
            }
            : { trend_result: { monthly_trends: activeTrends } };

        renderDashboardData(loadedProfile, activeState);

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

function escapeDashText(val) {
    if (val === null || val === undefined) return "";
    return String(val)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function toggleChartEmptyState(canvasId, emptyId, isEmpty, titleText = null, descText = null) {
    const canvas = document.getElementById(canvasId);
    const emptyEl = document.getElementById(emptyId);
    if (canvas) {
        canvas.classList.toggle("d-none", isEmpty);
    }
    if (emptyEl) {
        emptyEl.classList.toggle("d-none", !isEmpty);
        if (titleText) {
            const titleEl = emptyEl.querySelector(".chart-empty-state-title");
            if (titleEl) titleEl.innerText = titleText;
        }
        if (descText) {
            const descEl = emptyEl.querySelector(".chart-empty-state-desc");
            if (descEl) descEl.innerText = descText;
        }
    }
}

function destroyAllCharts() {
    if (trendChart) { trendChart.destroy(); trendChart = null; }
    if (categoryChart) { categoryChart.destroy(); categoryChart = null; }
    if (regionChart) { regionChart.destroy(); regionChart = null; }
}

function formatCompactAxisCurrency(value) {
    const num = Number(value || 0);
    const abs = Math.abs(num);
    const sign = num < 0 ? "-" : "";
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
    return `${sign}$${abs.toFixed(0)}`;
}

function formatPeriodLabel(period) {
    const str = String(period || "").trim();
    const match = /^(\d{4})-(\d{2})$/.exec(str);
    if (!match) return str;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mIdx = parseInt(match[2], 10) - 1;
    return (mIdx >= 0 && mIdx < 12) ? `${months[mIdx]} ${match[1]}` : str;
}

function formatAnomalyMetricValue(metricName, value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return "N/A";
    const name = String(metricName || "").toLowerCase();
    const isMonetary = /(revenue|sales|profit|cost|price|amount|margin|earning|turnover|cogs|expense)/.test(name);
    return isMonetary ? formatCurrency(Number(value)) : formatNumber(Number(value));
}

function buildChartColors(count) {
    const basePalette = [
        "#4f46e5", "#06b6d4", "#f59e0b", "#10b981",
        "#ec4899", "#8b5cf6", "#3b82f6", "#ef4444",
        "#14b8a6", "#f97316", "#6366f1", "#84cc16",
    ];
    return Array.from({ length: count }, (_, idx) => basePalette[idx % basePalette.length]);
}

function showEmptyDashboard(titleText = null, messageText = null) {
    hideHistoricalBanner();
    destroyAllCharts();
    toggleChartEmptyState("trendChartCanvas", "trendChartEmpty", true);
    toggleChartEmptyState("categoryChartCanvas", "categoryChartEmpty", true);
    toggleChartEmptyState("regionChartCanvas", "regionChartEmpty", true);
    const tbody = document.getElementById("outlierTableBody");
    const countBadge = document.getElementById("outlierCountBadge");
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No active dataset analyzed yet.</td></tr>`;
    }
    if (countBadge) countBadge.innerText = "0 Flagged";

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

    const renderCtx = {
        isHistoricalMode: dashboardContext.isHistoricalMode,
        datasetAvailable: dashboardContext.datasetAvailable,
        expectedAnomalyCount: dashboardContext.expectedAnomalyCount,
        hasRevenueMetric: Boolean(kpis.has_revenue ?? (kpis.total_revenue !== null && kpis.total_revenue !== undefined)),
    };

    // 2. Render Category Doughnut Chart
    renderCategoryChart(profile.category_breakdown || [], renderCtx);

    // 3. Render Regional Bar Chart
    renderRegionChart(profile.region_breakdown || [], renderCtx);

    // 4. Render Outliers Table
    renderOutliersTable(profile.outliers || [], renderCtx);

    // 5. Render Trend Chart from real TrendAgentResult or live dataset visualization
    const monthlyTrends = analysisState?.trend_result?.monthly_trends || [];
    renderTrendChart(monthlyTrends, renderCtx);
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

function renderCategoryChart(categories, context = {}) {
    const canvas = document.getElementById("categoryChartCanvas");
    if (!canvas) return;

    if (categoryChart) {
        categoryChart.destroy();
        categoryChart = null;
    }

    const validCategories = Array.isArray(categories) ? categories.filter(c => c && c.segment) : [];
    if (validCategories.length === 0 || typeof Chart === "undefined") {
        const desc = (context.isHistoricalMode && !context.datasetAvailable)
            ? "Category breakdown was not persisted in this legacy run and the original dataset file is unavailable."
            : "No category, department, or product segment column was detected in this dataset.";
        toggleChartEmptyState("categoryChartCanvas", "categoryChartEmpty", true, "No Category Breakdown", desc);
        return;
    }

    const useRevenue = validCategories.some(c => c.revenue !== null && c.revenue !== undefined && Number(c.revenue) > 0);
    const topCategories = validCategories.slice(0, 10);
    const labels = topCategories.map(c => String(c.segment));
    const data = topCategories.map(c => useRevenue ? Number(c.revenue || 0) : Number(c.transaction_count || 0));

    if (data.every(v => v === 0)) {
        toggleChartEmptyState(
            "categoryChartCanvas",
            "categoryChartEmpty",
            true,
            "No Positive Category Volume",
            "Category groups were detected but all aggregated values are zero."
        );
        return;
    }

    toggleChartEmptyState("categoryChartCanvas", "categoryChartEmpty", false);
    const t = getDashboardChartTheme();

    categoryChart = new Chart(canvas, {
        type: "doughnut",
        data: {
            labels,
            datasets: [{
                label: useRevenue ? "Revenue" : "Transactions",
                data,
                backgroundColor: buildChartColors(labels.length),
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
                        boxWidth: 12,
                        padding: 12,
                    },
                },
                tooltip: {
                    backgroundColor: t.isDark ? "#0f172a" : "#1e293b",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    borderColor: t.borderColor,
                    borderWidth: 1,
                    callbacks: {
                        label: (ctx) => {
                            const item = topCategories[ctx.dataIndex];
                            const valStr = useRevenue ? formatCurrency(ctx.raw) : `${formatNumber(ctx.raw)} txns`;
                            const shareStr = (item?.revenue_share_pct != null && useRevenue) ? ` (${item.revenue_share_pct}%)` : "";
                            return ` ${ctx.label}: ${valStr}${shareStr}`;
                        },
                    },
                },
            },
            cutout: "66%",
        },
    });
}

function renderRegionChart(regions, context = {}) {
    const canvas = document.getElementById("regionChartCanvas");
    if (!canvas) return;

    if (regionChart) {
        regionChart.destroy();
        regionChart = null;
    }

    const validRegions = Array.isArray(regions) ? regions.filter(r => r && r.segment) : [];
    if (validRegions.length === 0 || typeof Chart === "undefined") {
        const desc = (context.isHistoricalMode && !context.datasetAvailable)
            ? "Regional breakdown was not persisted in this legacy run and the original dataset file is unavailable."
            : "No region, country, state, territory, or city column was detected in this dataset.";
        toggleChartEmptyState("regionChartCanvas", "regionChartEmpty", true, "No Geographic Breakdown", desc);
        return;
    }

    const useRevenue = validRegions.some(r => r.revenue !== null && r.revenue !== undefined && Number(r.revenue) > 0);
    const topRegions = validRegions.slice(0, 12);
    const labels = topRegions.map(r => String(r.segment));
    const data = topRegions.map(r => useRevenue ? Number(r.revenue || 0) : Number(r.transaction_count || 0));

    toggleChartEmptyState("regionChartCanvas", "regionChartEmpty", false);
    const t = getDashboardChartTheme();

    regionChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                label: useRevenue ? "Revenue" : "Transactions",
                data,
                backgroundColor: t.isDark ? "rgba(129, 140, 248, 0.85)" : "rgba(79, 70, 229, 0.85)",
                borderRadius: 6,
                maxBarThickness: 48,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (v) => useRevenue ? formatCompactAxisCurrency(v) : formatNumber(v),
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
                    display: true,
                    position: "top",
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
                        label: (ctx) => {
                            const item = topRegions[ctx.dataIndex];
                            const primary = useRevenue ? `Revenue: ${formatCurrency(ctx.raw)}` : `Transactions: ${formatNumber(ctx.raw)}`;
                            const txNote = (useRevenue && item?.transaction_count != null)
                                ? ` (${formatNumber(item.transaction_count)} txns)`
                                : "";
                            return ` ${primary}${txNote}`;
                        },
                    },
                },
            },
        },
    });
}

function renderTrendChart(monthlyTrends = [], context = {}) {
    const canvas = document.getElementById("trendChartCanvas");
    if (!canvas) return;

    if (trendChart) {
        trendChart.destroy();
        trendChart = null;
    }

    const sortedTrends = Array.isArray(monthlyTrends)
        ? [...monthlyTrends]
            .filter(m => m && m.period !== undefined && m.period !== null)
            .sort((a, b) => String(a.period).localeCompare(String(b.period)))
        : [];

    if (sortedTrends.length === 0 || typeof Chart === "undefined") {
        const desc = (context.isHistoricalMode && !context.datasetAvailable)
            ? "Monthly trend points were not persisted for this legacy analysis and the original dataset file is no longer available."
            : "Monthly trends require a recognized Date column with at least 2 dated records.";
        toggleChartEmptyState("trendChartCanvas", "trendChartEmpty", true, "No Monthly Trend Data", desc);
        return;
    }

    toggleChartEmptyState("trendChartCanvas", "trendChartEmpty", false);
    const t = getDashboardChartTheme();

    const months = sortedTrends.map(m => formatPeriodLabel(m.period));
    const revenues = sortedTrends.map(m => Number(m.revenue || 0));
    const profits = sortedTrends.map(m => Number(m.profit || 0));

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
                    pointRadius: sortedTrends.length <= 24 ? 4 : 2,
                    pointHoverRadius: 6,
                },
                {
                    label: "Profit",
                    data: profits,
                    borderColor: t.isDark ? "#34d399" : "#10b981",
                    backgroundColor: "transparent",
                    borderDash: [5, 5],
                    tension: 0.35,
                    borderWidth: 2,
                    pointRadius: sortedTrends.length <= 24 ? 4 : 2,
                    pointHoverRadius: 6,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (v) => formatCompactAxisCurrency(v),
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
                        label: (ctx) => {
                            const point = sortedTrends[ctx.dataIndex];
                            const growth = (ctx.datasetIndex === 0 && point?.growth_rate_pct != null)
                                ? ` (${point.growth_rate_pct > 0 ? "+" : ""}${point.growth_rate_pct}% MoM)`
                                : "";
                            return ` ${ctx.dataset.label}: ${formatCurrency(ctx.raw)}${growth}`;
                        },
                    },
                },
            },
        },
    });
}

function renderOutliersTable(outliers, context = {}) {
    const tbody = document.getElementById("outlierTableBody");
    const countBadge = document.getElementById("outlierCountBadge");
    if (!tbody) return;

    const validOutliers = Array.isArray(outliers) ? outliers : [];
    if (validOutliers.length === 0) {
        const expectedCount = Number(context.expectedAnomalyCount || 0);
        if (expectedCount > 0 && context.isHistoricalMode && !context.datasetAvailable) {
            if (countBadge) countBadge.innerText = `${expectedCount} Flagged`;
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-center text-muted py-4">
                        <i class="bi bi-info-circle me-1"></i>
                        ${expectedCount} anomalies were flagged in the original run, but row-level details were not persisted and the original dataset file is no longer on server storage.
                    </td>
                </tr>`;
            return;
        }
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No statistical anomalies detected in dataset.</td></tr>`;
        if (countBadge) countBadge.innerText = "0 Flagged";
        return;
    }

    if (countBadge) countBadge.innerText = `${validOutliers.length} Flagged`;

    tbody.innerHTML = validOutliers.slice(0, 10).map(o => {
        let badgeClass = "badge-warning";
        if (o.severity === "Extreme") badgeClass = "badge-danger";
        if (o.severity === "Mild") badgeClass = "badge-primary";

        return `
            <tr>
                <td class="fw-semibold">#${escapeDashText(o.row_index)}</td>
                <td><span class="badge bg-secondary-subtle text-secondary">${escapeDashText(o.primary_metric)}</span></td>
                <td class="fw-bold">${formatAnomalyMetricValue(o.primary_metric, o.metric_value)}</td>
                <td><small class="text-secondary">${escapeDashText(o.detection_method)}</small></td>
                <td><span class="badge-custom ${badgeClass}">${escapeDashText(o.severity)}</span></td>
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
        const t = getDashboardChartTheme();
        if (regionChart && regionChart.data?.datasets?.[0]) {
            regionChart.data.datasets[0].backgroundColor = t.isDark ? "rgba(129, 140, 248, 0.85)" : "rgba(79, 70, 229, 0.85)";
        }
        applyThemeToChart(categoryChart, { isDoughnut: true });
        applyThemeToChart(regionChart);
        applyThemeToChart(trendChart);
        if (trendChart && trendChart.data?.datasets?.length >= 2) {
            trendChart.data.datasets[0].borderColor = t.isDark ? "#818cf8" : "#4f46e5";
            trendChart.data.datasets[0].backgroundColor = t.isDark ? "rgba(129, 140, 248, 0.14)" : "rgba(79, 70, 229, 0.1)";
            trendChart.data.datasets[1].borderColor = t.isDark ? "#34d399" : "#10b981";
            trendChart.update();
        }
    });
});

