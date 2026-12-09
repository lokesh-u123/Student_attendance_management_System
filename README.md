# Student Attendance Management System

A web-based application for maintaining a student directory, recording daily attendance, and reviewing attendance summaries. The FastAPI backend serves both the REST API and the browser-based interface; attendance records are stored locally in SQLite.

## Problem statement

Managing student details and daily attendance manually can make it difficult to keep consistent records and calculate attendance totals. This project provides a central interface for registering students, recording attendance by date, and reviewing saved records and per-student attendance percentages.

## Key features

- Register students with a name, USN, department, and semester.
- Search the student directory and delete student records.
- Mark each registered student present or absent for a selected date; saving again updates that date's entries.
- View attendance history, optionally filtered by date.
- See a dashboard with daily counts and overall attendance percentage.
- Review attendance summaries and percentages for each student.
- Use the FastAPI-generated API documentation at `/docs`.

## Technologies used

- **Python** with **FastAPI** for the web API and static-file serving.
- **Pydantic** for request and response validation.
- **SQLite** for local student and attendance data.
- **HTML**, **CSS**, and **vanilla JavaScript** for the frontend.
- **pytest** and **HTTPX** for API tests.
- **Uvicorn** as the ASGI server.

## Project structure

```text
.
├── backend/
│   ├── database.py       # SQLite connection and schema initialization
│   ├── main.py           # FastAPI application and API endpoints
│   ├── requirements.txt  # Python dependencies
│   ├── schemas.py        # Pydantic request/response models
│   └── test_api.py       # API tests
├── frontend/
│   ├── index.html        # Single-page application markup
│   ├── script.js         # UI behavior and API requests
│   └── style.css         # Responsive application styles
├── .gitignore
└── README.md
```

## Installation and setup

Prerequisite: Python 3.9 or later.

From the project root in PowerShell, create and activate a virtual environment and install the backend dependencies:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

The database is initialized automatically when the application starts. By default, it is created as `backend/attendance.db`. To use a different local database path, set `ATTENDANCE_DB_PATH` before starting the server:

```powershell
$env:ATTENDANCE_DB_PATH = "C:\path\to\attendance.db"
```

## Run the application

With the virtual environment active and the working directory set to `backend`, run:

```powershell
python -m uvicorn main:app --reload
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) to use the application. The interactive API documentation is available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

## Run the tests

From the `backend` directory with the dependencies installed:

```powershell
python -m pytest -q
```

## Future improvements

- Add user authentication and role-based access.
- Support exporting attendance reports.
- Add date-range analytics and additional report filters.
- Provide configurable database and deployment options for multi-user use.
