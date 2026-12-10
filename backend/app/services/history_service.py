"""
Personalized Analysis History Service.

Persists multi-agent business intelligence results to database linked directly
to authenticated users, and handles user-isolated queries, filtering, sorting,
and cascading deletion.
"""

import json
import math
from datetime import datetime
from typing import Any, Dict, List, Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from backend.app.models.analysis_history import AnalysisHistory
from backend.app.models.dataset import Dataset
from backend.app.orchestration.workflow import AgentStepStatus, MultiAgentAnalysisState
from backend.app.schemas.agent import (
    AgentExecutionMeta,
    AnomalyAgentResult,
    BusinessAnalystResult,
    ContextualizedAnomaly,
    PeriodTrendPoint,
    ProfilingAgentResult,
    ReportAgentResult,
    StrategicRecommendation,
    StrategyAgentResult,
    TrendAgentResult,
)
from backend.app.schemas.analysis import (
    BusinessKPIs,
    ColumnSemanticMapping,
    DataQualityReport,
    DeterministicAnalysisPayload,
    SegmentBreakdown,
    StatisticalOutlier,
)
from backend.app.schemas.history import (
    AnalysisHistoryDetailResponse,
    AnalysisHistoryItemResponse,
    AnalysisHistoryListResponse,
)
from backend.app.schemas.user import MessageResponse
from backend.app.utils.logging_config import get_logger

logger = get_logger(__name__)


class HistoryService:
    """Service managing persistent, user-specific analysis history."""

    @staticmethod
    def persist_analysis(db: Session, state: MultiAgentAnalysisState, user_id: Optional[str]) -> AnalysisHistory:
        """
        Save completed analysis run to database associated with authenticated user.
        """
        kpis = state.deterministic_payload.kpis if state.deterministic_payload else None
        
        # Serialize insights and recommendations safely
        insights_data = {
            "kpi_summary": {
                "total_revenue": kpis.total_revenue if kpis else 0.0,
                "total_profit": kpis.total_profit if kpis else 0.0,
                "profit_margin_pct": kpis.profit_margin_pct if kpis else 0.0,
                "total_transactions": kpis.total_transactions if kpis else 0,
                "avg_transaction_value": kpis.avg_transaction_value if kpis else 0.0,
            },
            "domain": state.profiling_result.inferred_domain if state.profiling_result else "Commercial",
            "quality_score": state.deterministic_payload.quality_report.overall_score if state.deterministic_payload else 100.0,
            "top_revenue_drivers": state.analyst_result.top_revenue_drivers if state.analyst_result else [],
            "trajectory": state.trend_result.overall_trajectory if state.trend_result else "Stable",
            "anomalies_count": len(state.deterministic_payload.outliers) if state.deterministic_payload else 0,
        }

        recs_data = [r.model_dump() for r in state.strategy_result.recommendations] if state.strategy_result else []

        # Resolve dataset file size from DB if available
        ds_size = 0
        if state.dataset_id:
            ds_row = db.query(Dataset).filter(Dataset.id == state.dataset_id).first()
            if ds_row and ds_row.file_size:
                ds_size = ds_row.file_size

        charts_snapshot = {
            "monthly_trends": (
                [p.model_dump(mode="json") for p in state.trend_result.monthly_trends]
                if state.trend_result and state.trend_result.monthly_trends
                else []
            ),
            "has_temporal_data": bool(state.trend_result.has_temporal_data) if state.trend_result else False,
            "temporal_coverage": state.trend_result.temporal_coverage if state.trend_result else None,
            "overall_trajectory": state.trend_result.overall_trajectory if state.trend_result else None,
            "category_breakdown": (
                [c.model_dump(mode="json") for c in state.deterministic_payload.category_breakdown]
                if state.deterministic_payload and state.deterministic_payload.category_breakdown
                else []
            ),
            "region_breakdown": (
                [r.model_dump(mode="json") for r in state.deterministic_payload.region_breakdown]
                if state.deterministic_payload and state.deterministic_payload.region_breakdown
                else []
            ),
            "outliers": (
                [o.model_dump(mode="json") for o in state.deterministic_payload.outliers]
                if state.deterministic_payload and state.deterministic_payload.outliers
                else []
            ),
            "anomaly_insights": (
                [a.model_dump(mode="json") for a in state.anomaly_result.high_impact_anomalies]
                if state.anomaly_result and state.anomaly_result.high_impact_anomalies
                else []
            ),
        }

        viz_payload = {
            "full_state": state.model_dump(mode="json"),
            "charts": charts_snapshot,
        }

        record = AnalysisHistory(
            id=state.analysis_id,
            user_id=user_id,
            dataset_id=state.dataset_id,
            analysis_title=f"{state.dataset_name.rsplit('.', 1)[0].replace('_', ' ').title()} Analysis",
            dataset_name=state.dataset_name,
            dataset_size=ds_size,
            row_count=state.deterministic_payload.row_count if state.deterministic_payload else 0,
            column_count=state.deterministic_payload.column_count if state.deterministic_payload else 0,
            analysis_status=state.status,
            summary=state.report_result.executive_brief if state.report_result else "Analysis successfully completed.",
            insights_json=json.dumps(insights_data),
            recommendations_json=json.dumps(recs_data),
            visualization_data_json=json.dumps(viz_payload),
            report_path=f"/api/analysis/{state.analysis_id}/report",
            execution_time_seconds=state.total_execution_time_seconds,
            created_at=datetime.utcnow(),
            completed_at=datetime.utcnow(),
        )

        db.merge(record)
        db.commit()
        logger.info(f"Analysis '{state.analysis_id}' persisted for user_id='{user_id}'")
        return record

    @staticmethod
    def get_persisted_analysis_state(
        db: Session, analysis_id: str, user_id: Optional[str] = None
    ) -> Optional[MultiAgentAnalysisState]:
        """
        Reconstruct a full MultiAgentAnalysisState from persisted database history
        after checking ownership. Supports both full_state JSON and legacy records.
        """
        record = db.query(AnalysisHistory).filter(AnalysisHistory.id == analysis_id).first()
        if not record:
            return None

        if record.user_id is not None and record.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this analysis record.",
            )

        # 1. Preferred: deserialize full saved state if stored
        viz: Dict[str, Any] = {}
        if record.visualization_data_json:
            try:
                parsed_viz = json.loads(record.visualization_data_json)
                if isinstance(parsed_viz, dict):
                    viz = parsed_viz
                if "full_state" in viz:
                    state = MultiAgentAnalysisState.model_validate(viz["full_state"])
                    # Opportunistically backfill missing chart slices if the raw dataset file is still available
                    if record.dataset_id and state.deterministic_payload is not None:
                        needs_trend_backfill = (
                            not state.trend_result
                            or (not state.trend_result.monthly_trends and bool(state.deterministic_payload.column_mapping.date_col))
                        )
                        needs_cat_backfill = (
                            not state.deterministic_payload.category_breakdown
                            and bool(state.deterministic_payload.column_mapping.category_col)
                        )
                        needs_reg_backfill = (
                            not state.deterministic_payload.region_breakdown
                            and bool(state.deterministic_payload.column_mapping.region_col)
                        )
                        if needs_trend_backfill or needs_cat_backfill or needs_reg_backfill:
                            try:
                                from backend.app.services.data_service import DataService
                                from backend.app.services.analysis_service import AnalyticsService
                                from backend.app.agents.trend_agent import TrendAnalysisAgent

                                _, resolved_ds_path = DataService._resolve_dataset_record_and_path(
                                    record.dataset_id, db=db, user_id=user_id
                                )
                                if resolved_ds_path and resolved_ds_path.exists():
                                    df = DataService.get_dataset_dataframe(record.dataset_id, db=db, user_id=user_id)
                                    live_det = AnalyticsService.run_deterministic_analysis(
                                        df=df,
                                        dataset_id=record.dataset_id,
                                        dataset_name=record.dataset_name,
                                    )
                                    if needs_cat_backfill and live_det.category_breakdown:
                                        state.deterministic_payload.category_breakdown = live_det.category_breakdown
                                    if needs_reg_backfill and live_det.region_breakdown:
                                        state.deterministic_payload.region_breakdown = live_det.region_breakdown
                                    if needs_trend_backfill:
                                        trend_facts = TrendAnalysisAgent()._calculate_deterministic_trends(live_det, df=df)
                                        if trend_facts.get("has_temporal_data"):
                                            meta_t = state.trend_result.meta if state.trend_result else AgentExecutionMeta(
                                                agent_name="Trend Analysis Agent",
                                                status="completed",
                                                execution_time_seconds=0.0,
                                                model_used="deterministic-backfill",
                                                fallback_used=True,
                                                timestamp=(record.completed_at.isoformat() + "Z") if record.completed_at else datetime.utcnow().isoformat() + "Z",
                                            )
                                            state.trend_result = TrendAgentResult(
                                                meta=meta_t,
                                                temporal_coverage=trend_facts.get("coverage", "Historical date range"),
                                                has_temporal_data=True,
                                                overall_trajectory=trend_facts.get("trajectory", "Stable"),
                                                trajectory_slope=trend_facts.get("slope"),
                                                monthly_trends=trend_facts.get("points", []),
                                                growth_periods=trend_facts.get("growth_periods", []),
                                                decline_periods=trend_facts.get("decline_periods", []),
                                                seasonality_detected=trend_facts.get("seasonality_detected", False),
                                                seasonality_notes=trend_facts.get("seasonality_notes", ""),
                                            )
                            except Exception as backfill_err:
                                logger.debug(f"Chart backfill skipped for '{analysis_id}': {backfill_err}")
                    return state
            except Exception as e:
                logger.warning(f"Could not deserialize full_state for '{analysis_id}', reconstructing from summary fields: {e}")

        # 2. Fallback reconstruction for legacy DB rows (or snapshots containing charts without full_state)
        insights = json.loads(record.insights_json) if record.insights_json else {}
        recs_raw = json.loads(record.recommendations_json) if record.recommendations_json else []
        saved_charts = viz.get("charts", {}) if isinstance(viz.get("charts"), dict) else {}
        k_raw = insights.get("kpi_summary", {}) if isinstance(insights, dict) else {}
        has_saved_results = bool(
            (isinstance(k_raw, dict) and (k_raw.get("total_revenue") is not None or k_raw.get("total_transactions")))
            or (isinstance(recs_raw, list) and len(recs_raw) > 0)
            or (isinstance(insights, dict) and insights.get("top_revenue_drivers"))
            or bool(saved_charts.get("category_breakdown") or saved_charts.get("region_breakdown") or saved_charts.get("monthly_trends"))
        )
        quality_score = float(insights.get("quality_score") or 100.0) if isinstance(insights, dict) else 100.0
        created_iso = (record.created_at.isoformat() + "Z") if record.created_at else datetime.utcnow().isoformat() + "Z"
        completed_iso = (record.completed_at.isoformat() + "Z") if record.completed_at else created_iso

        # Attempt to compute live deterministic payload & trends if dataset file still exists on disk
        det_payload = None
        trend_facts: Dict[str, Any] = {"has_temporal_data": False}
        regenerated_anomaly_result: Optional[AnomalyAgentResult] = None
        if record.dataset_id:
            try:
                from backend.app.services.data_service import DataService
                from backend.app.services.analysis_service import AnalyticsService
                from backend.app.agents.trend_agent import TrendAnalysisAgent
                from backend.app.agents.anomaly_agent import AnomalyDetectionAgent

                df = DataService.get_dataset_dataframe(record.dataset_id, db=db, user_id=user_id)
                det_payload = AnalyticsService.run_deterministic_analysis(
                    df=df,
                    dataset_id=record.dataset_id,
                    dataset_name=record.dataset_name,
                )
                trend_facts = TrendAnalysisAgent()._calculate_deterministic_trends(det_payload, df=df)
                regenerated_anomaly_result = AnomalyDetectionAgent().generate_fallback(det_payload)
            except HTTPException as he:
                if he.status_code == status.HTTP_403_FORBIDDEN:
                    raise
            except Exception:
                det_payload = None

        # Neither saved results nor original dataset file are available
        if det_payload is None and not has_saved_results:
            return None

        saved_cat_breakdown: List[SegmentBreakdown] = []
        for item in saved_charts.get("category_breakdown", []) or []:
            try:
                saved_cat_breakdown.append(SegmentBreakdown.model_validate(item))
            except Exception:
                pass

        saved_reg_breakdown: List[SegmentBreakdown] = []
        for item in saved_charts.get("region_breakdown", []) or []:
            try:
                saved_reg_breakdown.append(SegmentBreakdown.model_validate(item))
            except Exception:
                pass

        saved_outliers: List[StatisticalOutlier] = []
        for item in saved_charts.get("outliers", []) or []:
            try:
                saved_outliers.append(StatisticalOutlier.model_validate(item))
            except Exception:
                pass

        saved_trends: List[PeriodTrendPoint] = []
        for item in saved_charts.get("monthly_trends", []) or []:
            try:
                saved_trends.append(PeriodTrendPoint.model_validate(item))
            except Exception:
                pass

        saved_anomaly_insights: List[ContextualizedAnomaly] = []
        for item in saved_charts.get("anomaly_insights", []) or []:
            try:
                saved_anomaly_insights.append(ContextualizedAnomaly.model_validate(item))
            except Exception:
                pass

        if det_payload is None:
            det_payload = DeterministicAnalysisPayload(
                dataset_id=record.dataset_id or "",
                dataset_name=record.dataset_name,
                row_count=record.row_count or 0,
                column_count=record.column_count or 0,
                quality_report=DataQualityReport(
                    overall_score=quality_score,
                    grade="A" if quality_score >= 90 else ("B" if quality_score >= 75 else "C"),
                    total_rows=record.row_count or 0,
                    total_columns=record.column_count or 0,
                    total_cells=(record.row_count or 0) * (record.column_count or 0),
                    missing_cells=0,
                    missing_percentage=0.0,
                    duplicate_rows=0,
                    duplicate_percentage=0.0,
                    columns_with_missing_values=[],
                    cleanliness_factors={"completeness": quality_score, "uniqueness": 100.0, "consistency": 100.0},
                    quality_summary=f"Persisted quality score: {quality_score:.1f}%.",
                ),
                column_mapping=ColumnSemanticMapping(),
                numeric_stats=[],
                categorical_stats=[],
                kpis=BusinessKPIs(
                    has_revenue=k_raw.get("total_revenue") is not None,
                    total_revenue=k_raw.get("total_revenue"),
                    has_profit=k_raw.get("total_profit") is not None,
                    total_profit=k_raw.get("total_profit"),
                    has_cost=False,
                    total_cost=None,
                    profit_margin_pct=k_raw.get("profit_margin_pct"),
                    total_transactions=int(k_raw.get("total_transactions") or record.row_count or 0),
                    avg_transaction_value=k_raw.get("avg_transaction_value"),
                ),
                category_breakdown=saved_cat_breakdown,
                region_breakdown=saved_reg_breakdown,
                correlations=[],
                outliers=saved_outliers,
                computed_at=created_iso,
            )

        recs_parsed: List[StrategicRecommendation] = []
        for idx, r in enumerate(recs_raw, start=1):
            try:
                recs_parsed.append(StrategicRecommendation.model_validate(r))
            except Exception:
                pass

        meta_stub = AgentExecutionMeta(
            agent_name="Persisted History Cache",
            status="completed",
            execution_time_seconds=0.0,
            model_used="persisted-database-snapshot",
            fallback_used=False,
            timestamp=completed_iso,
        )

        return MultiAgentAnalysisState(
            analysis_id=record.id,
            dataset_id=record.dataset_id or "",
            dataset_name=record.dataset_name,
            status=record.analysis_status or "completed",
            started_at=created_iso,
            completed_at=completed_iso,
            total_execution_time_seconds=record.execution_time_seconds or 0.0,
            steps={
                "profiling": AgentStepStatus(agent_name="Data Profiling Agent", status="completed"),
                "analyst": AgentStepStatus(agent_name="Business Analyst Agent", status="completed"),
                "trend": AgentStepStatus(agent_name="Trend Analysis Agent", status="completed"),
                "anomaly": AgentStepStatus(agent_name="Anomaly Detection Agent", status="completed"),
                "strategy": AgentStepStatus(agent_name="Business Strategy Agent", status="completed"),
                "report": AgentStepStatus(agent_name="Report Generation Agent", status="completed"),
            },
            deterministic_payload=det_payload,
            profiling_result=ProfilingAgentResult(
                meta=meta_stub,
                inferred_domain=insights.get("domain", "Commercial"),
                dataset_structure_summary=f"{record.row_count or 0} rows × {record.column_count or 0} columns.",
                data_quality_assessment=f"Overall Score: {quality_score:.1f}%.",
                potential_business_metrics=[],
                suggested_analysis_methods=[],
            ),
            analyst_result=BusinessAnalystResult(
                meta=meta_stub,
                executive_kpi_summary=record.summary or "Persisted business analysis summary.",
                top_revenue_drivers=insights.get("top_revenue_drivers", []),
            ),
            trend_result=(
                TrendAgentResult(
                    meta=meta_stub,
                    temporal_coverage=trend_facts.get("coverage", "Historical date range"),
                    has_temporal_data=True,
                    overall_trajectory=trend_facts.get("trajectory", insights.get("trajectory", "Stable")),
                    trajectory_slope=trend_facts.get("slope"),
                    monthly_trends=trend_facts.get("points", []),
                    growth_periods=trend_facts.get("growth_periods", []),
                    decline_periods=trend_facts.get("decline_periods", []),
                    seasonality_detected=trend_facts.get("seasonality_detected", False),
                    seasonality_notes=trend_facts.get("seasonality_notes", ""),
                )
                if trend_facts.get("has_temporal_data")
                else TrendAgentResult(
                    meta=meta_stub,
                    temporal_coverage=saved_charts.get("temporal_coverage") or "Historical snapshot",
                    has_temporal_data=bool(saved_trends) or bool(saved_charts.get("has_temporal_data")),
                    overall_trajectory=saved_charts.get("overall_trajectory") or insights.get("trajectory", "Stable"),
                    monthly_trends=saved_trends,
                )
            ),
            anomaly_result=(
                regenerated_anomaly_result
                if regenerated_anomaly_result is not None
                else AnomalyAgentResult(
                    meta=meta_stub,
                    total_anomalies_flagged=max(
                        int(insights.get("anomalies_count") or 0),
                        len(det_payload.outliers) if det_payload else 0,
                    ),
                    high_impact_anomalies=saved_anomaly_insights,
                    systemic_risk_summary=f"{max(int(insights.get('anomalies_count') or 0), len(det_payload.outliers) if det_payload else 0)} anomaly records flagged in original run.",
                )
            ),
            strategy_result=StrategyAgentResult(
                meta=meta_stub,
                recommendations=recs_parsed,
                strategic_focus_summary=record.summary or "Saved strategic recommendations.",
            ),
            report_result=ReportAgentResult(
                meta=meta_stub,
                report_title=record.analysis_title or f"{record.dataset_name} Executive Report",
                generated_at=completed_iso,
                executive_brief=record.summary or "Saved executive briefing.",
                kpi_highlights=k_raw,
                strategic_takeaways=insights.get("top_revenue_drivers", []),
            ),
            errors=[],
        )

    @staticmethod
    def list_user_history(
        db: Session,
        user_id: str,
        search: Optional[str] = None,
        status_filter: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        sort: str = "newest",
        page: int = 1,
        page_size: int = 10,
    ) -> AnalysisHistoryListResponse:
        """
        List analyses belonging exclusively to the authenticated user with filtering and pagination.
        """
        query = db.query(AnalysisHistory).filter(AnalysisHistory.user_id == user_id)

        # Search by dataset name or title
        if search and search.strip():
            s = f"%{search.strip()}%"
            query = query.filter(
                (AnalysisHistory.dataset_name.ilike(s)) | (AnalysisHistory.analysis_title.ilike(s))
            )

        # Status filter
        if status_filter and status_filter.lower() not in ["all", ""]:
            query = query.filter(AnalysisHistory.analysis_status == status_filter.lower())

        # Date range filtering
        if date_from:
            try:
                dt_from = datetime.fromisoformat(date_from)
                query = query.filter(AnalysisHistory.created_at >= dt_from)
            except Exception:
                pass

        if date_to:
            try:
                dt_to = datetime.fromisoformat(date_to)
                query = query.filter(AnalysisHistory.created_at <= dt_to)
            except Exception:
                pass

        # Sorting
        if sort == "oldest":
            query = query.order_by(AnalysisHistory.created_at.asc())
        else:
            query = query.order_by(AnalysisHistory.created_at.desc())

        total_count = query.count()
        total_pages = max(1, math.ceil(total_count / page_size)) if total_count > 0 else 1

        offset = (page - 1) * page_size
        records = query.offset(offset).limit(page_size).all()

        items: List[AnalysisHistoryItemResponse] = []
        for r in records:
            rev, prof, margin = None, None, None
            if r.insights_json:
                try:
                    ij = json.loads(r.insights_json)
                    k = ij.get("kpi_summary", {})
                    rev = k.get("total_revenue")
                    prof = k.get("total_profit")
                    margin = k.get("profit_margin_pct")
                except Exception:
                    pass

            items.append(
                AnalysisHistoryItemResponse(
                    id=r.id,
                    analysis_id=r.id,
                    user_id=r.user_id,
                    dataset_id=r.dataset_id,
                    analysis_title=r.analysis_title,
                    dataset_name=r.dataset_name,
                    dataset_size=r.dataset_size or 0,
                    row_count=r.row_count or 0,
                    column_count=r.column_count or 0,
                    status=r.analysis_status,
                    summary=r.summary,
                    created_at=r.created_at.isoformat() if r.created_at else "",
                    completed_at=r.completed_at.isoformat() if r.completed_at else None,
                    execution_time_seconds=r.execution_time_seconds or 0.0,
                    total_revenue=rev,
                    total_profit=prof,
                    profit_margin_pct=margin,
                )
            )

        return AnalysisHistoryListResponse(
            items=items,
            total_count=total_count,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    @staticmethod
    def get_user_analysis(db: Session, user_id: str, analysis_id: str) -> AnalysisHistoryDetailResponse:
        """
        Retrieve single analysis record with verified user ownership.
        """
        record = db.query(AnalysisHistory).filter(AnalysisHistory.id == analysis_id).first()

        if not record:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Analysis '{analysis_id}' not found.",
            )

        if record.user_id and record.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this analysis record.",
            )

        insights = json.loads(record.insights_json) if record.insights_json else {}
        recs = json.loads(record.recommendations_json) if record.recommendations_json else []
        viz = json.loads(record.visualization_data_json) if record.visualization_data_json else {}

        k = insights.get("kpi_summary", {}) if isinstance(insights, dict) else {}

        # Check whether raw dataset file still exists on disk
        dataset_available = False
        if record.dataset_id:
            try:
                from backend.app.services.data_service import DataService
                _, ds_path = DataService._resolve_dataset_record_and_path(
                    record.dataset_id, db=db, user_id=user_id
                )
                dataset_available = bool(ds_path and ds_path.exists())
            except Exception:
                dataset_available = False

        has_full_state = isinstance(viz, dict) and "full_state" in viz
        has_saved_kpis = isinstance(k, dict) and (
            k.get("total_revenue") is not None or k.get("total_transactions") is not None
        )
        has_saved_recs = isinstance(recs, list) and len(recs) > 0
        results_available = bool(has_full_state or has_saved_kpis or has_saved_recs or dataset_available)

        return AnalysisHistoryDetailResponse(
            id=record.id,
            analysis_id=record.id,
            user_id=record.user_id,
            dataset_id=record.dataset_id,
            analysis_title=record.analysis_title,
            dataset_name=record.dataset_name,
            dataset_size=record.dataset_size or 0,
            row_count=record.row_count or 0,
            column_count=record.column_count or 0,
            status=record.analysis_status,
            summary=record.summary,
            created_at=record.created_at.isoformat() if record.created_at else "",
            completed_at=record.completed_at.isoformat() if record.completed_at else None,
            execution_time_seconds=record.execution_time_seconds or 0.0,
            total_revenue=k.get("total_revenue"),
            total_profit=k.get("total_profit"),
            profit_margin_pct=k.get("profit_margin_pct"),
            insights_json=insights,
            recommendations_json=recs,
            visualization_data_json=viz,
            report_download_url=f"/api/analysis/{record.id}/report",
            dataset_available=dataset_available,
            results_available=results_available,
        )

    @staticmethod
    def delete_user_analysis(db: Session, user_id: str, analysis_id: str) -> MessageResponse:
        """
        Delete analysis record after verifying ownership.
        """
        record = db.query(AnalysisHistory).filter(AnalysisHistory.id == analysis_id).first()

        if not record:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Analysis '{analysis_id}' not found.",
            )

        if record.user_id and record.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to delete this analysis record.",
            )

        db.delete(record)
        db.commit()

        logger.info(f"Analysis '{analysis_id}' deleted by user '{user_id}'")
        return MessageResponse(success=True, message=f"Analysis '{analysis_id}' successfully deleted.")
