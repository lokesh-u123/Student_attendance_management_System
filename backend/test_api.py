import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_attendance.db"
    monkeypatch.setenv("ATTENDANCE_DB_PATH", str(db_file))

    from main import app

    with TestClient(app) as test_client:
        yield test_client


def test_health_and_swagger_docs(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}

    docs_res = client.get("/docs")
    assert docs_res.status_code == 200


def test_cors_headers_present(client: TestClient):
    res = client.get("/api/health", headers={"Origin": "http://localhost:5500"})
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") == "*"


def test_student_crud_and_validation(client: TestClient):
    # Create student with normalization
    create_res = client.post(
        "/api/students",
        json={
            "name": "  Aarav   Sharma ",
            "usn": " 1ms22cs001 ",
            "department": "Computer Science",
            "semester": 5,
        },
    )
    assert create_res.status_code == 201
    student = create_res.json()
    assert student["name"] == "Aarav Sharma"
    assert student["usn"] == "1MS22CS001"
    assert student["semester"] == 5

    # Duplicate USN rejected with 409
    dup_res = client.post(
        "/api/students",
        json={
            "name": "Another Student",
            "usn": "1MS22CS001",
            "department": "Computer Science",
            "semester": 5,
        },
    )
    assert dup_res.status_code == 409

    # Invalid semester rejected with 422
    bad_sem = client.post(
        "/api/students",
        json={
            "name": "Bad Sem",
            "usn": "1MS22CS002",
            "department": "Computer Science",
            "semester": 12,
        },
    )
    assert bad_sem.status_code == 422

    # List students
    list_res = client.get("/api/students")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Delete student
    del_res = client.delete(f"/api/students/{student['id']}")
    assert del_res.status_code == 200
    assert client.get("/api/students").json() == []

    # Delete missing student returns 404
    del_missing = client.delete(f"/api/students/{student['id']}")
    assert del_missing.status_code == 404


def test_attendance_marking_history_filter_and_percentages(client: TestClient):
    s1 = client.post(
        "/api/students",
        json={"name": "Diya Nair", "usn": "1MS22CS010", "department": "CSE", "semester": 4},
    ).json()
    s2 = client.post(
        "/api/students",
        json={"name": "Rohan Verma", "usn": "1MS22CS011", "department": "CSE", "semester": 4},
    ).json()

    # Mark Day 1
    save_day1 = client.post(
        "/api/attendance",
        json={
            "date": "2026-12-01",
            "records": [
                {"student_id": s1["id"], "status": "Present"},
                {"student_id": s2["id"], "status": "Absent"},
            ],
        },
    )
    assert save_day1.status_code == 200
    assert save_day1.json()["saved_count"] == 2

    # Mark Day 2 and then update Day 2 (upsert behavior)
    client.post(
        "/api/attendance",
        json={
            "date": "2026-12-02",
            "records": [
                {"student_id": s1["id"], "status": "Absent"},
                {"student_id": s2["id"], "status": "Absent"},
            ],
        },
    )
    client.post(
        "/api/attendance",
        json={
            "date": "2026-12-02",
            "records": [
                {"student_id": s1["id"], "status": "Present"},
                {"student_id": s2["id"], "status": "Present"},
            ],
        },
    )

    # Filter history by date
    day1_records = client.get("/api/attendance", params={"date": "2026-12-01"}).json()
    assert len(day1_records) == 2
    assert day1_records[0]["usn"] == "1MS22CS010"
    assert day1_records[0]["status"] == "Present"
    assert day1_records[1]["status"] == "Absent"

    # Full history
    all_records = client.get("/api/attendance").json()
    assert len(all_records) == 4

    # Individual summary percentages
    summary = client.get("/api/attendance/summary").json()
    by_id = {item["student_id"]: item for item in summary}
    assert by_id[s1["id"]]["total_classes"] == 2
    assert by_id[s1["id"]]["present_count"] == 2
    assert by_id[s1["id"]]["attendance_percentage"] == 100.0
    assert by_id[s2["id"]]["total_classes"] == 2
    assert by_id[s2["id"]]["present_count"] == 1
    assert by_id[s2["id"]]["absent_count"] == 1
    assert by_id[s2["id"]]["attendance_percentage"] == 50.0

    # Dashboard for 2026-12-01
    dash = client.get("/api/dashboard", params={"date": "2026-12-01"}).json()
    assert dash["total_students"] == 2
    assert dash["present_students"] == 1
    assert dash["absent_students"] == 1
    assert dash["unmarked_students"] == 0
    assert dash["overall_attendance_percentage"] == 75.0

    # Deleting student cascades attendance
    client.delete(f"/api/students/{s2['id']}")
    remaining_records = client.get("/api/attendance").json()
    assert len(remaining_records) == 2
    assert all(r["student_id"] == s1["id"] for r in remaining_records)


def test_attendance_validation_errors(client: TestClient):
    s1 = client.post(
        "/api/students",
        json={"name": "Meera", "usn": "1MS22EC001", "department": "ECE", "semester": 3},
    ).json()

    # Duplicate student_id in payload
    dup = client.post(
        "/api/attendance",
        json={
            "date": "2026-12-04",
            "records": [
                {"student_id": s1["id"], "status": "Present"},
                {"student_id": s1["id"], "status": "Absent"},
            ],
        },
    )
    assert dup.status_code == 422

    # Non-existent student_id
    missing = client.post(
        "/api/attendance",
        json={
            "date": "2026-12-04",
            "records": [{"student_id": 9999, "status": "Present"}],
        },
    )
    assert missing.status_code == 404
