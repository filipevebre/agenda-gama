(function () {
  const TABLE_MAP = {
    turmas: "turmas",
    disciplinas: "disciplinas",
    equipe: "equipe",
    professores: "professores",
    alunos: "alunos",
    studentHealth: "student_health_records",
    responsaveis: "responsaveis",
    notices: "school_notices",
    diario: "student_diary_entries",
    channels: "communication_channels",
    messages: "communication_messages",
    forms: "school_forms",
    formResponses: "school_form_responses",
    activities: "school_activities",
    activityCompletions: "school_activity_completions",
    menus: "school_menus",
    calendarEvents: "school_calendar_events",
    attendanceSessions: "attendance_sessions",
    attendanceRecords: "attendance_records",
    attendanceCompensations: "attendance_absence_compensations",
    attendanceCompensationRequests: "attendance_absence_compensation_requests",
    grades: "student_grades",
    classJournal: "class_journal_entries"
  };
  const LOCAL_ONLY_KEYS = new Set();
  const MIGRATABLE_KEYS = new Set(["diario", "notices"]);
  const REMOTE_REQUIRED_KEYS = new Set(["diario", "notices", "forms", "formResponses", "activities", "activityCompletions", "menus", "calendarEvents", "attendanceSessions", "attendanceRecords", "attendanceCompensations", "attendanceCompensationRequests", "grades", "classJournal", "studentHealth"]);

  function normalizeArray(value) {
    if (Array.isArray(value)) return value;
    if (!value) return [];
    return [value];
  }

  function mapStudentHealthFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      studentId: item.student_id || item.studentId || null,
      category: item.category || "other",
      conditionName: item.condition_name || item.conditionName || "",
      observation: item.observation || "",
      documentPath: item.document_path || item.documentPath || "",
      documentName: item.document_name || item.documentName || "",
      documentMimeType: item.document_mime_type || item.documentMimeType || "",
      createdByUserId: item.created_by_user_id || item.createdByUserId || null,
      createdByName: item.created_by_name || item.createdByName || "",
      active: item.active !== false,
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapStudentHealthToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      student_id: item.studentId || item.student_id || null,
      category: item.category || "other",
      condition_name: item.conditionName || item.condition_name || "",
      observation: item.observation || "",
      document_path: item.documentPath || item.document_path || "",
      document_name: item.documentName || item.document_name || "",
      document_mime_type: item.documentMimeType || item.document_mime_type || "",
      created_by_user_id: item.createdByUserId || item.created_by_user_id || null,
      created_by_name: item.createdByName || item.created_by_name || "",
      active: item.active !== false
    };
  }

  function mapDiaryFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      batchId: item.batch_id || item.batchId || null,
      studentId: item.student_id || item.studentId || null,
      studentName: item.student_name || item.studentName || "",
      turma: item.turma || "",
      turno: item.turno || "",
      category: item.category || "rotina",
      title: item.title || "",
      body: item.body || "",
      photos: normalizeArray(item.photos).filter(Boolean),
      authorName: item.author_name || item.authorName || "",
      authorEmail: item.author_email || item.authorEmail || "",
      authorRole: item.author_role || item.authorRole || "",
      targetMode: item.target_mode || item.targetMode || "students",
      recipientCount: Number(item.recipient_count || item.recipientCount || 1),
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      entryDate: item.entry_date || item.entryDate || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapDiaryToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      batch_id: item.batchId || item.batch_id || null,
      student_id: item.studentId || item.student_id || null,
      student_name: item.studentName || item.student_name || "",
      turma: item.turma || "",
      turno: item.turno || "",
      category: item.category || "rotina",
      title: item.title || "",
      body: item.body || "",
      photos: normalizeArray(item.photos).filter(Boolean),
      author_name: item.authorName || item.author_name || "",
      author_email: item.authorEmail || item.author_email || "",
      author_role: item.authorRole || item.author_role || "",
      target_mode: item.targetMode || item.target_mode || "students",
      recipient_count: Number(item.recipientCount || item.recipient_count || 1),
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      entry_date: item.entryDate || item.entry_date || null
    };
  }

  function mapMessageToRemote(item) {
    if (!item || typeof item !== "object") return item;

    const nextItem = { ...item };
    delete nextItem.parsed;
    delete nextItem.workflowStatus;
    return nextItem;
  }

  function mapNoticeFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      summary: item.summary || "",
      body: item.body || "",
      audience: item.audience || "all",
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      archiveDate: item.archive_date || item.archiveDate || "",
      pinned: Boolean(item.pinned),
      urgent: Boolean(item.urgent),
      authorName: item.author_name || item.authorName || "",
      authorRole: item.author_role || item.authorRole || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapNoticeToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      summary: item.summary || "",
      body: item.body || "",
      audience: item.audience || "all",
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      archive_date: item.archiveDate || item.archive_date || null,
      pinned: Boolean(item.pinned),
      urgent: Boolean(item.urgent),
      author_name: item.authorName || item.author_name || "",
      author_role: item.authorRole || item.author_role || ""
    };
  }

  function mapFormFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      description: item.description || "",
      category: item.category || "geral",
      status: item.status || "draft",
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      questions: normalizeArray(item.questions).filter(Boolean),
      closesAt: item.closes_at || item.closesAt || "",
      authorUserId: item.author_user_id || item.authorUserId || null,
      authorName: item.author_name || item.authorName || "",
      authorEmail: item.author_email || item.authorEmail || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapFormToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      description: item.description || "",
      category: item.category || "geral",
      status: item.status || "draft",
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      questions: normalizeArray(item.questions).filter(Boolean),
      closes_at: item.closesAt || item.closes_at || null,
      author_user_id: item.authorUserId || item.author_user_id || null,
      author_name: item.authorName || item.author_name || "",
      author_email: item.authorEmail || item.author_email || ""
    };
  }

  function mapFormResponseFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      formId: item.form_id || item.formId || null,
      authUserId: item.auth_user_id || item.authUserId || null,
      responsibleName: item.responsible_name || item.responsibleName || "",
      responsibleEmail: item.responsible_email || item.responsibleEmail || "",
      studentId: item.student_id || item.studentId || null,
      studentName: item.student_name || item.studentName || "",
      turma: item.turma || "",
      answers: item.answers && typeof item.answers === "object" ? item.answers : {},
      createdAt: item.created_at || item.createdAt || null,
      submittedAt: item.submitted_at || item.submittedAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapFormResponseToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      form_id: item.formId || item.form_id || null,
      auth_user_id: item.authUserId || item.auth_user_id || null,
      responsible_name: item.responsibleName || item.responsible_name || "",
      responsible_email: item.responsibleEmail || item.responsible_email || "",
      student_id: item.studentId || item.student_id || null,
      student_name: item.studentName || item.student_name || "",
      turma: item.turma || "",
      answers: item.answers && typeof item.answers === "object" ? item.answers : {},
      submitted_at: item.submittedAt || item.submitted_at || new Date().toISOString()
    };
  }

  function mapActivityFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      subject: item.subject || "",
      description: item.description || "",
      status: item.status || "draft",
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      targetStudentIds: normalizeArray(item.target_student_ids || item.targetStudentIds).filter(Boolean),
      attachments: normalizeArray(item.attachments).filter(Boolean),
      dueAt: item.due_at || item.dueAt || "",
      authorUserId: item.author_user_id || item.authorUserId || null,
      authorName: item.author_name || item.authorName || "",
      authorEmail: item.author_email || item.authorEmail || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapActivityToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      title: item.title || "",
      subject: item.subject || "",
      description: item.description || "",
      status: item.status || "draft",
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      target_student_ids: normalizeArray(item.targetStudentIds || item.target_student_ids).filter(Boolean),
      attachments: normalizeArray(item.attachments).filter(Boolean),
      due_at: item.dueAt || item.due_at || null,
      author_user_id: item.authorUserId || item.author_user_id || null,
      author_name: item.authorName || item.author_name || "",
      author_email: item.authorEmail || item.author_email || ""
    };
  }

  function mapActivityCompletionFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      activityId: item.activity_id || item.activityId || null,
      authUserId: item.auth_user_id || item.authUserId || null,
      studentId: item.student_id || item.studentId || null,
      studentName: item.student_name || item.studentName || "",
      turma: item.turma || "",
      responsibleName: item.responsible_name || item.responsibleName || "",
      responsibleEmail: item.responsible_email || item.responsibleEmail || "",
      completedAt: item.completed_at || item.completedAt || null,
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapActivityCompletionToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      activity_id: item.activityId || item.activity_id || null,
      auth_user_id: item.authUserId || item.auth_user_id || null,
      student_id: item.studentId || item.student_id || null,
      student_name: item.studentName || item.student_name || "",
      turma: item.turma || "",
      responsible_name: item.responsibleName || item.responsible_name || "",
      responsible_email: item.responsibleEmail || item.responsible_email || "",
      completed_at: item.completedAt || item.completed_at || new Date().toISOString()
    };
  }

  function mapCalendarEventFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      title: item.title || "",
      description: item.description || "",
      eventType: item.event_type || item.eventType || "evento",
      status: item.status || "published",
      eventDate: item.event_date || item.eventDate || "",
      endDate: item.end_date || item.endDate || "",
      allDay: item.all_day !== false,
      startTime: item.start_time || item.startTime || "",
      endTime: item.end_time || item.endTime || "",
      location: item.location || "",
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      important: Boolean(item.important),
      authorUserId: item.author_user_id || item.authorUserId || null,
      authorName: item.author_name || item.authorName || "",
      authorEmail: item.author_email || item.authorEmail || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapCalendarEventToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      title: item.title || "",
      description: item.description || "",
      event_type: item.eventType || item.event_type || "evento",
      status: item.status || "published",
      event_date: item.eventDate || item.event_date || null,
      end_date: item.endDate || item.end_date || null,
      all_day: item.allDay !== false,
      start_time: item.startTime || item.start_time || null,
      end_time: item.endTime || item.end_time || null,
      location: item.location || "",
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      important: Boolean(item.important),
      author_user_id: item.authorUserId || item.author_user_id || null,
      author_name: item.authorName || item.author_name || "",
      author_email: item.authorEmail || item.author_email || ""
    };
  }

  function mapAttendanceSessionFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendanceDate: item.attendance_date || item.attendanceDate || "",
      turma: item.turma || "",
      turno: item.turno || "",
      status: item.status || "open",
      notes: item.notes || "",
      teacherUserId: item.teacher_user_id || item.teacherUserId || null,
      teacherName: item.teacher_name || item.teacherName || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapAttendanceSessionToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendance_date: item.attendanceDate || item.attendance_date || null,
      turma: item.turma || "",
      turno: item.turno || "",
      status: item.status || "open",
      notes: item.notes || "",
      teacher_user_id: item.teacherUserId || item.teacher_user_id || null,
      teacher_name: item.teacherName || item.teacher_name || ""
    };
  }

  function mapAttendanceRecordFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      sessionId: item.session_id || item.sessionId || null,
      studentId: item.student_id || item.studentId || null,
      studentName: item.student_name || item.studentName || "",
      status: item.status || "present",
      note: item.note || "",
      recordedByUserId: item.recorded_by_user_id || item.recordedByUserId || null,
      recordedByName: item.recorded_by_name || item.recordedByName || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapAttendanceRecordToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      session_id: item.sessionId || item.session_id || null,
      student_id: item.studentId || item.student_id || null,
      student_name: item.studentName || item.student_name || "",
      status: item.status || "present",
      note: item.note || "",
      recorded_by_user_id: item.recordedByUserId || item.recorded_by_user_id || null,
      recorded_by_name: item.recordedByName || item.recorded_by_name || ""
    };
  }

  function mapAttendanceCompensationFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendanceRecordId: item.attendance_record_id || item.attendanceRecordId || null,
      sessionId: item.session_id || item.sessionId || null,
      teacherUserId: item.teacher_user_id || item.teacherUserId || null,
      teacherName: item.teacher_name || item.teacherName || "",
      certificatePath: item.certificate_path || item.certificatePath || "",
      certificateName: item.certificate_name || item.certificateName || "",
      certificateMimeType: item.certificate_mime_type || item.certificateMimeType || "",
      certificateSize: Number(item.certificate_size || item.certificateSize || 0),
      note: item.note || "",
      createdAt: item.created_at || item.createdAt || null
    };
  }

  function mapAttendanceCompensationToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendance_record_id: item.attendanceRecordId || item.attendance_record_id || null,
      session_id: item.sessionId || item.session_id || null,
      teacher_user_id: item.teacherUserId || item.teacher_user_id || null,
      teacher_name: item.teacherName || item.teacher_name || "",
      certificate_path: item.certificatePath || item.certificate_path || "",
      certificate_name: item.certificateName || item.certificate_name || "",
      certificate_mime_type: item.certificateMimeType || item.certificate_mime_type || "",
      certificate_size: Number(item.certificateSize || item.certificate_size || 0),
      note: item.note || ""
    };
  }

  function mapAttendanceCompensationRequestFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendanceRecordId: item.attendance_record_id || item.attendanceRecordId || null,
      sessionId: item.session_id || item.sessionId || null,
      requesterUserId: item.requester_user_id || item.requesterUserId || null,
      requesterName: item.requester_name || item.requesterName || "",
      certificatePath: item.certificate_path || item.certificatePath || "",
      certificateName: item.certificate_name || item.certificateName || "",
      certificateMimeType: item.certificate_mime_type || item.certificateMimeType || "",
      certificateSize: Number(item.certificate_size || item.certificateSize || 0),
      note: item.note || "",
      status: item.status || "pending",
      reviewedBy: item.reviewed_by || item.reviewedBy || null,
      reviewerName: item.reviewer_name || item.reviewerName || "",
      reviewedAt: item.reviewed_at || item.reviewedAt || null,
      reviewNote: item.review_note || item.reviewNote || "",
      createdAt: item.created_at || item.createdAt || null
    };
  }

  function mapAttendanceCompensationRequestToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      attendance_record_id: item.attendanceRecordId || item.attendance_record_id || null,
      session_id: item.sessionId || item.session_id || null,
      requester_user_id: item.requesterUserId || item.requester_user_id || null,
      requester_name: item.requesterName || item.requester_name || "",
      certificate_path: item.certificatePath || item.certificate_path || "",
      certificate_name: item.certificateName || item.certificate_name || "",
      certificate_mime_type: item.certificateMimeType || item.certificate_mime_type || "",
      certificate_size: Number(item.certificateSize || item.certificate_size || 0),
      note: item.note || ""
    };
  }

  function mapGradeFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      academicYear: Number(item.academic_year || item.academicYear || new Date().getFullYear()),
      period: Number(item.period || 1),
      turma: item.turma || "",
      subject: item.subject || "",
      studentId: item.student_id || item.studentId || null,
      studentName: item.student_name || item.studentName || "",
      grade: item.grade === null || item.grade === undefined || item.grade === "" ? null : Number(item.grade),
      recoveryGrade: item.recovery_grade === null || item.recovery_grade === undefined || item.recovery_grade === "" ? null : Number(item.recovery_grade),
      absences: Number(item.absences || 0),
      note: item.note || "",
      status: item.status || "draft",
      teacherUserId: item.teacher_user_id || item.teacherUserId || null,
      teacherName: item.teacher_name || item.teacherName || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapGradeToRemote(item) {
    if (!item || typeof item !== "object") return item;
    const grade = item.grade;
    const recoveryGrade = item.recoveryGrade ?? item.recovery_grade;
    return {
      id: item.id || null,
      academic_year: Number(item.academicYear || item.academic_year || new Date().getFullYear()),
      period: Number(item.period || 1),
      turma: item.turma || "",
      subject: item.subject || "",
      student_id: item.studentId || item.student_id || null,
      student_name: item.studentName || item.student_name || "",
      grade: grade === null || grade === undefined || grade === "" ? null : Number(grade),
      recovery_grade: recoveryGrade === null || recoveryGrade === undefined || recoveryGrade === "" ? null : Number(recoveryGrade),
      absences: Number(item.absences || 0),
      note: item.note || "",
      status: item.status || "draft",
      teacher_user_id: item.teacherUserId || item.teacher_user_id || null,
      teacher_name: item.teacherName || item.teacher_name || ""
    };
  }

  function mapClassJournalFromRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      lessonDate: item.lesson_date || item.lessonDate || "",
      turma: item.turma || "",
      subject: item.subject || "",
      topic: item.topic || "",
      summary: item.summary || "",
      homework: item.homework || "",
      teacherUserId: item.teacher_user_id || item.teacherUserId || null,
      teacherName: item.teacher_name || item.teacherName || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapClassJournalToRemote(item) {
    if (!item || typeof item !== "object") return item;
    return {
      id: item.id || null,
      lesson_date: item.lessonDate || item.lesson_date || null,
      turma: item.turma || "",
      subject: item.subject || "",
      topic: item.topic || "",
      summary: item.summary || "",
      homework: item.homework || "",
      teacher_user_id: item.teacherUserId || item.teacher_user_id || null,
      teacher_name: item.teacherName || item.teacher_name || ""
    };
  }

  function mapMenuFromRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      cycleId: item.cycle_id || item.cycleId || null,
      weekday: Number(item.weekday || 0),
      periodType: item.period_type || item.periodType || "custom",
      periodYear: Number(item.period_year || item.periodYear || new Date().getFullYear()),
      validFrom: item.valid_from || item.validFrom || "",
      validUntil: item.valid_until || item.validUntil || "",
      menuDate: item.menu_date || item.menuDate || "",
      title: item.title || "Cardápio do dia",
      status: item.status || "draft",
      targetTurmas: normalizeArray(item.target_turmas || item.targetTurmas).filter(Boolean),
      meals: normalizeArray(item.meals).filter(Boolean),
      notes: item.notes || "",
      allergens: item.allergens || "",
      authorUserId: item.author_user_id || item.authorUserId || null,
      authorName: item.author_name || item.authorName || "",
      authorEmail: item.author_email || item.authorEmail || "",
      createdAt: item.created_at || item.createdAt || null,
      updatedAt: item.updated_at || item.updatedAt || null
    };
  }

  function mapMenuToRemote(item) {
    if (!item || typeof item !== "object") return item;

    return {
      id: item.id || null,
      cycle_id: item.cycleId || item.cycle_id || null,
      weekday: Number(item.weekday || 0),
      period_type: item.periodType || item.period_type || "year",
      period_year: Number(item.periodYear || item.period_year || new Date().getFullYear()),
      valid_from: item.validFrom || item.valid_from || null,
      valid_until: item.validUntil || item.valid_until || null,
      menu_date: item.menuDate || item.menu_date || null,
      title: item.title || "Cardápio do dia",
      status: item.status || "draft",
      target_turmas: normalizeArray(item.targetTurmas || item.target_turmas).filter(Boolean),
      meals: normalizeArray(item.meals).filter(Boolean),
      notes: item.notes || "",
      allergens: item.allergens || "",
      author_user_id: item.authorUserId || item.author_user_id || null,
      author_name: item.authorName || item.author_name || "",
      author_email: item.authorEmail || item.author_email || ""
    };
  }

  function mapFromRemote(key, item) {
    if (key === "studentHealth") {
      return mapStudentHealthFromRemote(item);
    }

    if (key === "diario") {
      return mapDiaryFromRemote(item);
    }

    if (key === "notices") {
      return mapNoticeFromRemote(item);
    }

    if (key === "forms") {
      return mapFormFromRemote(item);
    }

    if (key === "formResponses") {
      return mapFormResponseFromRemote(item);
    }

    if (key === "activities") {
      return mapActivityFromRemote(item);
    }

    if (key === "activityCompletions") {
      return mapActivityCompletionFromRemote(item);
    }

    if (key === "menus") {
      return mapMenuFromRemote(item);
    }

    if (key === "calendarEvents") {
      return mapCalendarEventFromRemote(item);
    }

    if (key === "attendanceSessions") {
      return mapAttendanceSessionFromRemote(item);
    }

    if (key === "attendanceRecords") {
      return mapAttendanceRecordFromRemote(item);
    }

    if (key === "attendanceCompensations") {
      return mapAttendanceCompensationFromRemote(item);
    }

    if (key === "attendanceCompensationRequests") {
      return mapAttendanceCompensationRequestFromRemote(item);
    }

    if (key === "grades") {
      return mapGradeFromRemote(item);
    }

    if (key === "classJournal") {
      return mapClassJournalFromRemote(item);
    }

    return item;
  }

  function mapToRemote(key, item) {
    if (key === "studentHealth") {
      return mapStudentHealthToRemote(item);
    }

    if (key === "diario") {
      return mapDiaryToRemote(item);
    }

    if (key === "messages") {
      return mapMessageToRemote(item);
    }

    if (key === "notices") {
      return mapNoticeToRemote(item);
    }

    if (key === "forms") {
      return mapFormToRemote(item);
    }

    if (key === "formResponses") {
      return mapFormResponseToRemote(item);
    }

    if (key === "activities") {
      return mapActivityToRemote(item);
    }

    if (key === "activityCompletions") {
      return mapActivityCompletionToRemote(item);
    }

    if (key === "menus") {
      return mapMenuToRemote(item);
    }

    if (key === "calendarEvents") {
      return mapCalendarEventToRemote(item);
    }

    if (key === "attendanceSessions") {
      return mapAttendanceSessionToRemote(item);
    }

    if (key === "attendanceRecords") {
      return mapAttendanceRecordToRemote(item);
    }

    if (key === "attendanceCompensations") {
      return mapAttendanceCompensationToRemote(item);
    }

    if (key === "attendanceCompensationRequests") {
      return mapAttendanceCompensationRequestToRemote(item);
    }

    if (key === "grades") {
      return mapGradeToRemote(item);
    }

    if (key === "classJournal") {
      return mapClassJournalToRemote(item);
    }

    return item;
  }

  function getStorageKey(key) {
    return `agenda-gama-${key}`;
  }

  function getMigrationFlagKey(key) {
    return `agenda-gama-remote-migrated-${key}`;
  }

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }

    return `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function normalizeLocalItems(items) {
    return (items || []).map((item) => ({
      ...item,
      id: item.id || generateId()
    }));
  }

  function readLocal(key, seedData) {
    const raw = localStorage.getItem(getStorageKey(key));
    if (!raw) {
      const seededItems = normalizeLocalItems(seedData || []);
      localStorage.setItem(getStorageKey(key), JSON.stringify(seededItems));
      return seededItems;
    }

    try {
      const parsedItems = normalizeLocalItems(JSON.parse(raw));
      localStorage.setItem(getStorageKey(key), JSON.stringify(parsedItems));
      return parsedItems;
    } catch (error) {
      const fallbackItems = normalizeLocalItems(seedData || []);
      localStorage.setItem(getStorageKey(key), JSON.stringify(fallbackItems));
      return fallbackItems;
    }
  }

  function writeLocal(key, items) {
    localStorage.setItem(getStorageKey(key), JSON.stringify(normalizeLocalItems(items)));
  }

  function getTableName(key) {
    return TABLE_MAP[key] || key;
  }

  async function useRemote() {
    if (!window.AgendaGamaSupabase) return false;
    return await window.AgendaGamaSupabase.isConfigured();
  }

  async function migrateLocalToRemoteIfNeeded(key, seedData) {
    if (!MIGRATABLE_KEYS.has(key)) return;
    if (localStorage.getItem(getMigrationFlagKey(key)) === "done") return;

    const raw = localStorage.getItem(getStorageKey(key));
    if (!raw) {
      localStorage.setItem(getMigrationFlagKey(key), "done");
      return;
    }

    let localItems = [];
    try {
      localItems = normalizeLocalItems(JSON.parse(raw));
    } catch (error) {
      localStorage.setItem(getMigrationFlagKey(key), "done");
      return;
    }

    const seedIds = new Set(normalizeLocalItems(seedData || []).map((item) => item.id));
    const migratableItems = localItems.filter((item) => !seedIds.has(item.id));
    if (!migratableItems.length) {
      localStorage.setItem(getMigrationFlagKey(key), "done");
      return;
    }

    const remoteItems = await window.AgendaGamaSupabase.fetchTable(getTableName(key));
    const remoteIds = new Set((remoteItems || []).map((item) => item.id));

    const missingItems = migratableItems.filter(function (item) {
      return !remoteIds.has(item.id);
    });
    if (missingItems.length) {
      await window.AgendaGamaSupabase.saveRows(
        getTableName(key),
        missingItems.map(function (item) { return mapToRemote(key, item); })
      );
    }

    localStorage.setItem(getMigrationFlagKey(key), "done");
  }

  async function list(key, seedData) {
    if (!LOCAL_ONLY_KEYS.has(key) && await useRemote()) {
      try {
        await migrateLocalToRemoteIfNeeded(key, seedData);
        const remoteRows = await window.AgendaGamaSupabase.fetchTable(getTableName(key));
        const visibleRows = key === "alunos"
          ? remoteRows.filter(function (item) { return !item.archived_at; })
          : remoteRows;
        return visibleRows.map(function (item) {
          return mapFromRemote(key, item);
        });
      } catch (error) {
        if (REMOTE_REQUIRED_KEYS.has(key)) {
          throw error;
        }
        if (MIGRATABLE_KEYS.has(key)) {
          console.warn(`[Agenda Gama] Fallback local ativado para ${key}.`, error);
          return readLocal(key, seedData);
        }
        throw error;
      }
    }

    return readLocal(key, seedData);
  }

  async function getById(key, id, seedData) {
    if (!id) return null;

    if (!LOCAL_ONLY_KEYS.has(key) && await useRemote()) {
      try {
        return mapFromRemote(key, await window.AgendaGamaSupabase.fetchById(getTableName(key), id));
      } catch (error) {
        if (REMOTE_REQUIRED_KEYS.has(key)) {
          throw error;
        }
        if (MIGRATABLE_KEYS.has(key)) {
          console.warn(`[Agenda Gama] Fallback local ativado para ${key}.`, error);
          return readLocal(key, seedData).find((item) => item.id === id) || null;
        }
        throw error;
      }
    }

    return readLocal(key, seedData).find((item) => item.id === id) || null;
  }

  async function save(key, item, seedData) {
    if (!LOCAL_ONLY_KEYS.has(key) && await useRemote()) {
      try {
        return mapFromRemote(key, await window.AgendaGamaSupabase.saveRow(getTableName(key), mapToRemote(key, item)));
      } catch (error) {
        if (REMOTE_REQUIRED_KEYS.has(key)) {
          throw error;
        }
        if (!MIGRATABLE_KEYS.has(key)) {
          throw error;
        }
        console.warn(`[Agenda Gama] Salvando ${key} localmente por fallback.`, error);
      }
    }

    const items = readLocal(key, seedData);
    const nextItem = { ...item, id: item.id || generateId() };
    const itemIndex = items.findIndex((currentItem) => currentItem.id === nextItem.id);

    if (itemIndex >= 0) {
      items[itemIndex] = nextItem;
    } else {
      items.unshift(nextItem);
    }

    writeLocal(key, items);
    return nextItem;
  }

  async function insert(key, item) {
    if (LOCAL_ONLY_KEYS.has(key) || !await useRemote()) {
      throw new Error(`O registro de ${key} só pode ser enviado com conexão ao sistema.`);
    }
    const saved = await window.AgendaGamaSupabase.insertRow(getTableName(key), mapToRemote(key, item));
    return mapFromRemote(key, saved);
  }

  async function saveMany(key, incomingItems, seedData) {
    const itemsToSave = normalizeLocalItems(incomingItems || []);
    if (!itemsToSave.length) return [];

    if (!LOCAL_ONLY_KEYS.has(key) && await useRemote()) {
      try {
        const savedRows = await window.AgendaGamaSupabase.saveRows(
          getTableName(key),
          itemsToSave.map(function (item) { return mapToRemote(key, item); })
        );
        return savedRows.map(function (item) { return mapFromRemote(key, item); });
      } catch (error) {
        if (REMOTE_REQUIRED_KEYS.has(key) || !MIGRATABLE_KEYS.has(key)) throw error;
        console.warn(`[Agenda Gama] Salvando lote de ${key} localmente por fallback.`, error);
      }
    }

    const currentItems = readLocal(key, seedData);
    const incomingIds = new Set(itemsToSave.map(function (item) { return item.id; }));
    const nextItems = itemsToSave.concat(currentItems.filter(function (item) {
      return !incomingIds.has(item.id);
    }));
    writeLocal(key, nextItems);
    return itemsToSave;
  }

  async function remove(key, id, seedData) {
    if (!LOCAL_ONLY_KEYS.has(key) && await useRemote()) {
      try {
        await window.AgendaGamaSupabase.deleteRow(getTableName(key), id);
        return;
      } catch (error) {
        if (REMOTE_REQUIRED_KEYS.has(key)) {
          throw error;
        }
        if (!MIGRATABLE_KEYS.has(key)) {
          throw error;
        }
        console.warn(`[Agenda Gama] Removendo ${key} localmente por fallback.`, error);
      }
    }

    const items = readLocal(key, seedData).filter((item) => item.id !== id);
    writeLocal(key, items);
  }

  window.AgendaGamaDataStore = {
    list,
    getById,
    save,
    insert,
    saveMany,
    remove
  };
})();
