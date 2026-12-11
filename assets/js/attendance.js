(function () {
  const STATUS_LABELS = {
    present: "Presente",
    absent: "Falta",
    late: "Atraso",
    excused: "Justificada"
  };

  const state = {
    session: null,
    students: [],
    turmas: [],
    sessions: [],
    records: [],
    compensations: [],
    compensationRequests: [],
    disciplinas: [],
    professores: [],
    currentSession: null,
    currentStudents: [],
    draft: new Map(),
    editAuditId: null,
    editAuditSessionId: null,
    offlineSnapshot: false,
    syncing: false
  };

  const OFFLINE_DB = "agenda-gama-attendance-offline-v1";
  const OFFLINE_DB_VERSION = 1;

  function openOfflineDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error("Este navegador não permite guardar chamadas offline."));
      const request = window.indexedDB.open(OFFLINE_DB, OFFLINE_DB_VERSION);
      request.onupgradeneeded = function () {
        const db = request.result;
        if (!db.objectStoreNames.contains("snapshots")) db.createObjectStore("snapshots", { keyPath: "userId" });
        if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "id" });
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("Não foi possível abrir o armazenamento offline.")); };
    });
  }

  async function offlineDbRequest(storeName, mode, operation) {
    const db = await openOfflineDb();
    return new Promise(function (resolve, reject) {
      const transaction = db.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("Não foi possível acessar os dados offline.")); };
      transaction.oncomplete = function () { db.close(); };
      transaction.onerror = function () { db.close(); reject(transaction.error); };
    });
  }

  function currentUserId() {
    return String(state.session?.userId || "");
  }

  async function cacheAttendanceSnapshot() {
    if (!isManager() || !currentUserId()) return;
    const snapshot = {
      userId: currentUserId(),
      savedAt: new Date().toISOString(),
      students: state.students,
      turmas: state.turmas,
      sessions: state.sessions,
      records: state.records,
      compensations: state.compensations,
      compensationRequests: state.compensationRequests
    };
    try {
      await offlineDbRequest("snapshots", "readwrite", function (store) { return store.put(snapshot); });
    } catch (error) {
      console.warn("Não foi possível atualizar o cache offline da chamada.", error);
    }
  }

  async function loadAttendanceSnapshot() {
    if (!currentUserId()) return null;
    return (await offlineDbRequest("snapshots", "readonly", function (store) { return store.get(currentUserId()); })) || null;
  }

  async function listPendingCalls() {
    const rows = await offlineDbRequest("queue", "readonly", function (store) { return store.getAll(); });
    return (rows || []).filter(function (item) { return item.userId === currentUserId(); });
  }

  async function savePendingCall(item) {
    await offlineDbRequest("queue", "readwrite", function (store) { return store.put(item); });
  }

  async function removePendingCall(id) {
    await offlineDbRequest("queue", "readwrite", function (store) { return store.delete(id); });
  }

  function isNetworkError(error) {
    return navigator.onLine === false || error?.name === "TypeError"
      || /failed to fetch|networkerror|network request failed|load failed/i.test(String(error?.message || ""));
  }

  async function updateOfflineStatus(message) {
    const element = document.getElementById("attendance-offline-status");
    if (!element) return;
    const pending = await listPendingCalls().catch(function () { return []; });
    if (message) {
      element.textContent = message;
      element.hidden = false;
      element.classList.toggle("is-error", !navigator.onLine);
    } else if (pending.length) {
      element.textContent = navigator.onLine
        ? `${pending.length} chamada(s) aguardando sincronização.`
        : `${pending.length} chamada(s) salva(s) neste aparelho. Serão enviadas quando a internet voltar.`;
      element.hidden = false;
      element.classList.toggle("is-error", !navigator.onLine);
    } else if (state.offlineSnapshot) {
      element.textContent = "Dados carregados do aparelho. A chamada será enviada quando a conexão com o sistema voltar.";
      element.hidden = false;
      element.classList.add("is-error");
    } else if (!navigator.onLine) {
      element.textContent = "Sem internet. As novas chamadas podem ser salvas neste aparelho.";
      element.hidden = false;
      element.classList.add("is-error");
    } else {
      element.hidden = true;
      element.textContent = "";
      element.classList.remove("is-error");
    }
  }

  function applyAttendanceSnapshot(snapshot) {
    state.students = snapshot.students || [];
    state.turmas = snapshot.turmas || [];
    state.sessions = snapshot.sessions || [];
    state.records = snapshot.records || [];
    state.compensations = snapshot.compensations || [];
    state.compensationRequests = snapshot.compensationRequests || [];
    state.offlineSnapshot = true;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>'"]/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character];
    });
  }

  function createId(prefix) {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function dateKey(year, month, day) {
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function lastDayOfMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function parseDate(value) {
    const parts = String(value || "").split("-").map(Number);
    return parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : null;
  }

  function formatDate(value) {
    const date = parseDate(value);
    if (!date) return "";
    return new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(date);
  }

  function formatPeriodDate(value) {
    const date = parseDate(value);
    if (!date) return "";
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  }

  function normalize(value) {
    return String(value || "").trim().toLocaleLowerCase("pt-BR");
  }

  function normalizeTurmaName(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/(\d+)\s*[°ºo]\s*(?=ano)/gi, "$1º")
      .replace(/\s+/g, "")
      .toLocaleLowerCase("pt-BR");
  }

  function normalizeTurno(value) {
    return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
  }

  function turnoLabel(value) {
    const normalized = normalizeTurno(value);
    if (["manha", "matutino"].includes(normalized)) return "Manhã";
    if (["tarde", "vespertino"].includes(normalized)) return "Tarde";
    if (["noite", "noturno"].includes(normalized)) return "Noite";
    return String(value || "").trim();
  }

  function turmaTurnoKey(turma, turno) {
    return `${normalizeTurmaName(turma)}::${normalizeTurno(turno)}`;
  }

  function academicYearFromDate(value) {
    const year = Number(String(value || "").slice(0, 4));
    return Number.isInteger(year) && year > 0 ? year : new Date().getFullYear();
  }

  function studentAcademicYear(student) {
    return Number(student?.ano_letivo || new Date().getFullYear());
  }

  function attendanceClasses() {
    const classes = new Map();
    function add(turma, turno) {
      const name = String(turma || "").trim();
      const shift = turnoLabel(turno);
      const key = turmaTurnoKey(name, shift);
      if (name && !classes.has(key)) classes.set(key, { nome: name, turno: shift });
    }
    state.turmas.forEach(function (turma) { add(turma.nome, turma.turno); });
    state.students.forEach(function (student) { add(student.turma, student.turno); });
    state.sessions.forEach(function (session) { add(session.turma, session.turno); });
    return [...classes.values()].filter(function (item) {
      return Boolean(item.turno) || ![...classes.values()].some(function (other) {
        return normalizeTurmaName(other.nome) === normalizeTurmaName(item.nome) && Boolean(other.turno);
      });
    }).sort(function (left, right) {
      return left.nome.localeCompare(right.nome, "pt-BR") || left.turno.localeCompare(right.turno, "pt-BR");
    });
  }

  function classForKey(key) {
    return attendanceClasses().find(function (item) { return turmaTurnoKey(item.nome, item.turno) === key; }) || null;
  }

  function classLabel(turma, turno) {
    return turnoLabel(turno) ? `${turma} · ${turnoLabel(turno)}` : String(turma || "");
  }

  function sessionMatchesSlot(session, values) {
    if (session.attendanceDate !== values.date || normalizeTurmaName(session.turma) !== normalizeTurmaName(values.turma)) return false;
    if (normalizeTurno(session.turno)) return normalizeTurno(session.turno) === normalizeTurno(values.turno);
    const sameNameClasses = attendanceClasses().filter(function (item) { return normalizeTurmaName(item.nome) === normalizeTurmaName(values.turma); });
    return sameNameClasses.length <= 1;
  }

  function isManager() {
    return ["administrador", "funcionarios", "professores"].includes(state.session?.role);
  }

  function canManageCompensation() {
    return isManager() && Boolean(state.session?.userId);
  }

  function parseList(value) {
    return String(value || "").split(",").map(function (item) { return item.trim(); }).filter(Boolean);
  }

  function currentProfessor() {
    return state.professores.find(function (professor) {
      return (state.session?.userId && String(professor.auth_user_id || "") === String(state.session.userId))
        || normalize(professor.email) === normalize(state.session?.email)
        || normalize(professor.nome) === normalize(state.session?.name);
    }) || null;
  }

  function availableContentSubjects() {
    const names = new Set();
    if (state.session?.role === "professores") {
      parseList(currentProfessor()?.disciplinas).forEach(function (name) { names.add(name); });
    } else {
      state.disciplinas.forEach(function (item) { if (item.nome) names.add(item.nome); });
      state.professores.forEach(function (professor) { parseList(professor.disciplinas).forEach(function (name) { names.add(name); }); });
    }
    return [...names].sort(function (left, right) { return left.localeCompare(right, "pt-BR"); });
  }

  function setFeedback(message, type) {
    const feedback = document.getElementById("attendance-feedback");
    feedback.textContent = message || "";
    feedback.className = `feedback${type ? ` ${type}` : ""}`;
  }

  function sessionForRecord(record) {
    return state.sessions.find(function (session) { return String(session.id) === String(record.sessionId); }) || null;
  }

  function uniqueTurmaNames() {
    const names = [
      ...state.turmas.map(function (turma) { return turma.nome; }),
      ...state.students.map(function (student) { return student.turma; }),
      ...state.sessions.map(function (session) { return session.turma; })
    ];
    const uniqueNames = new Map();
    names.forEach(function (value) {
      const name = String(value || "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
      const key = normalizeTurmaName(name);
      if (name && key && !uniqueNames.has(key)) uniqueNames.set(key, name);
    });
    return [...uniqueNames.values()].sort(function (a, b) { return a.localeCompare(b, "pt-BR"); });
  }

  function sortedStudents(turma) {
    return state.students.filter(function (student) {
      if (!turma || turma === "all") return true;
      const selectedClass = classForKey(turma);
      if (!selectedClass || normalizeTurmaName(student.turma) !== normalizeTurmaName(selectedClass.nome)) return false;
      return normalizeTurno(student.turno) === normalizeTurno(selectedClass.turno);
    }).sort(function (a, b) { return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"); });
  }

  function populateStudentFilter() {
    const turma = document.getElementById("attendance-turma-filter").value;
    const studentFilter = document.getElementById("attendance-student-filter");
    const selected = studentFilter.value || "all";
    const students = sortedStudents(turma);
    studentFilter.innerHTML = `<option value="all">Todos os alunos</option>${students.map(function (student) {
      return `<option value="${escapeHtml(student.id)}">${escapeHtml(student.nome)}${student.turma ? ` · ${escapeHtml(student.turma)}` : ""}</option>`;
    }).join("")}`;
    studentFilter.value = students.some(function (student) { return String(student.id) === String(selected); }) ? selected : "all";
  }

  function populateSelectors() {
    const turmaNames = uniqueTurmaNames();
    const classes = attendanceClasses();
    const callTurmaSelect = document.getElementById("attendance-turma");
    callTurmaSelect.innerHTML = classes.length
      ? classes.map(function (item) {
        const key = turmaTurnoKey(item.nome, item.turno);
        return `<option value="${escapeHtml(key)}">${escapeHtml(classLabel(item.nome, item.turno))}</option>`;
      }).join("")
      : `<option value="">Nenhuma turma disponível</option>`;

    const reportTurmaSelect = document.getElementById("attendance-turma-filter");
    reportTurmaSelect.innerHTML = `<option value="all">Todas as turmas</option>${classes.map(function (item) {
      const key = turmaTurnoKey(item.nome, item.turno);
      return `<option value="${escapeHtml(key)}">${escapeHtml(classLabel(item.nome, item.turno))}</option>`;
    }).join("")}`;

    const currentYear = new Date().getFullYear();
    const years = [...new Set([
      currentYear,
      ...state.sessions.map(function (session) { return Number(String(session.attendanceDate || "").slice(0, 4)); }).filter(Boolean)
    ])].sort(function (a, b) { return b - a; });
    const yearSelect = document.getElementById("attendance-year-filter");
    yearSelect.innerHTML = years.map(function (year) { return `<option value="${year}">${year}</option>`; }).join("");
    yearSelect.value = String(currentYear);

    const now = new Date();
    document.getElementById("attendance-month-filter").value = String(now.getMonth() + 1);
    document.getElementById("attendance-bimester-filter").value = String(Math.ceil((now.getMonth() + 1) / 3));
    document.getElementById("attendance-semester-filter").value = now.getMonth() < 6 ? "1" : "2";
    document.getElementById("attendance-start-filter").value = dateKey(currentYear, now.getMonth() + 1, 1);
    document.getElementById("attendance-end-filter").value = dateKey(currentYear, now.getMonth() + 1, lastDayOfMonth(currentYear, now.getMonth() + 1));
    populateStudentFilter();
  }

  function currentCallValues() {
    const date = document.getElementById("attendance-date").value;
    const selectedClass = classForKey(document.getElementById("attendance-turma").value);
    return { date: date, turma: selectedClass?.nome || "", turno: selectedClass?.turno || "" };
  }

  function recordForStudent(studentId) {
    if (!state.currentSession) return null;
    return state.records.find(function (record) {
      return String(record.sessionId) === String(state.currentSession.id) && String(record.studentId) === String(studentId);
    }) || null;
  }

  function renderStudentList() {
    const list = document.getElementById("attendance-student-list");
    list.innerHTML = state.currentStudents.map(function (student) {
      const status = state.draft.get(String(student.id)) || "present";
      return `
        <article class="attendance-student-row" data-attendance-student="${escapeHtml(student.id)}">
          <span class="attendance-student-avatar">${escapeHtml(String(student.nome || "A").trim().slice(0, 1).toUpperCase())}</span>
          <span class="attendance-student-name"><strong>${escapeHtml(student.nome)}</strong><small>${escapeHtml(student.turma || "Sem turma")}</small></span>
          <div class="attendance-status-options" role="group" aria-label="Presença de ${escapeHtml(student.nome)}">
            ${Object.entries(STATUS_LABELS).map(function (entry) {
              const key = entry[0];
              return `<button type="button" class="attendance-status status-${key} ${key === status ? "is-active" : ""}" data-attendance-status="${key}" title="${escapeHtml(entry[1])}"><span></span><b>${escapeHtml(entry[1])}</b></button>`;
            }).join("")}
          </div>
        </article>`;
    }).join("");
  }

  function closeEditModal() {
    document.getElementById("attendance-edit-modal").hidden = true;
    document.body.classList.remove("app-modal-open");
  }

  function openCall() {
    const values = currentCallValues();
    if (!values.date || !values.turma) {
      setFeedback("Selecione a data e a turma.", "error");
      return;
    }
    const session = state.sessions.find(function (item) { return sessionMatchesSlot(item, values); }) || null;

    if (state.session?.role === "professores" && session?.status === "completed" && !session.pendingOffline && values.date < todayKey()
      && String(state.editAuditSessionId || "") !== String(session.id)) {
      if (!navigator.onLine || !window.AgendaGamaSupabase?.callRpc) {
        setFeedback("Para editar uma chamada passada, conecte-se à internet para registrar a justificativa.", "error");
        return;
      }
      document.getElementById("attendance-edit-context").textContent = `${classLabel(values.turma, values.turno)} · ${formatDate(values.date)}`;
      document.getElementById("attendance-edit-reason").value = "";
      document.getElementById("attendance-edit-feedback").textContent = "";
      document.getElementById("attendance-edit-modal").hidden = false;
      document.body.classList.add("app-modal-open");
      document.getElementById("attendance-edit-reason").focus();
      return;
    }

    if (state.editAuditId && String(state.editAuditSessionId || "") !== String(session?.id || "")) {
      window.AgendaGamaSupabase.callRpc("finish_attendance_session_edit", { target_edit_id: state.editAuditId }).catch(function (error) {
        console.warn("Não foi possível encerrar a autorização de edição anterior.", error);
      });
      state.editAuditId = null;
      state.editAuditSessionId = null;
    }

    const selectedAcademicYear = academicYearFromDate(values.date);
    state.currentStudents = state.students.filter(function (student) {
      return studentAcademicYear(student) === selectedAcademicYear
        && normalizeTurmaName(student.turma) === normalizeTurmaName(values.turma)
        && normalizeTurno(student.turno) === normalizeTurno(values.turno);
    }).sort(function (a, b) { return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"); });
    state.currentSession = session;
    state.draft = new Map();
    state.currentStudents.forEach(function (student) {
      state.draft.set(String(student.id), recordForStudent(student.id)?.status || "present");
    });

    const hasStudents = state.currentStudents.length > 0;
    document.getElementById("attendance-call").hidden = !hasStudents;
    document.getElementById("attendance-no-students").hidden = hasStudents;
    if (!hasStudents) {
      setFeedback("");
      return;
    }
    document.getElementById("attendance-call-title").textContent = `${classLabel(values.turma, values.turno)} · ${formatDate(values.date)}`;
    document.getElementById("attendance-call-status").textContent = state.currentSession ? "Chamada salva" : "Nova chamada";
    document.getElementById("attendance-call-status").className = `status-badge ${state.currentSession ? "success" : ""}`;
    document.getElementById("attendance-call-summary").textContent = `${state.currentStudents.length} aluno(s)`;
    document.getElementById("attendance-notes").value = state.currentSession?.notes || "";
    renderStudentList();
    setFeedback("");
  }

  function updateStudentStatus(studentId, status) {
    state.draft.set(String(studentId), status);
    const row = document.querySelector(`[data-attendance-student="${CSS.escape(String(studentId))}"]`);
    row?.querySelectorAll("[data-attendance-status]").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.attendanceStatus === status);
    });
  }

  function setView(view) {
    const showReport = view === "report";
    document.getElementById("attendance-manager").hidden = showReport;
    document.getElementById("attendance-history-section").hidden = !showReport;
    document.querySelectorAll("[data-attendance-view]").forEach(function (button) {
      const active = button.dataset.attendanceView === view;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function statusCounts(records) {
    return records.reduce(function (counts, record) {
      counts[record.status] = (counts[record.status] || 0) + 1;
      return counts;
    }, {});
  }

  function compensationForRecord(recordId) {
    return state.compensations.find(function (item) {
      return String(item.attendanceRecordId) === String(recordId);
    }) || state.compensationRequests.find(function (item) {
      return String(item.attendanceRecordId) === String(recordId) && item.status === "approved";
    }) || null;
  }

  function requestForRecord(recordId) {
    return state.compensationRequests.find(function (item) {
      return String(item.attendanceRecordId) === String(recordId)
        && (item.status === "pending" || item.status === "approved");
    }) || null;
  }

  function canRequestCompensation() {
    return state.session?.role === "responsaveis" && Boolean(state.session?.userId);
  }

  function createUuid() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto?.getRandomValues ? window.crypto.getRandomValues(new Uint8Array(16)) : null;
    const source = bytes ? Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, "0"); }).join("") : `${Date.now().toString(16)}${Math.random().toString(16).slice(2).padEnd(20, "0")}`;
    const value = source.slice(0, 32).padEnd(32, "0").split("");
    value[12] = "4";
    value[16] = ((parseInt(value[16], 16) & 3) | 8).toString(16);
    const hex = value.join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function periodBounds() {
    const period = document.getElementById("attendance-period-filter").value;
    const year = Number(document.getElementById("attendance-year-filter").value) || new Date().getFullYear();
    let start;
    let end;

    if (period === "month") {
      const month = Number(document.getElementById("attendance-month-filter").value);
      start = dateKey(year, month, 1);
      end = dateKey(year, month, lastDayOfMonth(year, month));
    } else if (period === "bimester") {
      const bimester = Number(document.getElementById("attendance-bimester-filter").value);
      const startMonth = ((bimester - 1) * 3) + 1;
      const endMonth = startMonth + 2;
      start = dateKey(year, startMonth, 1);
      end = dateKey(year, endMonth, lastDayOfMonth(year, endMonth));
    } else if (period === "semester") {
      const semester = Number(document.getElementById("attendance-semester-filter").value);
      const startMonth = semester === 1 ? 1 : 7;
      const endMonth = semester === 1 ? 6 : 12;
      start = dateKey(year, startMonth, 1);
      end = dateKey(year, endMonth, lastDayOfMonth(year, endMonth));
    } else if (period === "custom") {
      start = document.getElementById("attendance-start-filter").value;
      end = document.getElementById("attendance-end-filter").value;
    } else {
      start = dateKey(year, 1, 1);
      end = dateKey(year, 12, 31);
    }

    return { start: start, end: end };
  }

  function updatePeriodFields() {
    const period = document.getElementById("attendance-period-filter").value;
    document.getElementById("attendance-year-filter").closest("label").hidden = period === "custom";
    document.getElementById("attendance-month-field").hidden = period !== "month";
    document.getElementById("attendance-bimester-field").hidden = period !== "bimester";
    document.getElementById("attendance-semester-field").hidden = period !== "semester";
    document.getElementById("attendance-start-field").hidden = period !== "custom";
    document.getElementById("attendance-end-field").hidden = period !== "custom";
  }

  function filteredRecords() {
    const bounds = periodBounds();
    const turma = document.getElementById("attendance-turma-filter").value;
    const studentId = document.getElementById("attendance-student-filter").value;
    return state.records.filter(function (record) {
      const session = sessionForRecord(record);
      if (!session?.attendanceDate) return false;
      if (bounds.start && session.attendanceDate < bounds.start) return false;
      if (bounds.end && session.attendanceDate > bounds.end) return false;
      if (turma !== "all" && turmaTurnoKey(session.turma, session.turno) !== turma) return false;
      return studentId === "all" || String(record.studentId) === String(studentId);
    }).sort(function (left, right) {
      const leftSession = sessionForRecord(left);
      const rightSession = sessionForRecord(right);
      return String(rightSession?.attendanceDate || right.createdAt || "").localeCompare(String(leftSession?.attendanceDate || left.createdAt || ""));
    });
  }

  function attendanceRate(records) {
    if (!records.length) return 0;
    const attended = records.filter(function (record) { return record.status === "present" || record.status === "late"; }).length;
    return Math.round((attended / records.length) * 100);
  }

  function renderStats(records) {
    const counts = statusCounts(records);
    const sessions = new Set(records.map(function (record) { return String(record.sessionId); }));
    const compensatedAbsences = records.filter(function (record) {
      return record.status === "absent" && compensationForRecord(record.id);
    }).length;
    document.getElementById("attendance-stat-sessions").textContent = sessions.size;
    document.getElementById("attendance-stat-present").textContent = counts.present || 0;
    document.getElementById("attendance-stat-absent").textContent = Math.max(0, (counts.absent || 0) - compensatedAbsences);
    document.getElementById("attendance-stat-late").textContent = counts.late || 0;
    document.getElementById("attendance-stat-rate").textContent = `${attendanceRate(records)}%`;
  }

  function summarizeByStudent(records) {
    const summaries = new Map();
    records.forEach(function (record) {
      const session = sessionForRecord(record);
      const key = String(record.studentId || record.studentName);
      if (!summaries.has(key)) {
        summaries.set(key, { studentName: record.studentName || "Aluno", turmas: new Set(), records: [] });
      }
      const summary = summaries.get(key);
      if (session?.turma) summary.turmas.add(session.turma);
      summary.records.push(record);
    });
    return [...summaries.values()].sort(function (a, b) { return a.studentName.localeCompare(b.studentName, "pt-BR"); });
  }

  function renderSummary(records) {
    const summaries = summarizeByStudent(records);
    const summaryElement = document.getElementById("attendance-summary");
    const empty = document.getElementById("attendance-summary-empty");
    document.getElementById("attendance-summary-count").textContent = `${summaries.length} aluno(s)`;
    empty.hidden = summaries.length > 0;
    summaryElement.innerHTML = summaries.map(function (summary) {
      const counts = statusCounts(summary.records);
      const turmas = [...summary.turmas].join(", ") || "Sem turma";
      const rate = attendanceRate(summary.records);
      const rateClass = rate >= 75 ? "is-good" : rate >= 60 ? "is-warning" : "is-low";
      return `
        <article class="attendance-summary-row" role="row">
          <span class="attendance-summary-name" role="cell" data-label="Aluno"><strong>${escapeHtml(summary.studentName)}</strong><small>${escapeHtml(turmas)}</small></span>
          <span role="cell" data-label="Chamadas">${summary.records.length}</span>
          <span role="cell" data-label="Presenças">${counts.present || 0}</span>
          <span role="cell" data-label="Faltas">${Math.max(0, (counts.absent || 0) - summary.records.filter(function (record) { return Boolean(compensationForRecord(record.id)); }).length)}</span>
          <span role="cell" data-label="Justificadas/compensadas">${(counts.excused || 0) + summary.records.filter(function (record) { return Boolean(compensationForRecord(record.id)); }).length}</span>
          <span role="cell" data-label="Atrasos">${counts.late || 0}</span>
          <span role="cell" data-label="Frequência"><b class="attendance-rate ${rateClass}">${rate}%</b></span>
        </article>`;
    }).join("");
  }

  function renderCompensationRequests() {
    const panel = document.getElementById("attendance-compensation-requests");
    const list = document.getElementById("attendance-compensation-request-list");
    const empty = document.getElementById("attendance-compensation-request-empty");
    const isGuardian = canRequestCompensation();
    const requests = [...state.compensationRequests].sort(function (a, b) {
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
    panel.hidden = false;
    document.getElementById("attendance-compensation-requests-title").textContent = isGuardian ? "Meus pedidos de compensação" : "Pedidos de compensação";
    document.getElementById("attendance-compensation-requests-description").textContent = isGuardian
      ? "Acompanhe a análise dos atestados enviados para seus filhos."
      : "Confira o atestado e aprove ou rejeite os pedidos dos responsáveis.";
    empty.hidden = requests.length > 0;
    empty.textContent = isGuardian ? "Você ainda não enviou pedidos de compensação." : "Não há pedidos de compensação para analisar.";
    list.innerHTML = requests.map(function (request) {
      const record = state.records.find(function (item) { return String(item.id) === String(request.attendanceRecordId); });
      const session = record ? sessionForRecord(record) : null;
      const status = request.status === "approved" ? "Aprovado" : request.status === "rejected" ? "Rejeitado" : "Aguardando análise";
      const reviewActions = !isGuardian && request.status === "pending"
        ? `<label class="field attendance-review-note"><span>Observação da análise (obrigatória ao rejeitar)</span><textarea data-compensation-review-note="${escapeHtml(request.id)}" rows="2" maxlength="1000" placeholder="Informe o motivo da decisão"></textarea></label><div class="action-row"><button class="btn btn-primary btn-sm" type="button" data-compensation-review="approve" data-compensation-id="${escapeHtml(request.id)}">Aprovar</button><button class="btn btn-secondary btn-sm" type="button" data-compensation-review="reject" data-compensation-id="${escapeHtml(request.id)}">Rejeitar</button></div>`
        : "";
      return `<article class="attendance-compensation-request-card"><div class="attendance-compensation-request-head"><div><strong>${escapeHtml(record?.studentName || "Aluno")}</strong><small>${escapeHtml(session ? classLabel(session.turma, session.turno) : "Turma")} · ${escapeHtml(formatDate(session?.attendanceDate || ""))}</small></div><span class="attendance-request-status is-${escapeHtml(request.status || "pending")}">${escapeHtml(status)}</span></div><p><strong>Responsável:</strong> ${escapeHtml(request.requesterName || "Família")}</p>${request.note ? `<p><strong>Observação:</strong> ${escapeHtml(request.note)}</p>` : ""}${request.reviewNote ? `<p><strong>Retorno da escola:</strong> ${escapeHtml(request.reviewNote)}</p>` : ""}<div class="action-row"><button class="btn btn-secondary btn-sm" type="button" data-attendance-certificate="${escapeHtml(request.id)}">Ver atestado</button></div>${reviewActions}</article>`;
    }).join("");
  }

  function renderHistory() {
    const records = filteredRecords();
    const bounds = periodBounds();
    document.getElementById("attendance-period-label").textContent = bounds.start && bounds.end
      ? `${formatPeriodDate(bounds.start)} a ${formatPeriodDate(bounds.end)}`
      : "Selecione as datas";
    document.getElementById("attendance-record-count").textContent = `${records.length} registro(s)`;

    const history = document.getElementById("attendance-history");
    const empty = document.getElementById("attendance-history-empty");
    empty.hidden = records.length > 0;
    history.innerHTML = records.map(function (record) {
      const session = sessionForRecord(record);
      const compensation = compensationForRecord(record.id);
      const request = requestForRecord(record.id);
      const statusLabel = compensation && record.status === "absent"
        ? "Falta compensada"
        : request?.status === "pending" ? "Atestado em análise" : STATUS_LABELS[record.status] || record.status;
      const statusClass = compensation && record.status === "absent" ? "compensated" : request?.status === "pending" ? "pending" : record.status;
      const action = compensation && canManageCompensation()
        ? `<button class="btn btn-secondary btn-sm" type="button" data-attendance-certificate="${escapeHtml(compensation.id)}">Ver atestado</button>`
        : (request?.status === "pending" && canRequestCompensation()
          ? ""
          : request?.status === "pending" && canManageCompensation()
            ? `<button class="btn btn-secondary btn-sm" type="button" data-attendance-certificate="${escapeHtml(request.id)}">Ver atestado</button>`
            : (canManageCompensation() && session?.status === "completed" && record.status === "absent" && !compensation
          ? `<button class="btn btn-secondary btn-sm" type="button" data-attendance-compensate="${escapeHtml(record.id)}">Compensar falta</button>`
          : (canRequestCompensation() && session?.status === "completed" && record.status === "absent" && !compensation
            ? `<button class="btn btn-secondary btn-sm" type="button" data-attendance-compensate="${escapeHtml(record.id)}">${state.compensationRequests.some(function (item) { return String(item.attendanceRecordId) === String(record.id) && item.status === "rejected"; }) ? "Enviar novo pedido" : "Solicitar compensação"}</button>`
            : "")));
      return `
        <article class="attendance-history-row">
          <span class="attendance-history-date"><strong>${escapeHtml(formatDate(session?.attendanceDate || ""))}</strong><small>${escapeHtml(session ? classLabel(session.turma, session.turno) : "Turma")}</small></span>
          <span class="attendance-history-student"><strong>${escapeHtml(record.studentName)}</strong>${record.note ? `<small>${escapeHtml(record.note)}</small>` : ""}</span>
          <span class="attendance-history-status status-${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span>
          ${action ? `<span class="attendance-history-action">${action}</span>` : ""}
        </article>`;
    }).join("");
    renderCompensationRequests();
    renderSummary(records);
    renderStats(records);
  }

  async function saveCall() {
    if (!state.currentStudents.length) return;
    const button = document.getElementById("attendance-save");
    const values = currentCallValues();
    const wasNewCall = !state.currentSession || Boolean(state.currentSession.pendingOffline);
    if (state.session?.role === "professores" && state.currentSession?.status === "completed" && !state.currentSession.pendingOffline
      && values.date < todayKey() && String(state.editAuditSessionId || "") !== String(state.currentSession.id)) {
      setFeedback("Registre uma justificativa antes de alterar esta chamada passada.", "error");
      return;
    }
    const createdAt = new Date().toISOString();
    const sessionPayload = {
      id: state.currentSession?.id || createUuid(),
      attendanceDate: values.date,
      turma: values.turma,
      turno: values.turno,
      status: state.currentSession?.status === "completed" ? "completed" : "open",
      notes: document.getElementById("attendance-notes").value.trim(),
      teacherUserId: state.currentSession?.teacherUserId || state.session.userId || null,
      teacherName: state.currentSession?.teacherName || state.session.name || "",
      createdAt: state.currentSession?.createdAt || createdAt
    };
    const callRecords = state.currentStudents.map(function (student) {
      const current = recordForStudent(student.id);
      return {
        id: current?.id || createUuid(),
        sessionId: sessionPayload.id,
        studentId: student.id,
        studentName: student.nome,
        status: state.draft.get(String(student.id)) || "present",
        note: current?.note || "",
        recordedByUserId: current?.recordedByUserId || state.session.userId || null,
        recordedByName: current?.recordedByName || state.session.name || "",
        createdAt: current?.createdAt || createdAt
      };
    });
    button.disabled = true;
    setFeedback("Salvando chamada...");
    try {
      if (state.currentSession?.pendingOffline) {
        await savePendingCall({
          id: sessionPayload.id,
          userId: currentUserId(),
          createdAt: state.currentSession.createdAt || createdAt,
          session: { ...sessionPayload, status: "completed", pendingOffline: true },
          records: callRecords
        });
        if (!navigator.onLine) {
          await queueOfflineCall(sessionPayload, callRecords);
          setFeedback("Alterações guardadas neste aparelho para envio quando a internet voltar.", "success");
          return;
        }
        await syncPendingCalls();
        const remainsQueued = (await listPendingCalls()).some(function (item) { return item.id === sessionPayload.id; });
        if (!remainsQueued) setFeedback("Chamada sincronizada com sucesso.", "success");
        else setFeedback("A chamada continua guardada neste aparelho. Confira o aviso de sincronização antes de tentar novamente.", "error");
        return;
      }
      if (!navigator.onLine) {
        if (!wasNewCall) throw new Error("Sem internet: chamadas já lançadas não podem ser alteradas offline.");
        await queueOfflineCall(sessionPayload, callRecords);
        setFeedback("Chamada guardada neste aparelho. Será enviada quando a internet voltar.", "success");
        return;
      }

      const savedSession = await window.AgendaGamaDataStore.save("attendanceSessions", sessionPayload, []);
      state.sessions = [savedSession, ...state.sessions.filter(function (item) { return item.id !== savedSession.id; })];
      state.currentSession = savedSession;

      const savedRecords = [];
      for (const payload of callRecords) {
        savedRecords.push(await window.AgendaGamaDataStore.save("attendanceRecords", payload, []));
      }
      const completedSession = await window.AgendaGamaDataStore.save("attendanceSessions", { ...savedSession, status: "completed" }, []);
      state.currentSession = completedSession;
      state.sessions = [completedSession, ...state.sessions.filter(function (item) { return item.id !== completedSession.id; })];
      const savedIds = new Set(savedRecords.map(function (record) { return record.id; }));
      state.records = [...savedRecords, ...state.records.filter(function (record) { return !savedIds.has(record.id); })];
      document.getElementById("attendance-call-status").textContent = "Chamada salva";
      document.getElementById("attendance-call-status").className = "status-badge success";
      setFeedback("Chamada salva com sucesso.", "success");
      if (state.editAuditId) {
        await window.AgendaGamaSupabase.callRpc("finish_attendance_session_edit", { target_edit_id: state.editAuditId });
        state.editAuditId = null;
        state.editAuditSessionId = null;
      }
      await cacheAttendanceSnapshot();
      await updateOfflineStatus();
      renderHistory();
    } catch (error) {
      if (wasNewCall && isNetworkError(error)) {
        try {
          await queueOfflineCall(sessionPayload, callRecords);
          setFeedback("A conexão caiu. A chamada foi guardada neste aparelho e será enviada quando a internet voltar.", "success");
          return;
        } catch (queueError) {
          setFeedback(queueError?.message || "Não foi possível guardar a chamada neste aparelho.", "error");
          return;
        }
      }
      setFeedback(error?.message || "Não foi possível salvar a chamada.", "error");
    } finally {
      button.disabled = false;
    }
  }

  async function queueOfflineCall(sessionPayload, callRecords) {
    if (!currentUserId()) throw new Error("Entre novamente para guardar a chamada neste aparelho.");
    const queuedSession = { ...sessionPayload, status: "completed", pendingOffline: true };
    const queuedRecords = callRecords.map(function (record) { return { ...record, sessionId: queuedSession.id }; });
    await savePendingCall({
      id: queuedSession.id,
      userId: currentUserId(),
      createdAt: new Date().toISOString(),
      session: queuedSession,
      records: queuedRecords
    });
    state.currentSession = queuedSession;
    state.sessions = [queuedSession, ...state.sessions.filter(function (item) { return item.id !== queuedSession.id; })];
    const recordIds = new Set(queuedRecords.map(function (record) { return record.id; }));
    state.records = [...queuedRecords, ...state.records.filter(function (record) { return !recordIds.has(record.id); })];
    await cacheAttendanceSnapshot();
    await updateOfflineStatus();
    document.getElementById("attendance-call-status").textContent = "Aguardando internet";
    document.getElementById("attendance-call-status").className = "status-badge";
    renderHistory();
  }

  async function syncPendingCalls() {
    if (state.syncing || !navigator.onLine || !currentUserId() || !isManager()) return;
    state.syncing = true;
    try {
      const pending = await listPendingCalls();
      if (!pending.length) {
        await updateOfflineStatus();
        return;
      }
      for (const item of pending) {
        const remoteSessions = await window.AgendaGamaDataStore.list("attendanceSessions", []);
        const sameSlot = remoteSessions.find(function (session) {
          return session.attendanceDate === item.session.attendanceDate
            && normalizeTurmaName(session.turma) === normalizeTurmaName(item.session.turma)
            && normalizeTurno(session.turno) === normalizeTurno(item.session.turno);
        });
        if (sameSlot && String(sameSlot.id) !== String(item.session.id)) {
          await updateOfflineStatus(`A chamada offline de ${item.session.turma} em ${formatDate(item.session.attendanceDate)} não foi enviada: já existe uma chamada diferente no servidor. Confira antes de tentar novamente.`);
          continue;
        }
        if (sameSlot?.status === "completed") {
          await removePendingCall(item.id);
          state.sessions = [sameSlot, ...state.sessions.filter(function (session) { return session.id !== sameSlot.id; })];
          const syncedIds = new Set(item.records.map(function (record) { return String(record.id); }));
          state.records = [...item.records, ...state.records.filter(function (record) { return !syncedIds.has(String(record.id)); })];
          if (String(state.currentSession?.id) === String(item.session.id)) state.currentSession = sameSlot;
          continue;
        }
        let remoteSession = sameSlot || await window.AgendaGamaDataStore.save("attendanceSessions", { ...item.session, status: "open" }, []);
        for (const record of item.records) {
          await window.AgendaGamaDataStore.save("attendanceRecords", { ...record, sessionId: remoteSession.id }, []);
        }
        remoteSession = await window.AgendaGamaDataStore.save("attendanceSessions", { ...remoteSession, status: "completed" }, []);
        await removePendingCall(item.id);
        state.sessions = [remoteSession, ...state.sessions.filter(function (session) { return session.id !== remoteSession.id; })];
        const savedRecords = item.records.map(function (record) { return { ...record, sessionId: remoteSession.id }; });
        const syncedIds = new Set(savedRecords.map(function (record) { return String(record.id); }));
        state.records = [...savedRecords, ...state.records.filter(function (record) { return !syncedIds.has(String(record.id)); })];
        if (String(state.currentSession?.id) === String(item.session.id)) state.currentSession = remoteSession;
      }
      await cacheAttendanceSnapshot();
      await updateOfflineStatus();
      renderHistory();
    } catch (error) {
      await updateOfflineStatus(isNetworkError(error)
        ? "A chamada continua salva neste aparelho. A sincronização será repetida quando a conexão estabilizar."
        : `Não foi possível sincronizar as chamadas: ${error?.message || "verifique sua conexão e permissões."}`);
    } finally {
      state.syncing = false;
    }
  }

  function setContentFeedback(message, type) {
    const feedback = document.getElementById("attendance-content-feedback");
    feedback.textContent = message || "";
    feedback.className = `feedback${type ? ` ${type}` : ""}`;
  }

  function setContentModalOpen(open) {
    document.getElementById("attendance-content-modal").hidden = !open;
    document.body.classList.toggle("app-modal-open", open);
  }

  function populateContentControls(selectedTurma) {
    const turmaNames = uniqueTurmaNames();
    const turmaSelect = document.getElementById("attendance-content-class");
    turmaSelect.innerHTML = turmaNames.length
      ? turmaNames.map(function (name) { return `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`; }).join("")
      : `<option value="">Nenhuma turma disponível</option>`;
    if (turmaNames.some(function (name) { return normalizeTurmaName(name) === normalizeTurmaName(selectedTurma); })) {
      turmaSelect.value = turmaNames.find(function (name) { return normalizeTurmaName(name) === normalizeTurmaName(selectedTurma); });
    }

    const subjects = availableContentSubjects();
    const subjectSelect = document.getElementById("attendance-content-subject");
    subjectSelect.innerHTML = subjects.length
      ? subjects.map(function (name) { return `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`; }).join("")
      : `<option value="">Nenhuma matéria vinculada</option>`;
    document.getElementById("attendance-content-save").disabled = !turmaNames.length || !subjects.length;
    return subjects.length > 0;
  }

  function openContentModal() {
    const values = currentCallValues();
    if (!values.date || !values.turma) {
      setFeedback("Abra uma chamada com data e turma antes de registrar o conteúdo.", "error");
      return;
    }
    document.getElementById("attendance-content-form").reset();
    document.getElementById("attendance-content-date").value = values.date;
    const hasSubjects = populateContentControls(values.turma);
    setContentFeedback(hasSubjects ? "" : "Confirme as matérias vinculadas ao cadastro da professora.", hasSubjects ? "" : "error");
    setContentModalOpen(true);
    window.setTimeout(function () { document.getElementById("attendance-content-topic").focus(); }, 80);
  }

  function closeContentModal() {
    setContentModalOpen(false);
    document.getElementById("attendance-content-form").reset();
    setContentFeedback("");
  }

  function setCompensationFeedback(message, type) {
    const feedback = document.getElementById("attendance-compensation-feedback");
    feedback.textContent = message || "";
    feedback.className = `feedback${type ? ` ${type}` : ""}`;
  }

  function setCompensationModalOpen(open) {
    document.getElementById("attendance-compensation-modal").hidden = !open;
    document.body.classList.toggle("app-modal-open", open);
  }

  function openCompensationModal(recordId) {
    const record = state.records.find(function (item) { return String(item.id) === String(recordId); });
    const session = record ? sessionForRecord(record) : null;
    if (!record || record.status !== "absent" || session?.status !== "completed" || compensationForRecord(record.id) || requestForRecord(record.id)) {
      setFeedback("Só é possível compensar uma falta ainda não regularizada de uma chamada encerrada.", "error");
      return;
    }
    state.compensationRecord = record;
    document.getElementById("attendance-compensation-form").reset();
    const familyRequest = canRequestCompensation();
    document.getElementById("attendance-compensation-title").textContent = familyRequest ? "Solicitar compensação" : "Compensar falta";
    document.getElementById("attendance-compensation-note-label").textContent = familyRequest ? "Observação para a escola (opcional)" : "Observação (opcional)";
    document.getElementById("attendance-compensation-note").placeholder = familyRequest ? "Explique brevemente o motivo da solicitação" : "Informação administrativa sobre o atestado";
    document.getElementById("attendance-compensation-save").textContent = familyRequest ? "Enviar pedido para análise" : "Anexar atestado e compensar";
    document.getElementById("attendance-compensation-student").textContent = `${record.studentName} · ${session.turma} · ${formatDate(session.attendanceDate)}`;
    setCompensationFeedback("");
    setCompensationModalOpen(true);
    window.setTimeout(function () { document.getElementById("attendance-compensation-file").focus(); }, 80);
  }

  function closeCompensationModal() {
    setCompensationModalOpen(false);
    document.getElementById("attendance-compensation-form").reset();
    document.getElementById("attendance-compensation-save").disabled = false;
    document.getElementById("attendance-compensation-save").textContent = canRequestCompensation() ? "Enviar pedido para análise" : "Anexar atestado e compensar";
    state.compensationRecord = null;
    setCompensationFeedback("");
  }

  function acceptedCertificateType(file) {
    return {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    }[String(file.type || "").toLowerCase()] || "";
  }

  async function saveCompensation(event) {
    event.preventDefault();
    const record = state.compensationRecord;
    const session = record ? sessionForRecord(record) : null;
    const file = document.getElementById("attendance-compensation-file").files?.[0];
    const extension = file && acceptedCertificateType(file);
    if (!record || !session || session.status !== "completed" || record.status !== "absent" || compensationForRecord(record.id) || requestForRecord(record.id)) {
      setCompensationFeedback("Esta falta não está mais disponível para compensação.", "error");
      return;
    }
    if (!file || !extension) {
      setCompensationFeedback("Anexe o atestado em PDF, JPG, PNG ou WEBP.", "error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setCompensationFeedback("O atestado deve ter no máximo 10 MB.", "error");
      return;
    }

    const button = document.getElementById("attendance-compensation-save");
    const compensationId = createUuid();
    const filePath = `${state.session.userId}/${session.id}/${record.id}/${compensationId}.${extension}`;
    button.disabled = true;
    button.textContent = "Enviando atestado...";
    setCompensationFeedback("Enviando o documento com segurança...");
    let client = null;
    try {
      client = await window.AgendaGamaSupabase?.getClient?.();
      if (!client) throw new Error("Não foi possível conectar ao sistema. Tente novamente.");
      const { error: uploadError } = await client.storage.from("attendance-medical-certificates").upload(filePath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false
      });
      if (uploadError) throw uploadError;

      button.textContent = canRequestCompensation() ? "Enviando pedido..." : "Registrando compensação...";
      const item = {
        id: compensationId,
        attendanceRecordId: record.id,
        sessionId: session.id,
        requesterUserId: state.session.userId,
        requesterName: state.session.name || "",
        certificatePath: filePath,
        certificateName: file.name,
        certificateMimeType: file.type,
        certificateSize: file.size,
        note: document.getElementById("attendance-compensation-note").value.trim(),
        createdAt: new Date().toISOString()
      };
      if (canRequestCompensation()) {
        const request = await window.AgendaGamaDataStore.insert("attendanceCompensationRequests", item);
        state.compensationRequests.unshift(request);
      } else {
        const compensation = await window.AgendaGamaDataStore.save("attendanceCompensations", {
          ...item,
          teacherUserId: state.session.userId,
          teacherName: state.session.name || ""
        }, []);
        state.compensations.unshift(compensation);
      }
      closeCompensationModal();
      renderHistory();
      setFeedback(canRequestCompensation()
        ? `Pedido de compensação de ${record.studentName} enviado para análise da escola.`
        : `Falta de ${record.studentName} compensada e atestado anexado.`, "success");
    } catch (error) {
      if (client) {
        try { await client.storage.from("attendance-medical-certificates").remove([filePath]); } catch (cleanupError) { /* Keep the original save error for the user. */ }
      }
      setCompensationFeedback(error?.message || "Não foi possível anexar o atestado e registrar a compensação.", "error");
    } finally {
      if (!document.getElementById("attendance-compensation-modal").hidden) {
        button.disabled = false;
        button.textContent = canRequestCompensation() ? "Enviar pedido para análise" : "Anexar atestado e compensar";
      }
    }
  }

  async function openCertificate(compensationId) {
    const compensation = [...state.compensations, ...state.compensationRequests].find(function (item) { return String(item.id) === String(compensationId); });
    if (!compensation) return;
    const previewWindow = window.open("about:blank", "_blank");
    try {
      const client = await window.AgendaGamaSupabase?.getClient?.();
      if (!client) throw new Error("Não foi possível conectar ao sistema.");
      const { data, error } = await client.storage.from("attendance-medical-certificates").createSignedUrl(compensation.certificatePath, 300);
      if (error) throw error;
      if (previewWindow) previewWindow.location.href = data.signedUrl;
      else window.location.href = data.signedUrl;
    } catch (error) {
      previewWindow?.close();
      setFeedback(error?.message || "Não foi possível abrir o atestado.", "error");
    }
  }

  async function saveContentFromAttendance(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      id: createId("class-journal"),
      lessonDate: String(form.get("lessonDate") || ""),
      turma: String(form.get("turma") || "").trim(),
      subject: String(form.get("subject") || "").trim(),
      topic: String(form.get("topic") || "").trim(),
      summary: String(form.get("summary") || "").trim(),
      homework: String(form.get("homework") || "").trim(),
      teacherUserId: state.session?.userId || null,
      teacherName: state.session?.name || "",
      createdAt: new Date().toISOString()
    };
    if (!payload.lessonDate || !payload.turma || !payload.subject || !payload.topic || !payload.summary) {
      setContentFeedback("Preencha a matéria, o conteúdo e o resumo da aula.", "error");
      return;
    }
    const button = document.getElementById("attendance-content-save");
    button.disabled = true;
    button.textContent = "Salvando...";
    try {
      await window.AgendaGamaDataStore.save("classJournal", payload, []);
      closeContentModal();
      setFeedback("Conteúdo da aula registrado. Você pode continuar ou salvar a chamada.", "success");
    } catch (error) {
      setContentFeedback(error?.message || "Não foi possível registrar o conteúdo da aula.", "error");
    } finally {
      button.disabled = !availableContentSubjects().length;
      button.textContent = "Salvar conteúdo";
    }
  }

  async function reviewCompensationRequest(requestId, decision) {
    const request = state.compensationRequests.find(function (item) { return String(item.id) === String(requestId); });
    if (!request || request.status !== "pending" || !canManageCompensation()) return;
    const noteField = document.querySelector(`[data-compensation-review-note="${CSS.escape(String(requestId))}"]`);
    const reviewNote = noteField?.value.trim() || "";
    if (decision === "rejected" && reviewNote.length < 8) {
      setRequestFeedback("Para rejeitar, informe uma justificativa com pelo menos 8 caracteres.", "error");
      noteField?.focus();
      return;
    }
    setRequestFeedback("Salvando a decisão...");
    try {
      const client = await window.AgendaGamaSupabase?.getClient?.();
      if (!client) throw new Error("Não foi possível conectar ao sistema.");
      const { data, error } = await client.from("attendance_absence_compensation_requests")
        .update({
          status: decision,
          reviewed_by: state.session.userId,
          reviewer_name: state.session.name || "",
          reviewed_at: new Date().toISOString(),
          review_note: reviewNote
        })
        .eq("id", requestId)
        .eq("status", "pending")
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("O pedido já foi analisado ou você não tem permissão para decidir.");
      state.compensationRequests = await window.AgendaGamaDataStore.list("attendanceCompensationRequests", []);
      renderHistory();
      setRequestFeedback(decision === "approved" ? "Atestado aprovado. A falta foi compensada." : "Pedido rejeitado. A justificativa foi enviada ao responsável.", "success");
    } catch (error) {
      setRequestFeedback(error?.message || "Não foi possível salvar a decisão.", "error");
    }
  }

  function setRequestFeedback(message, type) {
    const feedback = document.getElementById("attendance-compensation-request-feedback");
    feedback.textContent = message || "";
    feedback.className = `feedback${type ? ` ${type}` : ""}`;
  }

  function bindEvents() {
    document.getElementById("attendance-load").addEventListener("click", openCall);
    document.getElementById("attendance-edit-cancel").addEventListener("click", closeEditModal);
    document.getElementById("attendance-edit-modal").addEventListener("click", function (event) {
      if (event.target.closest("[data-attendance-edit-close]")) closeEditModal();
    });
    document.getElementById("attendance-edit-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      const values = currentCallValues();
      const session = state.sessions.find(function (item) { return sessionMatchesSlot(item, values); });
      const reason = document.getElementById("attendance-edit-reason").value.trim();
      const button = document.getElementById("attendance-edit-confirm");
      if (!session || reason.length < 8) {
        document.getElementById("attendance-edit-feedback").textContent = "Escreva uma justificativa com pelo menos 8 caracteres.";
        return;
      }
      button.disabled = true;
      document.getElementById("attendance-edit-feedback").textContent = "Registrando a justificativa...";
      try {
        if (state.editAuditId && String(state.editAuditSessionId || "") !== String(session.id)) {
          await window.AgendaGamaSupabase.callRpc("finish_attendance_session_edit", { target_edit_id: state.editAuditId });
          state.editAuditId = null;
          state.editAuditSessionId = null;
        }
        state.editAuditId = await window.AgendaGamaSupabase.callRpc("begin_attendance_session_edit", {
          target_session_id: session.id,
          edit_justification: reason
        });
        if (!state.editAuditId) throw new Error("O servidor não confirmou o registro da justificativa.");
        state.editAuditSessionId = session.id;
        closeEditModal();
        openCall();
        document.getElementById("attendance-call-status").textContent = "Edição autorizada";
        setFeedback("Justificativa registrada. A alteração ficará vinculada ao seu perfil.", "success");
      } catch (error) {
        document.getElementById("attendance-edit-feedback").textContent = error?.message || "Não foi possível registrar a justificativa.";
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById("attendance-open-content").addEventListener("click", openContentModal);
    document.getElementById("attendance-content-close").addEventListener("click", closeContentModal);
    document.getElementById("attendance-content-cancel").addEventListener("click", closeContentModal);
    document.getElementById("attendance-content-form").addEventListener("submit", saveContentFromAttendance);
    document.getElementById("attendance-content-modal").addEventListener("click", function (event) {
      if (event.target.closest("[data-attendance-content-close]")) closeContentModal();
    });
    document.getElementById("attendance-compensation-close").addEventListener("click", closeCompensationModal);
    document.getElementById("attendance-compensation-cancel").addEventListener("click", closeCompensationModal);
    document.getElementById("attendance-compensation-form").addEventListener("submit", saveCompensation);
    document.getElementById("attendance-compensation-modal").addEventListener("click", function (event) {
      if (event.target.closest("[data-attendance-compensation-close]")) closeCompensationModal();
    });
    document.getElementById("attendance-history").addEventListener("click", function (event) {
      const compensateButton = event.target.closest("[data-attendance-compensate]");
      const certificateButton = event.target.closest("[data-attendance-certificate]");
      if (compensateButton) openCompensationModal(compensateButton.dataset.attendanceCompensate);
      if (certificateButton) openCertificate(certificateButton.dataset.attendanceCertificate);
    });
    document.getElementById("attendance-compensation-request-list").addEventListener("click", function (event) {
      const certificateButton = event.target.closest("[data-attendance-certificate]");
      const decisionButton = event.target.closest("[data-compensation-review]");
      if (certificateButton) openCertificate(certificateButton.dataset.attendanceCertificate);
      if (decisionButton) reviewCompensationRequest(decisionButton.dataset.compensationId, decisionButton.dataset.compensationReview === "approve" ? "approved" : "rejected");
    });
    document.getElementById("attendance-all-present").addEventListener("click", function () {
      state.currentStudents.forEach(function (student) { state.draft.set(String(student.id), "present"); });
      renderStudentList();
    });
    document.getElementById("attendance-save").addEventListener("click", saveCall);
    document.getElementById("attendance-student-list").addEventListener("click", function (event) {
      const button = event.target.closest("[data-attendance-status]");
      const row = event.target.closest("[data-attendance-student]");
      if (button && row) updateStudentStatus(row.dataset.attendanceStudent, button.dataset.attendanceStatus);
    });

    document.getElementById("attendance-period-filter").addEventListener("change", function () {
      updatePeriodFields();
      renderHistory();
    });
    ["attendance-year-filter", "attendance-month-filter", "attendance-bimester-filter", "attendance-semester-filter", "attendance-start-filter", "attendance-end-filter", "attendance-student-filter"].forEach(function (id) {
      document.getElementById(id).addEventListener("change", renderHistory);
    });
    document.getElementById("attendance-turma-filter").addEventListener("change", function () {
      populateStudentFilter();
      renderHistory();
    });
    document.getElementById("attendance-view-switch").addEventListener("click", function (event) {
      const button = event.target.closest("[data-attendance-view]");
      if (button) setView(button.dataset.attendanceView);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !document.getElementById("attendance-content-modal").hidden) closeContentModal();
      if (event.key === "Escape" && !document.getElementById("attendance-compensation-modal").hidden) closeCompensationModal();
      if (event.key === "Escape" && !document.getElementById("attendance-edit-modal").hidden) closeEditModal();
    });
  }

  async function init(session) {
    state.session = session;
    const manager = isManager();
    document.getElementById("attendance-view-switch").hidden = !manager;
    document.getElementById("attendance-manager").hidden = !manager;
    document.getElementById("attendance-description").textContent = manager ? "Registre chamadas e consulte a frequência de qualquer período." : "Acompanhe a frequência escolar dos seus filhos por período.";
    document.getElementById("attendance-history-title").textContent = manager ? "Frequência por período" : "Frequência dos seus filhos";
    if (manager) document.getElementById("attendance-date").value = todayKey();

    try {
      if (!navigator.onLine) {
        const snapshot = await loadAttendanceSnapshot();
        if (!snapshot) throw new Error("Para usar a chamada offline, abra esta página com internet pelo menos uma vez neste aparelho.");
        applyAttendanceSnapshot(snapshot);
        state.disciplinas = [];
        state.professores = [];
      } else {
        try {
          const results = await Promise.all([
            window.AgendaGamaDataStore.list("alunos", []),
            window.AgendaGamaDataStore.list("turmas", []),
            window.AgendaGamaDataStore.list("attendanceSessions", []),
            window.AgendaGamaDataStore.list("attendanceRecords", []),
            window.AgendaGamaDataStore.list("attendanceCompensations", []),
            window.AgendaGamaDataStore.list("attendanceCompensationRequests", []),
            manager ? window.AgendaGamaDataStore.list("disciplinas", []) : Promise.resolve([]),
            manager ? window.AgendaGamaDataStore.list("professores", []) : Promise.resolve([])
          ]);
          state.students = results[0] || [];
          state.turmas = results[1] || [];
          state.sessions = results[2] || [];
          state.records = results[3] || [];
          state.compensations = results[4] || [];
          state.compensationRequests = results[5] || [];
          state.disciplinas = results[6] || [];
          state.professores = results[7] || [];
          state.offlineSnapshot = false;
          await cacheAttendanceSnapshot();
        } catch (error) {
          if (!manager || !isNetworkError(error)) throw error;
          const snapshot = await loadAttendanceSnapshot();
          if (!snapshot) throw error;
          applyAttendanceSnapshot(snapshot);
          state.disciplinas = [];
          state.professores = [];
        }
      }

      const queuedCalls = await listPendingCalls();
      queuedCalls.forEach(function (item) {
        state.sessions = [item.session, ...state.sessions.filter(function (session) { return session.id !== item.session.id; })];
        const ids = new Set(item.records.map(function (record) { return String(record.id); }));
        state.records = [...item.records, ...state.records.filter(function (record) { return !ids.has(String(record.id)); })];
      });
      populateSelectors();
      updatePeriodFields();
      bindEvents();
      renderHistory();
      updateOfflineStatus();
      if (manager) setView("call");
      if (manager && state.turmas.length) openCall();
      if (manager && navigator.onLine) syncPendingCalls();
      if (!window.__agendaAttendanceOfflineEventsBound) {
        window.__agendaAttendanceOfflineEventsBound = true;
        window.addEventListener("online", function () {
          updateOfflineStatus("Conexão restabelecida. Enviando as chamadas salvas...");
          syncPendingCalls();
        });
        window.addEventListener("offline", function () { updateOfflineStatus(); });
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") syncPendingCalls();
        });
      }
    } catch (error) {
      if (manager) setFeedback(error?.message || "Não foi possível carregar a frequência.", "error");
      document.getElementById("attendance-history-empty").hidden = false;
      document.getElementById("attendance-history-empty").textContent = error?.message || "Não foi possível carregar a frequência.";
    }
  }

  function mount() {
    const start = function (session) { if (session && window.AgendaGamaDataStore) init(session); };
    if (document.getElementById("attendance-history")) start(window.AgendaGamaAuth?.getSession?.());
    else window.addEventListener("agenda-shell-ready", function (event) { start(event.detail?.session || window.AgendaGamaAuth?.getSession?.()); }, { once: true });
  }

  window.AgendaGamaAttendance = { mount: mount };
})();
