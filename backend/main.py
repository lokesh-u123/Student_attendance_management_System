import datetime as dt
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from database import get_connection, init_db
from schemas import (
    AttendanceBulkCreate,
    AttendanceRecordResponse,
    AttendanceSaveResponse,
    DashboardSummary,
    StudentAttendanceSummary,
    StudentCreate,
    StudentResponse,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Student Attendance Management System API",
    description="REST API for managing students, daily attendance, and attendance analytics.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


@app.get("/api/health", tags=["Health"])
def health_check() -> dict[str, str]:
    """Verify the backend service is running."""
    return {"status": "ok"}


@app.get("/api/dashboard", response_model=DashboardSummary, tags=["Dashboard"])
def get_dashboard(
    date: Optional[dt.date] = Query(
        default=None,
        description="Date (YYYY-MM-DD) for Present/Absent counts. Defaults to today.",
    )
) -> DashboardSummary:
    """Return dashboard counts for the requested date and overall attendance percentage."""
    target_date = (date or dt.date.today()).isoformat()
    with get_connection() as conn:
        total_students = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]

        date_counts = conn.execute(
            """
            SELECT
                COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present_count,
                COALESCE(SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END), 0) AS absent_count
            FROM attendance
            WHERE date = ?
            """,
            (target_date,),
        ).fetchone()

        overall_counts = conn.execute(
            """
            SELECT
                COUNT(*) AS total_records,
                COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS total_present
            FROM attendance
            """
        ).fetchone()

    present_students = date_counts["present_count"]
    absent_students = date_counts["absent_count"]
    unmarked_students = max(0, total_students - present_students - absent_students)
    total_records = overall_counts["total_records"]
    total_present = overall_counts["total_present"]
    overall_pct = round((total_present / total_records) * 100, 2) if total_records > 0 else 0.0

    return DashboardSummary(
        date=target_date,
        total_students=total_students,
        present_students=present_students,
        absent_students=absent_students,
        unmarked_students=unmarked_students,
        overall_attendance_percentage=overall_pct,
        total_attendance_records=total_records,
    )


@app.get("/api/students", response_model=list[StudentResponse], tags=["Students"])
def list_students() -> list[StudentResponse]:
    """List all registered students ordered by USN."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, name, usn, department, semester, created_at
            FROM students
            ORDER BY usn ASC, name ASC
            """
        ).fetchall()
    return [StudentResponse(**dict(row)) for row in rows]


@app.post(
    "/api/students",
    response_model=StudentResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Students"],
)
def create_student(payload: StudentCreate) -> StudentResponse:
    """Register a new student."""
    created_at = _utc_now_iso()
    try:
        with get_connection() as conn:
            cursor = conn.execute(
                """
                INSERT INTO students (name, usn, department, semester, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (payload.name, payload.usn, payload.department, payload.semester, created_at),
            )
            student_id = cursor.lastrowid
            row = conn.execute(
                "SELECT id, name, usn, department, semester, created_at FROM students WHERE id = ?",
                (student_id,),
            ).fetchone()
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A student with USN '{payload.usn}' already exists.",
        ) from exc

    return StudentResponse(**dict(row))


@app.get("/api/students/{student_id}", response_model=StudentResponse, tags=["Students"])
def get_student(student_id: int) -> StudentResponse:
    """Fetch a single student by ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, name, usn, department, semester, created_at FROM students WHERE id = ?",
            (student_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student with id {student_id} not found.",
        )
    return StudentResponse(**dict(row))


@app.delete("/api/students/{student_id}", tags=["Students"])
def delete_student(student_id: int) -> dict[str, object]:
    """Delete a student and cascade-remove their attendance records."""
    with get_connection() as conn:
        cursor = conn.execute("DELETE FROM students WHERE id = ?", (student_id,))
        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Student with id {student_id} not found.",
            )
    return {"message": "Student deleted successfully.", "id": student_id}


@app.get("/api/attendance", response_model=list[AttendanceRecordResponse], tags=["Attendance"])
def list_attendance(
    date: Optional[dt.date] = Query(default=None, description="Filter records by date (YYYY-MM-DD)."),
    student_id: Optional[int] = Query(default=None, gt=0, description="Filter records by student ID."),
) -> list[AttendanceRecordResponse]:
    """Return attendance history, optionally filtered by date and/or student ID."""
    conditions: list[str] = []
    params: list[object] = []

    if date is not None:
        conditions.append("a.date = ?")
        params.append(date.isoformat())
    if student_id is not None:
        conditions.append("a.student_id = ?")
        params.append(student_id)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = f"""
        SELECT
            a.id,
            a.student_id,
            s.name AS student_name,
            s.usn,
            s.department,
            s.semester,
            a.date,
            a.status,
            a.marked_at
        FROM attendance a
        INNER JOIN students s ON s.id = a.student_id
        {where_clause}
        ORDER BY a.date DESC, s.usn ASC
    """
    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()

    return [AttendanceRecordResponse(**dict(row)) for row in rows]


@app.post("/api/attendance", response_model=AttendanceSaveResponse, tags=["Attendance"])
def save_attendance(payload: AttendanceBulkCreate) -> AttendanceSaveResponse:
    """Save or update attendance statuses for a list of students on a specific date."""
    target_date = payload.date.isoformat()
    marked_at = _utc_now_iso()
    requested_ids = [entry.student_id for entry in payload.records]

    with get_connection() as conn:
        placeholders = ",".join("?" for _ in requested_ids)
        existing_rows = conn.execute(
            f"SELECT id FROM students WHERE id IN ({placeholders})",
            requested_ids,
        ).fetchall()
        existing_ids = {row["id"] for row in existing_rows}
        missing_ids = sorted(set(requested_ids) - existing_ids)
        if missing_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Students not found for IDs: {missing_ids}",
            )

        conn.executemany(
            """
            INSERT INTO attendance (student_id, date, status, marked_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(student_id, date) DO UPDATE SET
                status = excluded.status,
                marked_at = excluded.marked_at
            """,
            [
                (entry.student_id, target_date, entry.status, marked_at)
                for entry in payload.records
            ],
        )

    return AttendanceSaveResponse(
        message="Attendance saved successfully.",
        date=target_date,
        saved_count=len(payload.records),
    )


@app.get(
    "/api/attendance/summary",
    response_model=list[StudentAttendanceSummary],
    tags=["Attendance"],
)
def get_attendance_summary() -> list[StudentAttendanceSummary]:
    """Calculate attendance statistics and percentages for every registered student."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                s.id AS student_id,
                s.name,
                s.usn,
                s.department,
                s.semester,
                COUNT(a.id) AS total_classes,
                COALESCE(SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END), 0) AS present_count,
                COALESCE(SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END), 0) AS absent_count
            FROM students s
            LEFT JOIN attendance a ON a.student_id = s.id
            GROUP BY s.id
            ORDER BY s.usn ASC, s.name ASC
            """
        ).fetchall()

    summaries: list[StudentAttendanceSummary] = []
    for row in rows:
        total = row["total_classes"]
        present = row["present_count"]
        percentage = round((present / total) * 100, 2) if total > 0 else 0.0
        summaries.append(
            StudentAttendanceSummary(
                student_id=row["student_id"],
                name=row["name"],
                usn=row["usn"],
                department=row["department"],
                semester=row["semester"],
                total_classes=total,
                present_count=present,
                absent_count=row["absent_count"],
                attendance_percentage=percentage,
            )
        )
    return summaries


FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
