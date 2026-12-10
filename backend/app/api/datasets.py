"""
Datasets REST API Endpoints.

Handles dataset uploading (CSV / Excel), column inspection,
tabular preview retrieval, listing, and deletion.
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from backend.app.api.deps import get_optional_current_user
from backend.app.database import get_db
from backend.app.models.user import User

from backend.app.schemas.dataset import (
    DatasetDeleteResponse,
    DatasetListItem,
    DatasetUploadResponse,
)
from backend.app.schemas.analysis import DeterministicAnalysisPayload
from backend.app.schemas.visualization import DatasetVisualizationsResponse
from backend.app.services.data_service import DataService
from backend.app.services.analysis_service import AnalyticsService
from backend.app.services.visualization_service import VisualizationService
from backend.app.utils.logging_config import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/datasets", tags=["Datasets"])


@router.post(
    "/upload",
    response_model=DatasetUploadResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and inspect a business dataset",
    description=(
        "Uploads a CSV or Excel dataset, validates its MIME type and size, "
        "streams it safely to temporary storage, classifies column types, "
        "and returns structural metadata with a 10-row tabular preview."
    ),
)
async def upload_dataset(
    file: UploadFile = File(..., description="CSV or Excel (.xlsx, .xls) data file"),
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Handle dataset file upload, security validation, and preview extraction.
    """
    user_id = user.id if user else None
    logger.info(f"Received dataset upload request: filename='{file.filename}' (User: {user_id})")
    response = await DataService.process_upload(file, user_id=user_id, db=db)
    return response


@router.get(
    "",
    response_model=List[DatasetListItem],
    summary="List all uploaded datasets",
    description="Returns metadata summaries for datasets owned by the authenticated user.",
)
async def list_datasets(
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Retrieve registered datasets for the current user.
    """
    user_id = user.id if user else None
    return DataService.list_datasets(db=db, user_id=user_id)


@router.get(
    "/{dataset_id}",
    response_model=DatasetUploadResponse,
    summary="Get dataset details and preview",
    description="Returns column metadata and sample rows for a specific dataset ID.",
)
async def get_dataset(
    dataset_id: str,
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Retrieve specific dataset metadata by UUID with ownership check.
    """
    user_id = user.id if user else None
    return DataService.get_dataset(dataset_id, db=db, user_id=user_id)


@router.get(
    "/{dataset_id}/profile",
    response_model=DeterministicAnalysisPayload,
    summary="Get deterministic analytical profile of dataset",
    description=(
        "Executes deterministic data profiling, quality scoring, KPI calculations, "
        "correlation matrix, and statistical anomaly detection (IQR, Z-Score, Isolation Forest)."
    ),
)
async def get_dataset_profile(
    dataset_id: str,
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Run and return full deterministic analysis for an uploaded dataset.
    """
    user_id = user.id if user else None
    dataset_meta = DataService.get_dataset(dataset_id, db=db, user_id=user_id)
    df = DataService.get_dataset_dataframe(dataset_id, db=db, user_id=user_id)
    payload = AnalyticsService.run_deterministic_analysis(
        df=df,
        dataset_id=dataset_id,
        dataset_name=dataset_meta.filename,
    )
    return payload


@router.get(
    "/{dataset_id}/visualizations",
    response_model=DatasetVisualizationsResponse,
    summary="Get dynamic business chart specifications",
    description="Generates verified Plotly.js and Chart.js visualization specifications.",
)
async def get_dataset_visualizations(
    dataset_id: str,
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Generate dynamic business chart configurations for an uploaded dataset.
    """
    user_id = user.id if user else None
    dataset_meta = DataService.get_dataset(dataset_id, db=db, user_id=user_id)
    df = DataService.get_dataset_dataframe(dataset_id, db=db, user_id=user_id)
    response = VisualizationService.generate_dataset_visualizations(
        df=df,
        dataset_id=dataset_id,
        dataset_name=dataset_meta.filename,
    )
    return response


@router.delete(
    "/{dataset_id}",
    response_model=DatasetDeleteResponse,
    summary="Delete an uploaded dataset",
    description="Permanently removes the uploaded file and its metadata from the server.",
)
async def delete_dataset(
    dataset_id: str,
    user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Delete a dataset from storage, cache, and database after ownership check.
    """
    user_id = user.id if user else None
    DataService.delete_dataset(dataset_id, db=db, user_id=user_id)
    return DatasetDeleteResponse(
        success=True,
        message=f"Dataset {dataset_id} successfully deleted.",
        dataset_id=dataset_id,
    )
