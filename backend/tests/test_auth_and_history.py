"""
Comprehensive Integration Tests for User Authentication, Account Security,
Personalized Analysis History, and Multi-Tenant Isolation.
"""

import io
import uuid
import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.utils.security import _FAILED_LOGIN_ATTEMPTS, reset_failed_login


@pytest.fixture(scope="module")
def client():
    """Module-scoped test client managing FastAPI lifespan."""
    with TestClient(app) as test_client:
        yield test_client


# --------------------------------------------------------------------------
# 1. User Registration Scenarios
# --------------------------------------------------------------------------

def test_user_registration_success(client):
    """Test successful user registration with valid details."""
    uid = str(uuid.uuid4())[:8]
    payload = {
        "full_name": f"Senior Analyst {uid}",
        "email": f"analyst_{uid}@enterprise.com",
        "password": "StrongPassword123!",
        "confirm_password": "StrongPassword123!",
    }
    resp = client.post("/api/auth/register", json=payload)
    assert resp.status_code == 201
    data = resp.json()
    assert "access_token" in data
    assert data["user"]["full_name"] == payload["full_name"]
    assert data["user"]["email"] == payload["email"].lower()
    assert data["user"]["is_guest"] is False


def test_user_registration_duplicate_email(client):
    """Test that registering an already registered email is rejected."""
    uid = str(uuid.uuid4())[:8]
    payload = {
        "full_name": f"Duplicate User {uid}",
        "email": f"dup_{uid}@enterprise.com",
        "password": "StrongPassword123!",
        "confirm_password": "StrongPassword123!",
    }
    first_resp = client.post("/api/auth/register", json=payload)
    assert first_resp.status_code == 201

    # Second registration with same email
    second_resp = client.post("/api/auth/register", json=payload)
    assert second_resp.status_code == 400
    assert "already exists" in second_resp.json()["detail"]


def test_user_registration_weak_password(client):
    """Test that registering with a short/weak password fails."""
    uid = str(uuid.uuid4())[:8]
    payload = {
        "full_name": f"Weak Pwd User {uid}",
        "email": f"weak_{uid}@enterprise.com",
        "password": "123",
        "confirm_password": "123",
    }
    resp = client.post("/api/auth/register", json=payload)
    assert resp.status_code in (400, 422)


def test_user_registration_mismatched_password(client):
    """Test that mismatched passwords fail validation."""
    uid = str(uuid.uuid4())[:8]
    payload = {
        "full_name": f"Mismatch User {uid}",
        "email": f"mismatch_{uid}@enterprise.com",
        "password": "StrongPassword123!",
        "confirm_password": "DifferentPassword456!",
    }
    resp = client.post("/api/auth/register", json=payload)
    assert resp.status_code in (400, 422)


# --------------------------------------------------------------------------
# 2. Login, Brute-Force Rate Limiting & Guest Mode
# --------------------------------------------------------------------------

def test_login_success_and_guest_mode(client):
    """Verify login authentication and instant guest demo session issuance."""
    uid = str(uuid.uuid4())[:8]
    email = f"login_test_{uid}@enterprise.com"
    pwd = "ValidPassword123!"

    # Register
    reg_resp = client.post(
        "/api/auth/register",
        json={"full_name": "Login Tester", "email": email, "password": pwd},
    )
    assert reg_resp.status_code == 201

    # Login
    login_resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": pwd},
    )
    assert login_resp.status_code == 200
    assert "access_token" in login_resp.json()

    # Guest session creation
    guest_resp = client.post("/api/auth/guest")
    assert guest_resp.status_code == 201
    guest_data = guest_resp.json()
    assert guest_data["user"]["is_guest"] is True


def test_login_invalid_credentials_and_rate_limit(client):
    """Verify invalid credentials return 401 and consecutive failures trigger rate limit lockout."""
    uid = str(uuid.uuid4())[:8]
    email = f"brute_{uid}@enterprise.com"
    pwd = "CorrectPassword123!"

    client.post(
        "/api/auth/register",
        json={"full_name": "Brute Tester", "email": email, "password": pwd},
    )

    # Clean in-memory tracker for this test email and testclient
    reset_failed_login(email.lower())
    reset_failed_login("testclient")

    # 4 bad attempts
    for _ in range(4):
        bad_resp = client.post(
            "/api/auth/login",
            json={"email": email, "password": "WrongPassword!"},
        )
        assert bad_resp.status_code == 401

    # 5th bad attempt
    fifth_resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": "WrongPassword!"},
    )
    assert fifth_resp.status_code == 401

    # 6th attempt should be blocked by rate limiting (429 Too Many Requests)
    locked_resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": pwd},
    )
    assert locked_resp.status_code == 429
    assert "locked" in locked_resp.json()["detail"].lower()

    # Clean up tracker
    reset_failed_login(email.lower())
    reset_failed_login("testclient")


# --------------------------------------------------------------------------
# 3. Password Reset Lifecycle
# --------------------------------------------------------------------------

def test_password_reset_lifecycle(client):
    """Test full password reset flow: request -> verify -> reset -> token reuse block."""
    uid = str(uuid.uuid4())[:8]
    email = f"reset_{uid}@enterprise.com"
    old_pwd = "OriginalPassword123!"
    new_pwd = "BrandNewPassword456!"

    # Register
    client.post(
        "/api/auth/register",
        json={"full_name": "Reset Tester", "email": email, "password": old_pwd},
    )

    # Request reset
    req_resp = client.post("/api/auth/forgot-password", json={"email": email})
    assert req_resp.status_code == 200
    req_data = req_resp.json()
    assert req_data["success"] is True

    # Extract dev token
    assert req_data["detail"] is not None and "Development reset token:" in req_data["detail"]
    token = req_data["detail"].split("Development reset token:")[1].strip()

    # Attempt reset with invalid token
    bad_reset = client.post(
        "/api/auth/reset-password",
        json={"token": "invalid_token_12345", "new_password": new_pwd, "confirm_password": new_pwd},
    )
    assert bad_reset.status_code == 400

    # Successful reset with valid token
    good_reset = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": new_pwd, "confirm_password": new_pwd},
    )
    assert good_reset.status_code == 200
    assert good_reset.json()["success"] is True

    # Attempt to reuse the same token (Must be blocked)
    reuse_resp = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": "ThirdPassword789!", "confirm_password": "ThirdPassword789!"},
    )
    assert reuse_resp.status_code == 400

    # Verify login with new password works
    login_new = client.post(
        "/api/auth/login",
        json={"email": email, "password": new_pwd},
    )
    assert login_new.status_code == 200


# --------------------------------------------------------------------------
# 4. User Profile & Account Management
# --------------------------------------------------------------------------

def test_user_profile_and_account_management(client):
    """Verify profile updating, password change, and permanent account deletion."""
    uid = str(uuid.uuid4())[:8]
    email = f"profile_{uid}@enterprise.com"
    pwd = "CurrentPassword123!"

    reg = client.post(
        "/api/auth/register",
        json={"full_name": "Initial Name", "email": email, "password": pwd},
    ).json()
    token = reg["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Update Full Name
    update_resp = client.put(
        "/api/users/me",
        json={"full_name": "Updated Full Name"},
        headers=headers,
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["full_name"] == "Updated Full Name"

    # 2. Change Password
    new_pwd = "ChangedPassword999!"
    change_resp = client.put(
        "/api/users/change-password",
        json={
            "current_password": pwd,
            "new_password": new_pwd,
            "confirm_password": new_pwd,
        },
        headers=headers,
    )
    assert change_resp.status_code == 200
    assert change_resp.json()["success"] is True

    # 3. Delete Account with wrong password
    bad_delete = client.request(
        "DELETE",
        "/api/users/me",
        json={"password": "WrongPassword!"},
        headers=headers,
    )
    assert bad_delete.status_code == 400

    # 4. Delete Account with correct new password
    good_delete = client.request(
        "DELETE",
        "/api/users/me",
        json={"password": new_pwd},
        headers=headers,
    )
    assert good_delete.status_code == 200
    assert good_delete.json()["success"] is True

    # 5. Subsequent access should be unauthorized / not found
    after_me = client.get("/api/auth/me", headers=headers)
    assert after_me.status_code in (401, 404)


# --------------------------------------------------------------------------
# 5. Multi-Tenant Personalized Analysis History & Isolation
# --------------------------------------------------------------------------

def test_personalized_history_and_cross_user_isolation(client):
    """
    Crucial Test:
    User A uploads dataset and runs analysis -> session saved in User A's history.
    User B registers and checks history -> empty history.
    User B attempts to view or delete User A's analysis -> 403 Forbidden!
    """
    uid_a = str(uuid.uuid4())[:8]
    uid_b = str(uuid.uuid4())[:8]

    # User A setup
    user_a_email = f"user_a_{uid_a}@enterprise.com"
    pwd_a = "UserAPassword123!"
    reg_a = client.post(
        "/api/auth/register",
        json={"full_name": "User Alpha", "email": user_a_email, "password": pwd_a},
    ).json()
    token_a = reg_a["access_token"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # User B setup
    user_b_email = f"user_b_{uid_b}@enterprise.com"
    pwd_b = "UserBPassword123!"
    reg_b = client.post(
        "/api/auth/register",
        json={"full_name": "User Beta", "email": user_b_email, "password": pwd_b},
    ).json()
    token_b = reg_b["access_token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # User A uploads a dataset
    csv_content = (
        "Date,Region,Product,Revenue,Cost\n"
        "2026-01-01,North,Widget,1000,600\n"
        "2026-01-02,South,Widget,1500,800\n"
        "2026-01-03,East,Gadget,2000,1100\n"
        "2026-01-04,West,Gadget,2500,1200\n"
    )
    upload_resp = client.post(
        "/api/datasets/upload",
        files={"file": ("alpha_sales.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")},
        headers=headers_a,
    )
    assert upload_resp.status_code == 201
    dataset_id = upload_resp.json()["dataset_id"]

    # User A runs analysis
    analysis_resp = client.post(
        f"/api/analysis/{dataset_id}/run",
        headers=headers_a,
    )
    assert analysis_resp.status_code == 200
    analysis_id = analysis_resp.json()["analysis_id"]

    # User A queries their history
    history_a = client.get("/api/history", headers=headers_a)
    assert history_a.status_code == 200
    data_a = history_a.json()
    assert data_a["total_count"] >= 1
    found = any(item["analysis_id"] == analysis_id for item in data_a["items"])
    assert found is True

    # User B queries their history -> must NOT contain User A's analysis!
    history_b = client.get("/api/history", headers=headers_b)
    assert history_b.status_code == 200
    data_b = history_b.json()
    assert data_b["total_count"] == 0
    assert len(data_b["items"]) == 0

    # User B attempts to access User A's analysis detail -> 403 Forbidden
    detail_b = client.get(f"/api/history/{analysis_id}", headers=headers_b)
    assert detail_b.status_code == 403

    # User B attempts to delete User A's analysis -> 403 Forbidden
    delete_b = client.delete(f"/api/history/{analysis_id}", headers=headers_b)
    assert delete_b.status_code == 403

    # User A can access detail and delete their own analysis
    detail_a = client.get(f"/api/history/{analysis_id}", headers=headers_a)
    assert detail_a.status_code == 200
    assert detail_a.json()["analysis_id"] == analysis_id

    delete_a = client.delete(f"/api/history/{analysis_id}", headers=headers_a)
    assert delete_a.status_code == 200
    assert delete_a.json()["success"] is True

    # After deletion, User A's history is empty again
    history_after = client.get("/api/history", headers=headers_a).json()
    assert any(item["analysis_id"] == analysis_id for item in history_after["items"]) is False


def test_logout_clears_session_cookie_and_preserves_account():
    """
    Verify logout endpoint clears the HttpOnly session cookie,
    subsequent cookie-based requests are rejected with 401,
    and user account remains intact for re-login.
    """
    uid = str(uuid.uuid4())[:8]
    email = f"logout_test_{uid}@enterprise.com"
    pwd = "LogoutPassword123!"

    with TestClient(app) as cookie_client:
        reg = cookie_client.post(
            "/api/auth/register",
            json={"full_name": "Logout Tester", "email": email, "password": pwd},
        )
        assert reg.status_code == 201
        assert cookie_client.cookies.get("access_token") is not None

        # Protected endpoint succeeds via session cookie
        me_before = cookie_client.get("/api/auth/me")
        assert me_before.status_code == 200
        assert me_before.json()["email"] == email

        # Call logout endpoint
        logout_resp = cookie_client.post("/api/auth/logout")
        assert logout_resp.status_code == 200
        assert logout_resp.json()["success"] is True

        # Cookie is cleared so protected endpoints return 401
        me_after = cookie_client.get("/api/auth/me")
        assert me_after.status_code == 401

        hist_after = cookie_client.get("/api/history")
        assert hist_after.status_code == 401

        # Account was NOT deleted: user can sign back in
        relogin = cookie_client.post(
            "/api/auth/login",
            json={"email": email, "password": pwd},
        )
        assert relogin.status_code == 200
        assert relogin.json()["user"]["email"] == email


def test_history_restoration_and_dataset_isolation_after_cache_clear(client):
    """
    Verify that after clearing in-memory registries (simulating server restart):
    - User A can still list datasets, load dataset profile/analytics, retrieve full
      historical analysis results, and download the PDF report.
    - User B receives 403 Forbidden on User A's dataset and analysis results.
    """
    from backend.app.orchestration.orchestrator import _ANALYSIS_REGISTRY
    from backend.app.services.data_service import _DATASET_REGISTRY

    uid_a = str(uuid.uuid4())[:8]
    uid_b = str(uuid.uuid4())[:8]

    reg_a = client.post(
        "/api/auth/register",
        json={"full_name": "Persist Alpha", "email": f"pa_{uid_a}@enterprise.com", "password": "Password123!"},
    ).json()
    headers_a = {"Authorization": f"Bearer {reg_a['access_token']}"}

    reg_b = client.post(
        "/api/auth/register",
        json={"full_name": "Persist Beta", "email": f"pb_{uid_b}@enterprise.com", "password": "Password123!"},
    ).json()
    headers_b = {"Authorization": f"Bearer {reg_b['access_token']}"}

    csv_content = (
        "Date,Region,Product,Revenue,Cost\n"
        "2026-01-10,North,Alpha,2000,900\n"
        "2026-02-12,South,Beta,3500,1400\n"
        "2026-03-15,East,Gamma,4200,1900\n"
    )
    up = client.post(
        "/api/datasets/upload",
        files={"file": ("persist_sales.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")},
        headers=headers_a,
    )
    assert up.status_code == 201
    dataset_id = up.json()["dataset_id"]

    run = client.post(f"/api/analysis/{dataset_id}/run", headers=headers_a)
    assert run.status_code == 200
    analysis_id = run.json()["analysis_id"]

    # Simulate server restart by clearing both in-memory registries
    _ANALYSIS_REGISTRY.clear()
    _DATASET_REGISTRY.clear()

    # User A's datasets list & profile recover cleanly from DB/disk
    ds_list_a = client.get("/api/datasets", headers=headers_a)
    assert ds_list_a.status_code == 200
    assert any(d["dataset_id"] == dataset_id for d in ds_list_a.json())

    prof_a = client.get(f"/api/datasets/{dataset_id}/profile", headers=headers_a)
    assert prof_a.status_code == 200
    assert prof_a.json()["kpis"]["total_revenue"] == 9700.0

    # User A's full analysis results & PDF report recover cleanly from DB
    res_a = client.get(f"/api/analysis/{analysis_id}/results", headers=headers_a)
    assert res_a.status_code == 200
    assert res_a.json()["analysis_id"] == analysis_id
    assert res_a.json()["dataset_id"] == dataset_id

    pdf_a = client.get(f"/api/analysis/{analysis_id}/report", headers=headers_a)
    assert pdf_a.status_code == 200
    assert pdf_a.headers["content-type"] == "application/pdf"

    # User B must NOT see User A's datasets or access User A's dataset/analysis/report
    ds_list_b = client.get("/api/datasets", headers=headers_b)
    assert ds_list_b.status_code == 200
    assert not any(d["dataset_id"] == dataset_id for d in ds_list_b.json())

    assert client.get(f"/api/datasets/{dataset_id}/profile", headers=headers_b).status_code == 403
    assert client.get(f"/api/analysis/{analysis_id}/results", headers=headers_b).status_code == 403
    assert client.get(f"/api/analysis/{analysis_id}/report", headers=headers_b).status_code == 403


def test_historical_workflow_dataset_deletion_and_missing_results(client):
    """
    Verify all historical recovery edge cases:
    1. Deleting the dataset does NOT delete saved historical analysis results;
       /api/history/{id} reports dataset_available=False, results_available=True,
       and /api/analysis/{id}/results still returns the saved results.
    2. An analysis with empty saved results regenerates safely if dataset exists.
    3. An analysis with neither saved results nor dataset file reports
       dataset_available=False, results_available=False, and /results returns 404.
    """
    from backend.app.database import SessionLocal
    from backend.app.models.analysis_history import AnalysisHistory
    from backend.app.orchestration.orchestrator import _ANALYSIS_REGISTRY

    uid = str(uuid.uuid4())[:8]
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "History Edge Tester",
            "email": f"hedge_{uid}@enterprise.com",
            "password": "Password123!",
        },
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}
    user_id = reg["user"]["id"]

    # 1. Upload dataset and run analysis (Workflow A)
    csv_content = (
        "Date,Region,Product,Revenue,Cost\n"
        "2026-04-01,North,Widget,4000,1800\n"
        "2026-04-02,South,Gadget,6000,2400\n"
    )
    up = client.post(
        "/api/datasets/upload",
        files={"file": ("edge_sales.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")},
        headers=headers,
    )
    assert up.status_code == 201
    dataset_id = up.json()["dataset_id"]

    run = client.post(f"/api/analysis/{dataset_id}/run", headers=headers)
    assert run.status_code == 200
    analysis_id = run.json()["analysis_id"]

    # Detail before dataset deletion: both dataset and results are available
    detail_before = client.get(f"/api/history/{analysis_id}", headers=headers)
    assert detail_before.status_code == 200
    assert detail_before.json()["dataset_available"] is True
    assert detail_before.json()["results_available"] is True

    # 2. Delete the dataset -> historical analysis MUST remain intact
    del_ds = client.delete(f"/api/datasets/{dataset_id}", headers=headers)
    assert del_ds.status_code == 200

    # Clear memory caches to ensure DB recovery path is exercised
    _ANALYSIS_REGISTRY.pop(analysis_id, None)

    detail_after_del = client.get(f"/api/history/{analysis_id}", headers=headers)
    assert detail_after_del.status_code == 200
    d_json = detail_after_del.json()
    assert d_json["dataset_available"] is False
    assert d_json["results_available"] is True
    assert d_json["total_revenue"] == 10000.0

    # Saved multi-agent results & PDF still load without re-uploading dataset
    res_after_del = client.get(f"/api/analysis/{analysis_id}/results", headers=headers)
    assert res_after_del.status_code == 200
    assert res_after_del.json()["deterministic_payload"]["kpis"]["total_revenue"] == 10000.0

    # 3. Upload a second dataset, insert a legacy analysis with NO saved results, verify regeneration
    up2 = client.post(
        "/api/datasets/upload",
        files={"file": ("regen_sales.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")},
        headers=headers,
    )
    assert up2.status_code == 201
    dataset_id_2 = up2.json()["dataset_id"]
    regen_id = str(uuid.uuid4())

    db = SessionLocal()
    try:
        db.add(
            AnalysisHistory(
                id=regen_id,
                user_id=user_id,
                dataset_id=dataset_id_2,
                analysis_title="Legacy No-JSON Analysis",
                dataset_name="regen_sales.csv",
                row_count=2,
                column_count=5,
                analysis_status="completed",
                summary=None,
                insights_json=None,
                recommendations_json=None,
                visualization_data_json="{}",
            )
        )
        # 4. Also create an orphan analysis with neither saved results nor dataset
        orphan_id = str(uuid.uuid4())
        db.add(
            AnalysisHistory(
                id=orphan_id,
                user_id=user_id,
                dataset_id=None,
                analysis_title="Orphan Empty Analysis",
                dataset_name="missing.csv",
                row_count=0,
                column_count=0,
                analysis_status="completed",
                summary=None,
                insights_json=None,
                recommendations_json=None,
                visualization_data_json="{}",
            )
        )
        db.commit()
    finally:
        db.close()

    regen_detail = client.get(f"/api/history/{regen_id}", headers=headers)
    assert regen_detail.status_code == 200
    assert regen_detail.json()["dataset_available"] is True
    assert regen_detail.json()["results_available"] is True

    regen_res = client.get(f"/api/analysis/{regen_id}/results", headers=headers)
    assert regen_res.status_code == 200
    assert regen_res.json()["deterministic_payload"]["kpis"]["total_revenue"] == 10000.0

    orphan_detail = client.get(f"/api/history/{orphan_id}", headers=headers)
    assert orphan_detail.status_code == 200
    assert orphan_detail.json()["dataset_available"] is False
    assert orphan_detail.json()["results_available"] is False

    orphan_res = client.get(f"/api/analysis/{orphan_id}/results", headers=headers)
    assert orphan_res.status_code == 404


def test_historical_charts_restoration_and_regeneration(client):
    """
    Verify that Monthly Trends, Category Breakdown, Regional Breakdown, and Outliers
    are persisted in history, restored after cache clear and dataset deletion, and
    regenerated cleanly for legacy DB rows lacking full_state.
    """
    import json
    import pandas as pd
    from backend.app.config import BASE_DIR
    from backend.app.database import SessionLocal
    from backend.app.models.analysis_history import AnalysisHistory
    from backend.app.orchestration.orchestrator import _ANALYSIS_REGISTRY
    from backend.app.services.data_service import _DATASET_REGISTRY

    sample_path = BASE_DIR / "data" / "sample_sales.csv"
    sample_bytes = sample_path.read_bytes()
    df_sample = pd.read_csv(sample_path)

    expected_rev_by_cat = df_sample.groupby("Category")["Sales"].sum().round(2).to_dict()
    expected_rev_by_reg = df_sample.groupby("Region")["Sales"].sum().round(2).to_dict()
    expected_months = sorted(pd.to_datetime(df_sample["Date"]).dt.to_period("M").astype(str).unique().tolist())

    uid = str(uuid.uuid4())[:8]
    reg = client.post(
        "/api/auth/register",
        json={"full_name": "Chart Auditor", "email": f"charts_{uid}@enterprise.com", "password": "Password123!"},
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}
    user_id = reg["user"]["id"]

    # 1. Upload sample_sales.csv & run analysis
    up = client.post(
        "/api/datasets/upload",
        files={"file": ("sample_sales.csv", io.BytesIO(sample_bytes), "text/csv")},
        headers=headers,
    )
    assert up.status_code == 201
    dataset_id = up.json()["dataset_id"]

    run = client.post(f"/api/analysis/{dataset_id}/run", headers=headers)
    assert run.status_code == 200
    analysis_id = run.json()["analysis_id"]

    # Delete dataset file + clear registries -> verify ALL 4 dashboard visuals restore from persisted snapshot
    assert client.delete(f"/api/datasets/{dataset_id}", headers=headers).status_code == 200
    _ANALYSIS_REGISTRY.clear()
    _DATASET_REGISTRY.clear()

    res = client.get(f"/api/analysis/{analysis_id}/results", headers=headers)
    assert res.status_code == 200
    body = res.json()

    det = body["deterministic_payload"]
    trend = body["trend_result"]

    assert round(det["kpis"]["total_revenue"], 2) == 76349.93
    assert round(det["kpis"]["total_profit"], 2) == 19984.93
    assert len(det["category_breakdown"]) == len(expected_rev_by_cat)
    for item in det["category_breakdown"]:
        assert round(item["revenue"], 2) == expected_rev_by_cat[item["segment"]]

    assert len(det["region_breakdown"]) == len(expected_rev_by_reg)
    for item in det["region_breakdown"]:
        assert round(item["revenue"], 2) == expected_rev_by_reg[item["segment"]]

    assert len(det["outliers"]) > 0
    assert trend["has_temporal_data"] is True
    assert [m["period"] for m in trend["monthly_trends"]] == expected_months

    # Verify visualization_data_json saved explicit charts summary alongside full_state
    db = SessionLocal()
    try:
        saved_row = db.query(AnalysisHistory).filter(AnalysisHistory.id == analysis_id).first()
        viz_json = json.loads(saved_row.visualization_data_json)
        assert "charts" in viz_json
        assert len(viz_json["charts"]["monthly_trends"]) == len(expected_months)
        assert len(viz_json["charts"]["category_breakdown"]) == len(expected_rev_by_cat)
        assert len(viz_json["charts"]["region_breakdown"]) == len(expected_rev_by_reg)
        assert len(viz_json["charts"]["outliers"]) > 0
    finally:
        db.close()

    # 2. Upload dataset again and test legacy DB row (visualization_data_json == "{}") regenerates ALL charts + trends
    up2 = client.post(
        "/api/datasets/upload",
        files={"file": ("legacy_sales.csv", io.BytesIO(sample_bytes), "text/csv")},
        headers=headers,
    )
    assert up2.status_code == 201
    dataset_id_2 = up2.json()["dataset_id"]
    legacy_id = str(uuid.uuid4())

    db = SessionLocal()
    try:
        db.add(
            AnalysisHistory(
                id=legacy_id,
                user_id=user_id,
                dataset_id=dataset_id_2,
                analysis_title="Legacy Dashboard Snapshot",
                dataset_name="legacy_sales.csv",
                row_count=60,
                column_count=13,
                analysis_status="completed",
                summary="Legacy summary",
                insights_json=json.dumps({"kpi_summary": {"total_revenue": 76349.93, "total_profit": 19984.93}}),
                recommendations_json="[]",
                visualization_data_json="{}",
            )
        )
        db.commit()
    finally:
        db.close()

    legacy_res = client.get(f"/api/analysis/{legacy_id}/results", headers=headers)
    assert legacy_res.status_code == 200
    l_body = legacy_res.json()
    assert len(l_body["deterministic_payload"]["category_breakdown"]) == len(expected_rev_by_cat)
    assert len(l_body["deterministic_payload"]["region_breakdown"]) == len(expected_rev_by_reg)
    assert len(l_body["deterministic_payload"]["outliers"]) > 0
    assert l_body["trend_result"]["has_temporal_data"] is True
    assert [m["period"] for m in l_body["trend_result"]["monthly_trends"]] == expected_months

    # 3. Legacy snapshot with "charts" only (no "full_state") & deleted dataset still restores all charts
    charts_only_id = str(uuid.uuid4())
    db = SessionLocal()
    try:
        db.add(
            AnalysisHistory(
                id=charts_only_id,
                user_id=user_id,
                dataset_id=None,
                analysis_title="Charts-Only Legacy Snapshot",
                dataset_name="expired_sales.csv",
                row_count=60,
                column_count=13,
                analysis_status="completed",
                summary="Charts snapshot",
                insights_json=json.dumps({
                    "kpi_summary": {"total_revenue": 76349.93, "total_profit": 19984.93, "total_transactions": 60},
                    "anomalies_count": len(det["outliers"]),
                }),
                recommendations_json="[]",
                visualization_data_json=json.dumps({"charts": viz_json["charts"]}),
            )
        )
        db.commit()
    finally:
        db.close()

    charts_res = client.get(f"/api/analysis/{charts_only_id}/results", headers=headers)
    assert charts_res.status_code == 200
    c_body = charts_res.json()
    assert len(c_body["deterministic_payload"]["category_breakdown"]) == len(expected_rev_by_cat)
    assert len(c_body["deterministic_payload"]["region_breakdown"]) == len(expected_rev_by_reg)
    assert len(c_body["deterministic_payload"]["outliers"]) > 0
    assert c_body["trend_result"]["has_temporal_data"] is True
    assert [m["period"] for m in c_body["trend_result"]["monthly_trends"]] == expected_months




