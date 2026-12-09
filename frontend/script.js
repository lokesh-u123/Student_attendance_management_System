"use strict";

const API_BASE = "/api";
const SECTION_TITLES = {
  dashboard: "Dashboard",
  students: "Students",
  attendance: "Mark attendance",
  history: "Attendance history",
  reports: "Reports",
};

const state = {
  students: [],
  attendanceByStudent: new Map(),
  noticeTimer: null,
};

const elements = {
  notice: document.querySelector("#notice"),
  noticeMessage: document.querySelector("#noticeMessage"),
  connectionDot: document.querySelector("#connectionDot"),
  connectionText: document.querySelector("#connectionText"),
  sidebar: document.querySelector("#sidebar"),
  mobileBackdrop: document.querySelector("#mobileBackdrop"),
  menuToggle: document.querySelector("#menuToggle"),
  dashboardDate: document.querySelector("#dashboardDate"),
  attendanceDate: document.querySelector("#attendanceDate"),
  historyDate: document.querySelector("#historyDate"),
  studentsTableBody: document.querySelector("#studentsTableBody"),
  attendanceTableBody: document.querySelector("#attendanceTableBody"),
  historyTableBody: document.querySelector("#historyTableBody"),
  reportsTableBody: document.querySelector("#reportsTableBody"),
  recentTableBody: document.querySelector("#recentTableBody"),
};

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("");
}

function formatDate(value) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

function showNotice(message, isError = false) {
  window.clearTimeout(state.noticeTimer);
  elements.noticeMessage.textContent = message;
  elements.notice.classList.toggle("error", isError);
  elements.notice.hidden = false;
  state.noticeTimer = window.setTimeout(() => {
    elements.notice.hidden = true;
  }, 6500);
}

function describeApiError(body, status) {
  if (typeof body?.detail === "string") return body.detail;
  if (Array.isArray(body?.detail)) {
    return body.detail.map((issue) => {
      const field = Array.isArray(issue.loc) ? issue.loc.slice(1).join(" → ") : "";
      return `${field ? `${field}: ` : ""}${issue.msg || "Invalid value"}`;
    }).join(" ");
  }
  return body?.message || `Request failed (${status}). Please try again.`;
}

async function apiRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    elements.connectionDot.classList.remove("online");
    elements.connectionDot.classList.add("offline");
    elements.connectionText.textContent = "Server unavailable";
    throw new Error("Could not reach the FastAPI server. Check that the backend is running and try again.");
  }

  let body = null;
  const responseText = await response.text();
  if (responseText) {
    try {
      body = JSON.parse(responseText);
    } catch {
      throw new Error(`The server returned an unexpected response (${response.status}).`);
    }
  }
  if (!response.ok) throw new Error(describeApiError(body, response.status));

  elements.connectionDot.classList.remove("offline");
  elements.connectionDot.classList.add("online");
  elements.connectionText.textContent = "Connected to server";
  return body;
}

function setTableMessage(tbody, columns, message) {
  tbody.innerHTML = `<tr><td colspan="${columns}" class="table-message">${escapeHtml(message)}</td></tr>`;
}

function statusBadge(status) {
  const present = status === "Present";
  return `<span class="status-badge ${present ? "present" : "absent"}"><span>${present ? "✓" : "×"}</span>${present ? "Present" : "Absent"}</span>`;
}

function studentCell(name, usn) {
  return `<div class="student-cell"><span class="student-avatar">${escapeHtml(initials(name))}</span><span class="student-info"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(usn)}</small></span></div>`;
}

function showSection(sectionName) {
  if (!SECTION_TITLES[sectionName]) return;
  document.querySelectorAll(".page-section").forEach((section) => {
    const active = section.id === `section-${sectionName}`;
    section.classList.toggle("active", active);
    section.hidden = !active;
  });
  document.querySelectorAll("[data-section]").forEach((control) => {
    if (control.classList.contains("nav-link")) {
      control.classList.toggle("active", control.dataset.section === sectionName);
    }
  });
  document.querySelector("#breadcrumbCurrent").textContent = SECTION_TITLES[sectionName];
  closeMobileMenu();
  if (sectionName === "attendance") loadAttendanceRegister();
  if (sectionName === "history") loadHistory();
  if (sectionName === "reports") loadReports();
}

function closeMobileMenu() {
  elements.sidebar.classList.remove("open");
  elements.mobileBackdrop.hidden = true;
  elements.menuToggle.setAttribute("aria-expanded", "false");
}

async function loadDashboard() {
  const date = elements.dashboardDate.value || localDateString();
  try {
    const [summary, records] = await Promise.all([
      apiRequest(`/dashboard?date=${encodeURIComponent(date)}`),
      apiRequest("/attendance"),
    ]);
    document.querySelector("#totalStudents").textContent = summary.total_students;
    document.querySelector("#presentStudents").textContent = summary.present_students;
    document.querySelector("#absentStudents").textContent = summary.absent_students;
    document.querySelector("#overallPercentage").textContent = `${summary.overall_attendance_percentage}%`;
    document.querySelector("#donutPercentage").textContent = `${summary.total_students ? Math.round((summary.present_students / summary.total_students) * 100) : 0}%`;
    document.querySelector("#legendPresent").textContent = summary.present_students;
    document.querySelector("#legendAbsent").textContent = summary.absent_students;
    document.querySelector("#legendUnmarked").textContent = summary.unmarked_students;
    document.querySelector("#overviewDate").textContent = date === localDateString() ? "Today" : formatDate(date);
    const total = summary.total_students;
    const presentSlice = total ? (summary.present_students / total) * 100 : 0;
    const absentSlice = total ? (summary.absent_students / total) * 100 : 0;
    document.querySelector("#attendanceDonut").style.background =
      `conic-gradient(var(--blue) 0% ${presentSlice}%, #ef907e ${presentSlice}% ${presentSlice + absentSlice}%, #e8edf4 ${presentSlice + absentSlice}% 100%)`;
    renderRecentRecords(records.slice(0, 5));
  } catch (error) {
    setTableMessage(elements.recentTableBody, 4, "Could not load recent attendance.");
    showNotice(error.message, true);
  }
}

function renderRecentRecords(records) {
  if (!records.length) {
    setTableMessage(elements.recentTableBody, 4, "No attendance records have been saved yet.");
    return;
  }
  elements.recentTableBody.innerHTML = records.map((record) => `
    <tr>
      <td>${studentCell(record.student_name, record.usn)}</td>
      <td>${escapeHtml(record.usn)}</td>
      <td>${escapeHtml(formatDate(record.date))}</td>
      <td>${statusBadge(record.status)}</td>
    </tr>`).join("");
}

async function loadStudents() {
  elements.studentsTableBody.innerHTML = '<tr><td colspan="5" class="table-message">Loading students…</td></tr>';
  try {
    state.students = await apiRequest("/students");
    renderStudents();
    renderAttendanceStudents();
    document.querySelector("#studentCount").textContent = state.students.length;
    document.querySelector("#attendanceStudentCount").textContent = state.students.length;
    if (document.querySelector("#section-dashboard").classList.contains("active")) {
      await loadDashboard();
    }
  } catch (error) {
    setTableMessage(elements.studentsTableBody, 5, "Could not load students.");
    setTableMessage(elements.attendanceTableBody, 4, "Could not load students.");
    showNotice(error.message, true);
  }
}

function renderStudents() {
  const search = document.querySelector("#studentSearch").value.trim().toLowerCase();
  const filtered = state.students.filter((student) =>
    [student.name, student.usn, student.department, String(student.semester)]
      .some((value) => value.toLowerCase().includes(search)));
  document.querySelector("#studentCount").textContent = search
    ? `${filtered.length}/${state.students.length}`
    : state.students.length;
  if (!filtered.length) {
    setTableMessage(elements.studentsTableBody, 5, search ? "No students match your search." : "No students registered yet.");
    return;
  }
  elements.studentsTableBody.innerHTML = filtered.map((student) => `
    <tr>
      <td>${studentCell(student.name, student.usn)}</td>
      <td>${escapeHtml(student.usn)}</td>
      <td>${escapeHtml(student.department)}</td>
      <td>Semester ${escapeHtml(student.semester)}</td>
      <td><button class="delete-button" type="button" data-delete-student="${student.id}" data-student-name="${escapeHtml(student.name)}" aria-label="Delete ${escapeHtml(student.name)}">Delete</button></td>
    </tr>`).join("");
}

async function addStudent(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = document.querySelector("#addStudentButton");
  const formData = new FormData(form);
  const payload = {
    name: formData.get("name").trim(),
    usn: formData.get("usn").trim(),
    department: formData.get("department").trim(),
    semester: Number(formData.get("semester")),
  };
  button.disabled = true;
  button.textContent = "Adding student…";
  try {
    await apiRequest("/students", { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    await loadStudents();
    await loadReportsIfVisible();
    showNotice("Student added successfully.");
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    button.disabled = false;
    button.innerHTML = "<span>＋</span> Add student";
  }
}

async function deleteStudent(studentId, studentName) {
  if (!window.confirm(`Delete ${studentName} and their attendance records?`)) return;
  try {
    await apiRequest(`/students/${studentId}`, { method: "DELETE" });
    await loadStudents();
    await loadReportsIfVisible();
    if (document.querySelector("#section-history").classList.contains("active")) await loadHistory();
    showNotice(`${studentName} was deleted.`);
  } catch (error) {
    showNotice(error.message, true);
  }
}

async function loadAttendanceRegister() {
  const date = elements.attendanceDate.value || localDateString();
  elements.attendanceDateLabel.textContent = formatDate(date);
  elements.attendanceTableBody.innerHTML = '<tr><td colspan="4" class="table-message">Loading attendance register…</td></tr>';
  try {
    const records = await apiRequest(`/attendance?date=${encodeURIComponent(date)}`);
    state.attendanceByStudent = new Map(records.map((record) => [record.student_id, record.status]));
    renderAttendanceStudents();
  } catch (error) {
    setTableMessage(elements.attendanceTableBody, 4, "Could not load the attendance register.");
    showNotice(error.message, true);
  }
}

function renderAttendanceStudents() {
  document.querySelector("#attendanceStudentCount").textContent = state.students.length;
  if (!state.students.length) {
    setTableMessage(elements.attendanceTableBody, 4, "Register students before marking attendance.");
    return;
  }
  elements.attendanceTableBody.innerHTML = state.students.map((student) => {
    const selected = state.attendanceByStudent.get(student.id);
    const presentClass = selected === "Present" ? "selected-present" : "";
    const absentClass = selected === "Absent" ? "selected-absent" : "";
    return `
      <tr>
        <td>${studentCell(student.name, student.usn)}</td>
        <td>${escapeHtml(student.usn)}</td>
        <td>${escapeHtml(student.department)}</td>
        <td><div class="attendance-choice" role="group" aria-label="Attendance for ${escapeHtml(student.name)}">
          <label class="${presentClass}"><input type="radio" name="attendance-${student.id}" value="Present" ${selected === "Present" ? "checked" : ""}><span>Present</span></label>
          <label class="${absentClass}"><input type="radio" name="attendance-${student.id}" value="Absent" ${selected === "Absent" ? "checked" : ""}><span>Absent</span></label>
        </div></td>
      </tr>`;
  }).join("");
}

async function saveAttendance() {
  if (!state.students.length) {
    showNotice("Add students before saving attendance.", true);
    return;
  }
  const records = state.students.map((student) => ({
    student_id: student.id,
    status: document.querySelector(`input[name="attendance-${student.id}"]:checked`)?.value,
  }));
  const unselected = records.find((record) => !record.status);
  if (unselected) {
    const student = state.students.find((item) => item.id === unselected.student_id);
    showNotice(`Choose Present or Absent for ${student.name} before saving.`, true);
    return;
  }

  const button = document.querySelector("#saveAttendanceButton");
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    const result = await apiRequest("/attendance", {
      method: "POST",
      body: JSON.stringify({ date: elements.attendanceDate.value || localDateString(), records }),
    });
    state.attendanceByStudent = new Map(records.map((record) => [record.student_id, record.status]));
    showNotice(`${result.message} ${result.saved_count} students recorded for ${formatDate(result.date)}.`);
    await loadDashboard();
    await loadReportsIfVisible();
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Save attendance";
  }
}

async function loadHistory() {
  const date = elements.historyDate.value;
  elements.historyTableBody.innerHTML = '<tr><td colspan="5" class="table-message">Loading attendance history…</td></tr>';
  document.querySelector("#historyDescription").textContent = date
    ? `Showing records for ${formatDate(date)}.`
    : "Showing all saved records.";
  try {
    const query = date ? `?date=${encodeURIComponent(date)}` : "";
    const records = await apiRequest(`/attendance${query}`);
    renderHistory(records);
  } catch (error) {
    setTableMessage(elements.historyTableBody, 5, "Could not load attendance history.");
    showNotice(error.message, true);
  }
}

function renderHistory(records) {
  if (!records.length) {
    setTableMessage(elements.historyTableBody, 5, "No attendance records found for this filter.");
    return;
  }
  elements.historyTableBody.innerHTML = records.map((record) => `
    <tr>
      <td>${studentCell(record.student_name, record.usn)}</td>
      <td>${escapeHtml(record.usn)}</td>
      <td>${escapeHtml(formatDate(record.date))}</td>
      <td>${escapeHtml(record.department)}</td>
      <td>${statusBadge(record.status)}</td>
    </tr>`).join("");
}

async function loadReports() {
  elements.reportsTableBody.innerHTML = '<tr><td colspan="6" class="table-message">Loading reports…</td></tr>';
  try {
    const [summaries, dashboard] = await Promise.all([
      apiRequest("/attendance/summary"),
      apiRequest(`/dashboard?date=${encodeURIComponent(localDateString())}`),
    ]);
    document.querySelector("#reportStudentCount").textContent = dashboard.total_students;
    document.querySelector("#reportRecordCount").textContent = dashboard.total_attendance_records;
    document.querySelector("#reportPercentage").textContent = `${dashboard.overall_attendance_percentage}%`;
    renderReports(summaries);
  } catch (error) {
    setTableMessage(elements.reportsTableBody, 6, "Could not load attendance reports.");
    showNotice(error.message, true);
  }
}

async function loadReportsIfVisible() {
  if (document.querySelector("#section-reports").classList.contains("active")) await loadReports();
}

function renderReports(summaries) {
  if (!summaries.length) {
    setTableMessage(elements.reportsTableBody, 6, "No students are registered yet.");
    return;
  }
  elements.reportsTableBody.innerHTML = summaries.map((summary) => `
    <tr>
      <td>${studentCell(summary.name, summary.usn)}</td>
      <td>${escapeHtml(summary.usn)}</td>
      <td>${summary.total_classes}</td>
      <td>${summary.present_count}</td>
      <td>${summary.absent_count}</td>
      <td><div class="progress-cell"><span class="progress-track"><span class="progress-fill" style="display:block;width:${Math.min(100, Math.max(0, summary.attendance_percentage))}%"></span></span><strong>${summary.attendance_percentage}%</strong></div></td>
    </tr>`).join("");
}

function setupEventListeners() {
  document.querySelectorAll("[data-section]").forEach((control) => {
    control.addEventListener("click", (event) => {
      event.preventDefault();
      showSection(control.dataset.section);
    });
  });
  document.querySelector("#studentForm").addEventListener("submit", addStudent);
  document.querySelector("#studentSearch").addEventListener("input", renderStudents);
  elements.studentsTableBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-delete-student]");
    if (button) deleteStudent(Number(button.dataset.deleteStudent), button.dataset.studentName);
  });
  elements.attendanceTableBody.addEventListener("change", (event) => {
    const input = event.target;
    if (input.matches('input[type="radio"]')) {
      const row = input.closest("tr");
      row.querySelectorAll(".attendance-choice label").forEach((label) => {
        label.classList.toggle("selected-present", label.querySelector('input[value="Present"]').checked);
        label.classList.toggle("selected-absent", label.querySelector('input[value="Absent"]').checked);
      });
    }
  });
  document.querySelector("#saveAttendanceButton").addEventListener("click", saveAttendance);
  elements.dashboardDate.addEventListener("change", loadDashboard);
  elements.attendanceDate.addEventListener("change", loadAttendanceRegister);
  elements.historyDate.addEventListener("change", loadHistory);
  document.querySelector("#clearHistoryFilter").addEventListener("click", () => {
    elements.historyDate.value = "";
    loadHistory();
  });
  document.querySelector("#noticeClose").addEventListener("click", () => {
    window.clearTimeout(state.noticeTimer);
    elements.notice.hidden = true;
  });
  elements.menuToggle.addEventListener("click", () => {
    const open = !elements.sidebar.classList.contains("open");
    elements.sidebar.classList.toggle("open", open);
    elements.mobileBackdrop.hidden = !open;
    elements.menuToggle.setAttribute("aria-expanded", String(open));
  });
  elements.mobileBackdrop.addEventListener("click", closeMobileMenu);
}

async function initialize() {
  const today = localDateString();
  elements.dashboardDate.value = today;
  elements.attendanceDate.value = today;
  document.querySelector("#todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric",
  }).format(new Date());
  setupEventListeners();
  await Promise.all([loadStudents(), loadDashboard()]);
}

initialize();
