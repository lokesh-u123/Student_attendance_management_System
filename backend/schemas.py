import datetime as dt
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

AttendanceStatus = Literal["Present", "Absent"]
USN_PATTERN = re.compile(r"^[A-Za-z0-9-]+$")


class StudentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100, examples=["Aarav Sharma"])
    usn: str = Field(..., min_length=3, max_length=30, examples=["1MS22CS001"])
    department: str = Field(..., min_length=2, max_length=80, examples=["Computer Science"])
    semester: int = Field(..., ge=1, le=8, examples=[5])

    @field_validator("name", "department")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Must contain at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("usn")
    @classmethod
    def normalize_usn(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if len(cleaned) < 3 or not USN_PATTERN.match(cleaned):
            raise ValueError("USN must contain only letters, numbers, or hyphens (min 3 characters).")
        return cleaned


class StudentResponse(BaseModel):
    id: int
    name: str
    usn: str
    department: str
    semester: int
    created_at: str


class AttendanceEntry(BaseModel):
    student_id: int = Field(..., gt=0)
    status: AttendanceStatus


class AttendanceBulkCreate(BaseModel):
    date: dt.date
    records: list[AttendanceEntry] = Field(..., min_length=1)

    @field_validator("records")
    @classmethod
    def ensure_unique_students(cls, records: list[AttendanceEntry]) -> list[AttendanceEntry]:
        seen: set[int] = set()
        for entry in records:
            if entry.student_id in seen:
                raise ValueError(f"Duplicate student_id {entry.student_id} in attendance payload.")
            seen.add(entry.student_id)
        return records


class AttendanceRecordResponse(BaseModel):
    id: int
    student_id: int
    student_name: str
    usn: str
    department: str
    semester: int
    date: str
    status: AttendanceStatus
    marked_at: str


class AttendanceSaveResponse(BaseModel):
    message: str
    date: str
    saved_count: int


class StudentAttendanceSummary(BaseModel):
    student_id: int
    name: str
    usn: str
    department: str
    semester: int
    total_classes: int
    present_count: int
    absent_count: int
    attendance_percentage: float


class DashboardSummary(BaseModel):
    date: str
    total_students: int
    present_students: int
    absent_students: int
    unmarked_students: int
    overall_attendance_percentage: float
    total_attendance_records: int
