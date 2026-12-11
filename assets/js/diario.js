(function () {
  const DIARIO_SEED = [
    {
      id: "diario-demo-1",
      studentId: "aluno-demo-1",
      studentName: "Ana Clara Silva",
      turma: "5o Ano B",
      turno: "Tarde",
      category: "rotina",
      title: "Participacao e rotina",
      body: "Hoje a Ana participou bem das atividades, concluiu as tarefas em sala e manteve uma rotina tranquila durante o periodo.",
      photos: [],
      authorName: "Prof. Helena Souza",
      authorEmail: "professor@gama.edu.br",
      authorRole: "professores",
      targetMode: "students",
      recipientCount: 1,
      entryDate: "2026-05-04",
      createdAt: "2026-05-04T13:20:00.000Z",
      updatedAt: "2026-05-04T13:20:00.000Z"
    },
    {
      id: "diario-demo-2",
      studentId: "aluno-demo-2",
      studentName: "Pedro Henrique",
      turma: "1o Ano A",
      turno: "Manha",
      category: "atividade",
      title: "Atividade de leitura",
      body: "O Pedro se envolveu bastante na roda de leitura e compartilhou exemplos com a turma durante a atividade.",
      photos: [],
      authorName: "Prof. Helena Souza",
      authorEmail: "professor@gama.edu.br",
      authorRole: "professores",
      targetMode: "students",
      recipientCount: 1,
      entryDate: "2026-05-03",
      createdAt: "2026-05-03T15:10:00.000Z",
      updatedAt: "2026-05-03T15:10:00.000Z"
    }
  ];

  const CATEGORY_LABELS = {
    rotina: "Rotina",
    alimentacao: "Alimentacao",
    atividade: "Atividade",
    comportamento: "Comportamento",
    saude: "Saude"
  };

  const DATE_LABEL_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "full"
  });
  const TIME_LABEL_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  });

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function normalizeTurmaLabel(value) {
    return normalizeText(value)
      .replace(/\u00aa/g, "a")
      .replace(/\u00ba/g, "o");
  }

  function turmaMatches(left, right) {
    return normalizeTurmaLabel(left) === normalizeTurmaLabel(right);
  }

  function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
  }

  function normalizePersonName(value) {
    return normalizeText(value).replace(/^(prof|profa|professor|professora)\.?\s+/, "");
  }

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }

    return `diario-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function getTodayKey() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function formatDateLabel(value) {
    if (!value) return "-";
    try {
      return DATE_LABEL_FORMATTER.format(new Date(`${value}T00:00:00`));
    } catch (error) {
      return value;
    }
  }

  function formatDateTimeLabel(value) {
    if (!value) return "";
    try {
      const date = new Date(value);
      return `${date.toLocaleDateString("pt-BR")} - ${TIME_LABEL_FORMATTER.format(date)}`;
    } catch (error) {
      return value;
    }
  }

  function buildCategoryLabel(value) {
    return CATEGORY_LABELS[value] || "Registro";
  }

  function getSelectedValues(select) {
    if (!select) return [];
    return Array.from(select.selectedOptions || []).map(function (option) {
      return option.value;
    }).filter(Boolean);
  }

  function setSelectedValues(select, values) {
    if (!select) return;
    const expected = new Set(Array.isArray(values) ? values : []);
    Array.from(select.options || []).forEach(function (option) {
      option.selected = expected.has(option.value);
    });
  }

  function sortEntries(items) {
    return [...items].sort(function (left, right) {
      const leftTime = new Date(`${left.entryDate || "1970-01-01"}T00:00:00`).getTime();
      const rightTime = new Date(`${right.entryDate || "1970-01-01"}T00:00:00`).getTime();
      if (leftTime !== rightTime) {
        return rightTime - leftTime;
      }
      return new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime();
    });
  }

  function sortStudents(items) {
    return [...items].sort(function (left, right) {
      return String(left?.nome || "").localeCompare(String(right?.nome || ""), "pt-BR");
    });
  }

  function sortTurmas(items) {
    return [...items].sort(function (left, right) {
      return String(left?.nome || "").localeCompare(String(right?.nome || ""), "pt-BR");
    });
  }

  function ensureShellContent(callback) {
    if (document.getElementById("diario-form") || document.getElementById("diario-list")) {
      callback();
      return;
    }

    window.addEventListener("agenda-shell-ready", function handleReady() {
      window.removeEventListener("agenda-shell-ready", handleReady);
      callback();
    });
  }

  async function safeList(key, seedData) {
    try {
      return await window.AgendaGamaDataStore.list(key, seedData);
    } catch (error) {
      console.warn(`[Agenda Gama] Nao foi possivel carregar ${key} para o diario.`, error);
      return [];
    }
  }

  async function notifyDiaryRecipients(entries) {
    const validIds = (entries || []).map(function (entry) {
      return String(entry?.id || "").trim();
    }).filter(Boolean);

    if (!validIds.length || !window.AgendaGamaSupabase?.invokeFunction || !window.AgendaGamaAuth?.isSupabaseEnabled) {
      return;
    }

    if (!(await window.AgendaGamaAuth.isSupabaseEnabled())) {
      return;
    }

    try {
      await window.AgendaGamaSupabase.invokeFunction("send-push-notifications", {
        kind: "diary",
        entryIds: validIds
      });
    } catch (error) {
      console.warn("[Agenda Gama] Nao foi possivel disparar o push do diario.", error);
    }
  }

  async function loadDirectory() {
    const [turmas, alunos, responsaveis, professores, equipe] = await Promise.all([
      safeList("turmas", []),
      safeList("alunos", []),
      safeList("responsaveis", []),
      safeList("professores", []),
      safeList("equipe", [])
    ]);

    return {
      turmas: turmas || [],
      alunos: (alunos || []).filter(function (student) {
        return Number(student.ano_letivo || new Date().getFullYear()) === new Date().getFullYear();
      }),
      responsaveis: responsaveis || [],
      professores: professores || [],
      equipe: equipe || []
    };
  }

  function buildActorContext(session, directory) {
    const professor = (directory.professores || []).find(function (item) {
      return String(item.auth_user_id || "") === String(session?.userId || "")
        || normalizeEmail(item.email) === normalizeEmail(session?.email)
        || normalizePersonName(item.nome) === normalizePersonName(session?.name);
    }) || null;
    const responsavelRecords = (directory.responsaveis || []).filter(function (item) {
      return String(item.auth_user_id || "") === String(session?.userId || "")
        || normalizeEmail(item.email) === normalizeEmail(session?.email)
        || normalizePersonName(item.nome) === normalizePersonName(session?.name);
    });

    const professorTurmas = new Set();
    if (professor?.turmas) {
      String(professor.turmas || "")
        .split(",")
        .map(function (item) { return item.split(" - ")[0].trim(); })
        .filter(Boolean)
        .forEach(function (turma) {
          professorTurmas.add(turma);
        });
    }

    const linkedStudentIds = new Set();
    responsavelRecords.forEach(function (record) {
      if (record.aluno_id) {
        linkedStudentIds.add(record.aluno_id);
        return;
      }

      const student = (directory.alunos || []).find(function (item) {
        return normalizeText(item.nome) === normalizeText(record.aluno);
      }) || null;
      if (student?.id) {
        linkedStudentIds.add(student.id);
      }
    });

    return {
      professorTurmas: professorTurmas,
      responsavelRecords: responsavelRecords,
      linkedStudentIds: linkedStudentIds
    };
  }

  function getAccessibleStudents(session, actorContext, directory) {
    if (session.role === "administrador" || session.role === "funcionarios") {
      return sortStudents(directory.alunos || []);
    }

    if (session.role === "professores") {
      return sortStudents((directory.alunos || []).filter(function (student) {
        return Array.from(actorContext.professorTurmas).some(function (turma) {
          return turmaMatches(turma, student.turma);
        });
      }));
    }

    if (session.role === "responsaveis") {
      return sortStudents((directory.alunos || []).filter(function (student) {
        return actorContext.linkedStudentIds.has(student.id);
      }));
    }

    return [];
  }

  function getAccessibleTurmas(accessibleStudents, directory) {
    const turmaMap = new Map();

    accessibleStudents.forEach(function (student) {
      if (!student.turma) return;

      if (!turmaMap.has(student.turma)) {
        const matchedTurma = (directory.turmas || []).find(function (item) {
          return turmaMatches(item.nome, student.turma);
        }) || null;

        turmaMap.set(student.turma, {
          nome: student.turma,
          turno: student.turno || matchedTurma?.turno || ""
        });
      }
    });

    return sortTurmas(Array.from(turmaMap.values()));
  }

  function canCreateEntries(session) {
    return ["administrador", "funcionarios", "professores"].includes(session?.role);
  }

  function canEditEntry(session, entry) {
    if (!session || !entry) return false;
    if (session.role === "administrador" || session.role === "funcionarios") return true;
    return session.role === "professores" && normalizeEmail(session.email) === normalizeEmail(entry.authorEmail);
  }

  function canDeleteEntry(session) {
    return canCreateEntries(session) && session?.role !== "responsaveis";
  }

  function getResponsavelNamesByStudent(directory) {
    const namesMap = new Map();

    (directory.responsaveis || []).forEach(function (item) {
      const key = item.aluno_id || normalizeText(item.aluno);
      if (!key) return;
      if (!namesMap.has(key)) {
        namesMap.set(key, []);
      }
      namesMap.get(key).push(item.nome);
    });

    return namesMap;
  }

  function buildStudentOptions(students) {
    return students.map(function (student) {
      const label = `${student.nome} - ${student.turma || "Sem turma"}`;
      return `<option value="${escapeHtml(student.id)}">${escapeHtml(label)}</option>`;
    }).join("");
  }

  function buildTurmaOptions(turmas) {
    return turmas.map(function (turma) {
      const label = turma.turno ? `${turma.nome} - ${turma.turno}` : turma.nome;
      return `<option value="${escapeHtml(turma.nome)}">${escapeHtml(label)}</option>`;
    }).join("");
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ""));
      };
      reader.onerror = function () {
        reject(new Error("Nao foi possivel ler a imagem enviada."));
      };
      reader.readAsDataURL(file);
    });
  }

  function compressImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      const image = new Image();
      image.onload = function () {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(image.width || 1, image.height || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((image.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((image.height || 1) * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Nao foi possivel preparar a foto para envio."));
          return;
        }

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      image.onerror = function () {
        reject(new Error("A imagem enviada nao pode ser processada."));
      };
      image.src = dataUrl;
    });
  }

  async function buildPhotoRecord(file) {
    if (!file.type.startsWith("image/")) {
      throw new Error("Envie apenas arquivos de imagem.");
    }

    if (file.size > 6 * 1024 * 1024) {
      throw new Error("Cada foto deve ter no maximo 6 MB antes da compactacao.");
    }

    const dataUrl = await readFileAsDataUrl(file);
    const compressedUrl = await compressImage(dataUrl);

    return {
      id: generateId(),
      name: file.name,
      url: compressedUrl
    };
  }

  function buildPhotoGrid(photos) {
    const items = Array.isArray(photos) ? photos : [];
    if (!items.length) return "";

    return `
      <div class="diary-photo-grid">
        ${items.map(function (photo) {
          return `
            <a class="diary-photo" href="${escapeHtml(photo.url)}" target="_blank" rel="noreferrer">
              <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.name || "Foto do diario")}">
            </a>
          `;
        }).join("")}
      </div>
    `;
  }

  function buildBodyPreview(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (text.length <= 140) return text;
    return `${text.slice(0, 137)}...`;
  }

  function buildDiaryCard(entry, session, responsavelNamesMap) {
    const key = entry.studentId || normalizeText(entry.studentName);
    const responsavelNames = (responsavelNamesMap.get(key) || []).slice(0, 3);
    const responsavelSummary = responsavelNames.length
      ? responsavelNames.join(", ")
      : "Familia vinculada";

    return `
      <article class="diary-card diary-card-preview" data-diario-open-id="${escapeHtml(entry.id)}" tabindex="0" role="button" aria-label="Abrir registro de ${escapeHtml(entry.studentName)}">
        <div class="card-head diary-card-head">
          <div>
            <h3 class="card-title">${escapeHtml(entry.title || "Registro do dia")}</h3>
            <p class="diary-card-meta">${escapeHtml(entry.studentName)} - ${escapeHtml(entry.turma || "Sem turma")} - ${escapeHtml(buildCategoryLabel(entry.category))}</p>
          </div>
          <div class="diary-card-time">
            <strong>${escapeHtml(formatDateLabel(entry.entryDate))}</strong>
            <small>${escapeHtml(formatDateTimeLabel(entry.updatedAt || entry.createdAt))}</small>
          </div>
        </div>
        <div class="inline-tags">
          <span class="tag">${escapeHtml(buildCategoryLabel(entry.category))}</span>
          <span class="tag notice-tag-turma">${escapeHtml(entry.turma || "Sem turma")}</span>
          ${entry.photos?.length ? `<span class="tag">Fotos ${entry.photos.length}</span>` : ""}
          ${entry.batchId ? `<span class="tag">Envio em lote</span>` : ""}
        </div>
        <p class="diary-card-preview-body">${escapeHtml(buildBodyPreview(entry.body))}</p>
        <div class="diary-card-footer">
          <small><strong>Professor(a):</strong> ${escapeHtml(entry.authorName || "Equipe escolar")}</small>
          <small><strong>Responsaveis:</strong> ${escapeHtml(responsavelSummary)}</small>
        </div>
        <div class="diary-card-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-diario-open-id="${escapeHtml(entry.id)}">Abrir registro</button>
        </div>
      </article>
    `;
  }

  function buildDiaryView(entry, responsavelNamesMap) {
    const key = entry.studentId || normalizeText(entry.studentName);
    const responsavelNames = (responsavelNamesMap.get(key) || []).slice(0, 6);
    const responsavelSummary = responsavelNames.length
      ? responsavelNames.join(", ")
      : "Familia vinculada";

    return `
      <div class="card-head diary-card-head">
        <div>
          <h3 class="card-title">${escapeHtml(entry.title || "Registro do dia")}</h3>
          <p class="diary-card-meta">${escapeHtml(entry.studentName)} - ${escapeHtml(entry.turma || "Sem turma")} - ${escapeHtml(buildCategoryLabel(entry.category))}</p>
        </div>
        <div class="diary-card-time">
          <strong>${escapeHtml(formatDateLabel(entry.entryDate))}</strong>
          <small>${escapeHtml(formatDateTimeLabel(entry.updatedAt || entry.createdAt))}</small>
        </div>
      </div>
      <div class="inline-tags">
        <span class="tag">${escapeHtml(buildCategoryLabel(entry.category))}</span>
        <span class="tag notice-tag-turma">${escapeHtml(entry.turma || "Sem turma")}</span>
        ${entry.photos?.length ? `<span class="tag">Fotos ${entry.photos.length}</span>` : ""}
        ${entry.batchId ? `<span class="tag">Envio em lote</span>` : ""}
      </div>
      <p class="diary-card-body">${escapeHtml(entry.body)}</p>
      ${buildPhotoGrid(entry.photos)}
      <div class="diary-card-footer">
        <small><strong>Professor(a):</strong> ${escapeHtml(entry.authorName || "Equipe escolar")}</small>
        <small><strong>Responsaveis:</strong> ${escapeHtml(responsavelSummary)}</small>
      </div>
    `;
  }

  function mountDiario() {
    async function init(session) {
      if (!session || !window.AgendaGamaDataStore) {
        return;
      }

      const refs = {
        openEditor: document.getElementById("diario-open-editor"),
        openHelp: document.getElementById("diario-open-help"),
        modal: document.getElementById("diario-editor-modal"),
        viewModal: document.getElementById("diario-view-modal"),
        helpModal: document.getElementById("diario-help-modal"),
        form: document.getElementById("diario-form"),
        feedback: document.getElementById("diario-feedback"),
        boardFeedback: document.getElementById("diario-board-feedback"),
        targetMode: document.getElementById("diario-target-mode"),
        studentsField: document.getElementById("diario-students-field"),
        studentTurmaFilter: document.getElementById("diario-student-turma-filter"),
        studentTargetsField: document.getElementById("diario-students-target-field"),
        turmasField: document.getElementById("diario-turmas-field"),
        studentTargets: document.getElementById("diario-students-target"),
        turmaTargets: document.getElementById("diario-turmas-target"),
        targetSummary: document.getElementById("diario-target-summary"),
        recordsList: document.getElementById("diario-records-list"),
        recordsCount: document.getElementById("diario-records-count"),
        recordsHint: document.getElementById("diario-records-hint"),
        addRecord: document.getElementById("diario-add-record"),
        category: document.getElementById("diario-category"),
        entryDate: document.getElementById("diario-date"),
        title: document.getElementById("diario-title"),
        body: document.getElementById("diario-body"),
        photoInput: document.getElementById("diario-photos"),
        uploadList: document.getElementById("diario-upload-list"),
        uploadHint: document.getElementById("diario-upload-hint"),
        cancel: document.getElementById("diario-cancel"),
        close: document.getElementById("diario-editor-close"),
        helpClose: document.getElementById("diario-help-close"),
        viewClose: document.getElementById("diario-view-close"),
        viewContent: document.getElementById("diario-view-content"),
        viewActions: document.getElementById("diario-view-actions"),
        viewEdit: document.getElementById("diario-view-edit"),
        viewDelete: document.getElementById("diario-view-delete"),
        list: document.getElementById("diario-list"),
        empty: document.getElementById("diario-empty"),
        total: document.getElementById("diario-stat-total"),
        today: document.getElementById("diario-stat-today"),
        students: document.getElementById("diario-stat-students"),
        search: document.getElementById("diario-search"),
        filterStudent: document.getElementById("diario-filter-student"),
        filterCategory: document.getElementById("diario-filter-category"),
        accessPanel: document.getElementById("diario-access-panel"),
        editorPanel: document.getElementById("diario-editor-panel"),
        editorTitle: document.getElementById("diario-editor-title"),
        editorDescription: document.getElementById("diario-editor-description")
      };

      if (!refs.list || !refs.form) return;

      function mountModalPortal(modal) {
        if (!modal || modal.parentElement === document.body) return;
        document.body.appendChild(modal);
      }

      mountModalPortal(refs.modal);
      mountModalPortal(refs.viewModal);
      mountModalPortal(refs.helpModal);

      const directory = await loadDirectory();
      const actorContext = buildActorContext(session, directory);
      const accessibleStudents = getAccessibleStudents(session, actorContext, directory);
      const accessibleTurmas = getAccessibleTurmas(accessibleStudents, directory);
      const responsavelNamesMap = getResponsavelNamesByStudent(directory);

      const state = {
        entries: await window.AgendaGamaDataStore.list("diario", DIARIO_SEED),
        editingId: null,
        viewingId: null,
        focusedEntryId: new URLSearchParams(window.location.search).get("entry") || "",
        searchTerm: "",
        selectedStudentId: "all",
        selectedCategory: "all",
        selectedStudentTurma: "all",
        pendingPhotos: []
      };

      async function reloadEntries() {
        state.entries = await window.AgendaGamaDataStore.list("diario", DIARIO_SEED);
        render();
      }

      function setFeedback(message, type) {
        if (!refs.feedback) return;
        refs.feedback.textContent = message || "";
        refs.feedback.className = type ? `feedback ${type}` : "feedback";
      }

      function setBoardFeedback(message, type) {
        if (!refs.boardFeedback) return;
        refs.boardFeedback.textContent = message || "";
        refs.boardFeedback.className = type ? `feedback ${type}` : "feedback";
      }

      function setEditorModalState(isOpen) {
        if (!refs.modal) return;
        refs.modal.hidden = !isOpen;
        syncBodyModalState();
      }

      function syncBodyModalState() {
        const isAnyModalOpen = Boolean(refs.modal && !refs.modal.hidden)
          || Boolean(refs.viewModal && !refs.viewModal.hidden)
          || Boolean(refs.helpModal && !refs.helpModal.hidden);
        document.body.classList.toggle("app-modal-open", isAnyModalOpen);
        const shellRoot = document.getElementById("app-shell");
        if (shellRoot) {
          shellRoot.setAttribute("aria-hidden", String(isAnyModalOpen));
          if ("inert" in shellRoot) {
            shellRoot.inert = isAnyModalOpen;
          }
        }
      }

      function setViewModalState(isOpen) {
        if (!refs.viewModal) return;
        refs.viewModal.hidden = !isOpen;
        syncBodyModalState();
      }

      function resetModalScroll(modal) {
        if (!modal) return;
        modal.scrollTop = 0;
        const dialog = modal.querySelector(".app-modal-dialog, .app-modal-dialog-wide");
        if (dialog) {
          dialog.scrollTop = 0;
        }
      }

      function setHelpModalState(isOpen) {
        if (!refs.helpModal) return;
        refs.helpModal.hidden = !isOpen;
        syncBodyModalState();
      }

      function syncViewUrl(entryId) {
        if (!window.history?.replaceState) return;
        const nextUrl = new URL(window.location.href);
        if (entryId) {
          nextUrl.searchParams.set("entry", entryId);
        } else {
          nextUrl.searchParams.delete("entry");
        }
        window.history.replaceState({}, "", nextUrl.toString());
      }

      function markEntrySeen(entry) {
        if (session.role !== "responsaveis" || !entry || !window.AgendaGamaApp?.markDiaryEntriesSeen) {
          return;
        }

        window.AgendaGamaApp.markDiaryEntriesSeen(session, [entry]);
      }

      function getStudentChoices() {
        if (state.selectedStudentTurma === "all") {
          return accessibleStudents;
        }

        return accessibleStudents.filter(function (student) {
          return turmaMatches(student.turma, state.selectedStudentTurma);
        });
      }

      function getResolvedTargetStudents() {
        if (state.editingId || refs.targetMode.value === "students") {
          const selectedIds = new Set(getSelectedValues(refs.studentTargets));
          return getStudentChoices().filter(function (student) {
            return selectedIds.has(student.id);
          });
        }

        const selectedTurmas = new Set(getSelectedValues(refs.turmaTargets));
        return accessibleStudents.filter(function (student) {
          return Array.from(selectedTurmas).some(function (turma) {
            return turmaMatches(turma, student.turma);
          });
        });
      }

      function renderTargetSummary() {
        if (!refs.targetSummary) return;

        const selectedStudents = getResolvedTargetStudents();
        const selectedTurmas = getSelectedValues(refs.turmaTargets);

        if (state.editingId) {
          refs.targetSummary.textContent = selectedStudents.length
            ? `Edicao individual para ${selectedStudents[0].nome}.`
            : "Esse registro esta sem um aluno valido no momento.";
          return;
        }

        if (refs.targetMode.value === "students") {
          const turmaPrefix = state.selectedStudentTurma !== "all"
            ? `Turma ${state.selectedStudentTurma}: `
            : "";
          refs.targetSummary.textContent = selectedStudents.length
            ? `${turmaPrefix}${selectedStudents.length} aluno(s) receberao este registro.`
            : turmaPrefix
              ? `Turma ${state.selectedStudentTurma} selecionada. Escolha um ou mais alunos.`
              : "Selecione uma turma e um ou mais alunos para enviar o diario.";
          return;
        }

        refs.targetSummary.textContent = selectedTurmas.length
          ? `${selectedTurmas.length} turma(s) selecionada(s), alcancando ${selectedStudents.length} aluno(s).`
          : "Selecione uma ou mais turmas para enviar o diario completo.";
      }

      function syncTargetFields() {
        const studentMode = state.editingId || refs.targetMode.value === "students";
        refs.studentsField.hidden = !studentMode;
        refs.studentTargetsField.hidden = !studentMode;
        refs.turmasField.hidden = studentMode;
        refs.targetMode.disabled = Boolean(state.editingId);
        refs.studentTargets.required = studentMode;
        refs.turmaTargets.required = !studentMode;
        refs.turmaTargets.disabled = studentMode;
        renderTargetSummary();
      }

      function getRecordBlocks() {
        return Array.from(refs.recordsList?.querySelectorAll("[data-diario-record]") || []);
      }

      function getRecordDrafts() {
        return getRecordBlocks().map(function (block) {
          return {
            category: String(block.querySelector("[data-diario-record-category]")?.value || "rotina"),
            title: String(block.querySelector("[data-diario-record-title]")?.value || "").trim(),
            body: String(block.querySelector("[data-diario-record-body]")?.value || "").trim()
          };
        });
      }

      function syncRecordComposer() {
        const blocks = getRecordBlocks();
        const selectedCategories = blocks.map(function (block) {
          return block.querySelector("[data-diario-record-category]")?.value || "";
        });

        blocks.forEach(function (block, index) {
          const select = block.querySelector("[data-diario-record-category]");
          const number = block.querySelector(".diary-record-number");
          if (number) number.textContent = String(index + 1);
          Array.from(select?.options || []).forEach(function (option) {
            option.disabled = option.value !== select.value && selectedCategories.includes(option.value);
          });
        });

        if (refs.recordsCount) {
          refs.recordsCount.textContent = blocks.length === 1 ? "1 registro" : `${blocks.length} registros`;
        }
        if (refs.recordsHint) {
          refs.recordsHint.textContent = blocks.length === 1
            ? "Adicione outra categoria se precisar registrar mais de um tipo de ocorrencia."
            : `${blocks.length} tipos serao enviados juntos para os mesmos alunos, na mesma data.`;
        }
        if (refs.addRecord) {
          refs.addRecord.disabled = blocks.length >= Object.keys(CATEGORY_LABELS).length;
        }
      }

      function clearAdditionalRecords() {
        getRecordBlocks().slice(1).forEach(function (block) {
          block.remove();
        });
        syncRecordComposer();
      }

      function addRecordBlock() {
        if (!refs.recordsList || state.editingId) return;

        const usedCategories = new Set(getRecordDrafts().map(function (record) {
          return record.category;
        }));
        const nextCategory = Object.keys(CATEGORY_LABELS).find(function (category) {
          return !usedCategories.has(category);
        });

        if (!nextCategory) {
          setFeedback("Todos os tipos de registro ja foram adicionados.", "error");
          return;
        }

        const block = document.createElement("article");
        block.className = "diary-record-block";
        block.setAttribute("data-diario-record", "");
        block.innerHTML = `
          <div class="diary-record-header">
            <strong>Registro adicional</strong>
            <div class="diary-record-header-actions">
              <span class="diary-record-number"></span>
              <button type="button" class="btn btn-secondary btn-sm diary-record-remove" data-diario-remove-record>Remover</button>
            </div>
          </div>
          <label class="field">
            <span>Categoria</span>
            <select data-diario-record-category>
              ${Object.entries(CATEGORY_LABELS).map(function ([value, label]) {
                return `<option value="${escapeHtml(value)}"${value === nextCategory ? " selected" : ""}>${escapeHtml(label)}</option>`;
              }).join("")}
            </select>
          </label>
          <label class="field">
            <span>Titulo</span>
            <input type="text" maxlength="100" placeholder="Ex.: Observacao sobre alimentacao" data-diario-record-title required>
          </label>
          <label class="field">
            <span>Mensagem</span>
            <textarea rows="4" placeholder="Descreva este registro." data-diario-record-body required></textarea>
          </label>
        `;
        refs.recordsList.appendChild(block);
        syncRecordComposer();
        setFeedback("Novo tipo adicionado. Preencha o titulo e a mensagem.", "success");
        block.querySelector("[data-diario-record-title]")?.focus();
      }

      function resetForm(options) {
        const keepFeedback = Boolean(options?.keepFeedback);
        state.editingId = null;
        state.pendingPhotos = [];
        refs.form.reset();
        clearAdditionalRecords();
        refs.entryDate.value = getTodayKey();
        refs.targetMode.value = "students";
        refs.category.value = "rotina";
        if (refs.addRecord) refs.addRecord.hidden = false;
        state.selectedStudentTurma = "all";
        if (refs.studentTurmaFilter) {
          refs.studentTurmaFilter.value = "all";
        }
        renderStudentTargetOptions([]);
        setSelectedValues(refs.studentTargets, []);
        setSelectedValues(refs.turmaTargets, []);
        refs.cancel.hidden = true;
        refs.editorTitle.textContent = canCreateEntries(session) ? "Novo registro do dia" : "Registros do dia";
        if (refs.editorDescription) {
          refs.editorDescription.textContent = "Envie um registro para um aluno especifico, varios alunos ou uma turma inteira.";
        }
        renderUploadPreview();
        syncRecordComposer();
        syncTargetFields();
        if (!keepFeedback) {
          setFeedback("", "");
        }
      }

      function closeEditor(options) {
        resetForm(options);
        setEditorModalState(false);
        syncBodyModalState();
      }

      function openView(entry, options) {
        if (!entry || !refs.viewContent) return;

        const settings = options || {};
        state.viewingId = entry.id;
        state.focusedEntryId = entry.id;
        refs.viewContent.innerHTML = buildDiaryView(entry, responsavelNamesMap);
        const allowEdit = canEditEntry(session, entry);
        const allowDelete = canDeleteEntry(session);
        if (refs.viewActions) {
          refs.viewActions.hidden = !allowEdit && !allowDelete;
        }
        if (refs.viewEdit) {
          refs.viewEdit.hidden = !allowEdit;
        }
        if (refs.viewDelete) {
          refs.viewDelete.hidden = !allowDelete;
        }
        markEntrySeen(entry);
        if (settings.syncUrl !== false) {
          syncViewUrl(entry.id);
        }
        setViewModalState(true);
        window.requestAnimationFrame(function () {
          resetModalScroll(refs.viewModal);
          refs.viewClose?.focus?.({ preventScroll: true });
        });
      }

      function closeView(options) {
        const settings = options || {};
        state.viewingId = null;
        state.focusedEntryId = "";
        if (refs.viewContent) {
          refs.viewContent.innerHTML = "";
        }
        if (refs.viewActions) {
          refs.viewActions.hidden = true;
        }
        if (refs.viewEdit) {
          refs.viewEdit.hidden = true;
        }
        if (refs.viewDelete) {
          refs.viewDelete.hidden = true;
        }
        if (settings.syncUrl !== false) {
          syncViewUrl("");
        }
        setViewModalState(false);
      }

      function openEntryById(entryId, options) {
        if (!entryId) return false;

        const accessibleIds = new Set(accessibleStudents.map(function (student) { return student.id; }));
        const entry = sortEntries(state.entries).find(function (item) {
          return String(item?.id || "") === String(entryId) && accessibleIds.has(item.studentId);
        }) || null;

        if (!entry) return false;
        openView(entry, options);
        return true;
      }

      function applyRequestedEntry() {
        const requestedEntryId = state.focusedEntryId || new URLSearchParams(window.location.search).get("entry") || "";
        if (!requestedEntryId) return;

        const opened = openEntryById(requestedEntryId, { syncUrl: false });
        if (!opened) {
          state.focusedEntryId = "";
          syncViewUrl("");
        }
      }

      function openHelp() {
        setHelpModalState(true);
      }

      function closeHelp() {
        setHelpModalState(false);
      }

      function renderUploadPreview() {
        const photos = state.pendingPhotos || [];
        refs.uploadHint.textContent = photos.length
          ? `${photos.length} foto(s) pronta(s) para envio.`
          : "Voce pode anexar ate 4 fotos. Em um envio com varios tipos, elas aparecerao em todos os registros.";
        refs.uploadList.hidden = photos.length === 0;
        refs.uploadList.innerHTML = photos.map(function (photo) {
          return `
            <div class="diary-upload-item">
              <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.name || "Foto")}">
              <div>
                <strong>${escapeHtml(photo.name || "Foto")}</strong>
                <small>Pronta para envio</small>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-diario-remove-photo="${escapeHtml(photo.id)}">Remover</button>
            </div>
          `;
        }).join("");
      }

      function getVisibleEntries() {
        const accessibleIds = new Set(accessibleStudents.map(function (student) { return student.id; }));
        return sortEntries(state.entries).filter(function (entry) {
          if (!accessibleIds.has(entry.studentId)) return false;

          if (state.selectedStudentId !== "all" && entry.studentId !== state.selectedStudentId) {
            return false;
          }

          if (state.selectedCategory !== "all" && entry.category !== state.selectedCategory) {
            return false;
          }

          const query = normalizeText(state.searchTerm);
          if (!query) return true;

          const haystack = [
            entry.title,
            entry.body,
            entry.studentName,
            entry.turma,
            entry.authorName,
            buildCategoryLabel(entry.category)
          ].map(normalizeText).join(" ");

          return haystack.includes(query);
        });
      }

      function renderStats(visibleEntries) {
        refs.total.textContent = String(visibleEntries.length);
        refs.today.textContent = String(visibleEntries.filter(function (entry) {
          return entry.entryDate === getTodayKey();
        }).length);
        refs.students.textContent = String(accessibleStudents.length);
      }

      function markAccessibleEntriesSeen() {
        if (session.role !== "responsaveis" || !window.AgendaGamaApp?.markDiaryEntriesSeen) {
          return;
        }

        const accessibleIds = new Set(accessibleStudents.map(function (student) { return student.id; }));
        const accessibleEntries = sortEntries(state.entries).filter(function (entry) {
          return accessibleIds.has(entry.studentId);
        });

        window.AgendaGamaApp.markDiaryEntriesSeen(session, accessibleEntries);
      }

      function renderAccessPanel() {
        if (!refs.accessPanel) return;

        if (canCreateEntries(session)) {
          refs.accessPanel.innerHTML = `
            <div class="stack-sm">
              <p class="muted">Os registros enviados aqui ficam visiveis no diario do responsavel vinculado ao aluno selecionado.</p>
              <ul class="feature-list">
                <li>Selecione apenas alunos das turmas que voce pode atender.</li>
                <li>Voce pode enviar o mesmo diario para varios alunos de uma vez.</li>
                <li>Use "Adicionar outro tipo" para incluir alimentacao, comportamento ou outras categorias no mesmo envio.</li>
                <li>Tambem e possivel selecionar uma ou mais turmas inteiras para distribuir o registro.</li>
              </ul>
            </div>
          `;
          return;
        }

        refs.accessPanel.innerHTML = `
          <div class="stack-sm">
            <p class="muted">Aqui voce acompanha os registros enviados pela escola sobre a rotina do seu filho.</p>
            <ul class="feature-list">
              <li>Os cards mostram o aluno, a turma e a data do registro.</li>
              <li>Fotos aparecem dentro do proprio diario quando forem enviadas pelo professor.</li>
              <li>Use os filtros para localizar registros antigos mais rapido.</li>
            </ul>
          </div>
        `;
      }

      function render() {
        const visibleEntries = getVisibleEntries();
        refs.empty.hidden = visibleEntries.length > 0;
        refs.list.innerHTML = visibleEntries.map(function (entry) {
          return buildDiaryCard(entry, session, responsavelNamesMap);
        }).join("");
        renderStats(visibleEntries);
        markAccessibleEntriesSeen();
      }

      function renderStudentTargetOptions(selectedValues) {
        const choices = getStudentChoices();
        const nextSelectedValues = Array.isArray(selectedValues)
          ? selectedValues
          : getSelectedValues(refs.studentTargets);

        refs.studentTargets.innerHTML = buildStudentOptions(choices);
        setSelectedValues(refs.studentTargets, nextSelectedValues.filter(function (value) {
          return choices.some(function (student) {
            return student.id === value;
          });
        }));
        refs.studentTargets.size = Math.min(Math.max(choices.length, 4), 8);
        refs.studentTargets.disabled = choices.length === 0;
      }

      function populateTargetOptions() {
        refs.studentTurmaFilter.innerHTML = ['<option value="all">Todas as turmas</option>'].concat(accessibleTurmas.map(function (turma) {
          const label = turma.turno ? `${turma.nome} - ${turma.turno}` : turma.nome;
          return `<option value="${escapeHtml(turma.nome)}">${escapeHtml(label)}</option>`;
        })).join("");
        refs.turmaTargets.innerHTML = buildTurmaOptions(accessibleTurmas);
        refs.filterStudent.innerHTML = ['<option value="all">Todos os alunos</option>'].concat(accessibleStudents.map(function (student) {
          return `<option value="${escapeHtml(student.id)}">${escapeHtml(`${student.nome} - ${student.turma || "Sem turma"}`)}</option>`;
        })).join("");

        renderStudentTargetOptions([]);
        refs.turmaTargets.size = Math.min(Math.max(accessibleTurmas.length, 3), 6);
      }

      function openEditor(entry) {
        if (!canCreateEntries(session)) return;

        closeView();
        closeHelp();
        setEditorModalState(true);
        state.editingId = entry?.id || null;
        clearAdditionalRecords();
        refs.editorTitle.textContent = entry ? "Editar registro do dia" : "Novo registro do dia";
        if (refs.editorDescription) {
          refs.editorDescription.textContent = entry
            ? "A edicao continua vinculada apenas ao aluno desse registro."
            : "Envie um registro para um aluno especifico, varios alunos ou uma turma inteira.";
        }
        refs.targetMode.value = "students";
        state.selectedStudentTurma = entry?.turma || "all";
        if (refs.studentTurmaFilter) {
          refs.studentTurmaFilter.value = state.selectedStudentTurma;
        }
        renderStudentTargetOptions(entry?.studentId ? [entry.studentId] : []);
        setSelectedValues(refs.turmaTargets, []);
        refs.category.value = entry?.category || "rotina";
        if (refs.addRecord) refs.addRecord.hidden = Boolean(entry);
        refs.entryDate.value = entry?.entryDate || getTodayKey();
        refs.title.value = entry?.title || "";
        refs.body.value = entry?.body || "";
        state.pendingPhotos = Array.isArray(entry?.photos) ? entry.photos.map(function (photo) { return ({ ...photo }); }) : [];
        refs.cancel.hidden = !entry;
        renderUploadPreview();
        syncRecordComposer();
        syncTargetFields();
        setFeedback("", "");
        window.requestAnimationFrame(function () {
          resetModalScroll(refs.modal);
          refs.body.focus();
        });
      }

      refs.list.addEventListener("click", async function (event) {
        const openButton = event.target.closest("[data-diario-open-id]");
        if (openButton) {
          const entry = state.entries.find(function (item) { return item.id === openButton.dataset.diarioOpenId; }) || null;
          if (entry) {
            openView(entry);
          }
          return;
        }

        const editButton = event.target.closest("[data-diario-edit-id]");
        if (editButton) {
          const entry = state.entries.find(function (item) { return item.id === editButton.dataset.diarioEditId; }) || null;
          if (entry) {
            openEditor(entry);
          }
          return;
        }

        const removeButton = event.target.closest("[data-diario-remove-id]");
        if (!removeButton) return;

        state.entries = state.entries.filter(function (item) { return item.id !== removeButton.dataset.diarioRemoveId; });
        await window.AgendaGamaDataStore.remove("diario", removeButton.dataset.diarioRemoveId, DIARIO_SEED);
        if (state.editingId === removeButton.dataset.diarioRemoveId) {
          closeEditor();
        }
        if (state.viewingId === removeButton.dataset.diarioRemoveId) {
          closeView();
        }
        setBoardFeedback("Registro excluido com sucesso.", "success");
        render();
      });

      refs.list.addEventListener("keydown", function (event) {
        const card = event.target.closest("[data-diario-open-id]");
        if (!card) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        const entry = state.entries.find(function (item) { return item.id === card.dataset.diarioOpenId; }) || null;
        if (entry) {
          openView(entry);
        }
      });

      refs.uploadList.addEventListener("click", function (event) {
        const removeButton = event.target.closest("[data-diario-remove-photo]");
        if (!removeButton) return;

        state.pendingPhotos = state.pendingPhotos.filter(function (photo) {
          return photo.id !== removeButton.dataset.diarioRemovePhoto;
        });
        renderUploadPreview();
      });

      refs.addRecord?.addEventListener("click", function () {
        addRecordBlock();
      });

      refs.recordsList?.addEventListener("click", function (event) {
        const removeButton = event.target.closest("[data-diario-remove-record]");
        if (!removeButton) return;
        removeButton.closest("[data-diario-record]")?.remove();
        syncRecordComposer();
        setFeedback("Registro adicional removido.", "success");
      });

      refs.recordsList?.addEventListener("change", function (event) {
        if (!event.target.closest("[data-diario-record-category]")) return;
        syncRecordComposer();
      });

      refs.photoInput.addEventListener("change", async function () {
        const files = Array.from(refs.photoInput.files || []);
        refs.photoInput.value = "";
        if (!files.length) return;

        if ((state.pendingPhotos.length + files.length) > 4) {
          setFeedback("Envie no maximo 4 fotos por registro.", "error");
        }

        const allowedFiles = files.slice(0, Math.max(0, 4 - state.pendingPhotos.length));
        if (!allowedFiles.length) return;

        try {
          const nextPhotos = [];
          for (const file of allowedFiles) {
            nextPhotos.push(await buildPhotoRecord(file));
          }
          state.pendingPhotos = state.pendingPhotos.concat(nextPhotos);
          renderUploadPreview();
          setFeedback("Foto adicionada ao registro.", "success");
        } catch (error) {
          setFeedback(error instanceof Error ? error.message : "Nao foi possivel anexar a foto.", "error");
        }
      });

      refs.form.addEventListener("submit", async function (event) {
        event.preventDefault();

        const targetStudents = getResolvedTargetStudents();
        if (!targetStudents.length) {
          setFeedback("Selecione pelo menos um aluno ou uma turma com alunos para enviar o diario.", "error");
          return;
        }

        if (state.editingId && targetStudents.length !== 1) {
          setFeedback("Na edicao, mantenha apenas um aluno selecionado para esse registro.", "error");
          return;
        }

        const recordDrafts = getRecordDrafts();
        if (!recordDrafts.length || recordDrafts.some(function (record) { return !record.title || !record.body; })) {
          setFeedback("Preencha o titulo e a mensagem de todos os registros antes de enviar.", "error");
          return;
        }

        const distinctCategories = new Set(recordDrafts.map(function (record) { return record.category; }));
        if (distinctCategories.size !== recordDrafts.length) {
          setFeedback("Escolha uma categoria diferente para cada registro deste envio.", "error");
          return;
        }

        const submitButton = refs.form.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;

        try {
          const timestamp = new Date().toISOString();
          const selectedTurmas = refs.targetMode.value === "turmas"
            ? getSelectedValues(refs.turmaTargets)
            : Array.from(new Set(targetStudents.map(function (student) { return student.turma; }).filter(Boolean)));
          const editingEntry = state.editingId
            ? state.entries.find(function (item) { return item.id === state.editingId; }) || null
            : null;
          const batchId = state.editingId
            ? (editingEntry?.batchId || null)
            : (targetStudents.length > 1 || recordDrafts.length > 1 ? generateId() : null);

          const payloadEntries = recordDrafts.flatMap(function (record, recordIndex) {
            return targetStudents.map(function (student, studentIndex) {
              const isEditingEntry = recordIndex === 0 && studentIndex === 0 && editingEntry;
              return {
                id: isEditingEntry ? editingEntry.id : generateId(),
                batchId: batchId,
                studentId: student.id,
                studentName: student.nome,
                turma: student.turma || "",
                turno: student.turno || "",
                category: record.category,
                title: record.title,
                body: record.body,
                photos: state.pendingPhotos.map(function (photo) { return ({ ...photo }); }),
                authorName: session.name,
                authorEmail: normalizeEmail(session.email),
                authorRole: session.role,
                targetMode: state.editingId ? "students" : refs.targetMode.value,
                recipientCount: targetStudents.length,
                targetTurmas: selectedTurmas,
                entryDate: refs.entryDate.value || getTodayKey(),
                createdAt: isEditingEntry
                  ? (editingEntry.createdAt || timestamp)
                  : timestamp,
                updatedAt: timestamp
              };
            });
          });

          const savedEntries = await window.AgendaGamaDataStore.saveMany("diario", payloadEntries, DIARIO_SEED);

          const savedIds = new Set(savedEntries.map(function (entry) { return entry.id; }));
          state.entries = sortEntries(savedEntries.concat(state.entries.filter(function (entry) {
            return !savedIds.has(entry.id);
          })));
          await notifyDiaryRecipients(savedEntries);

          const successMessage = state.editingId
            ? "Registro atualizado com sucesso."
            : recordDrafts.length > 1
              ? `${recordDrafts.length} tipos de registro enviados para ${targetStudents.length} aluno(s).`
              : refs.targetMode.value === "turmas"
                ? `Registro enviado para ${targetStudents.length} aluno(s) das turmas selecionadas.`
                : `Registro enviado para ${targetStudents.length} aluno(s) com sucesso.`;

          closeEditor();
          setBoardFeedback(successMessage, "success");
          render();
        } catch (error) {
          setFeedback(
            error?.message || "Nao foi possivel sincronizar o registro. Verifique sua conexao e tente novamente.",
            "error"
          );
        } finally {
          if (submitButton) submitButton.disabled = false;
        }
      });

      refs.cancel.addEventListener("click", function () {
        closeEditor();
      });

      refs.openEditor?.addEventListener("click", function () {
        openEditor(null);
      });

      refs.openHelp?.addEventListener("click", function () {
        openHelp();
      });

      refs.close?.addEventListener("click", function () {
        closeEditor();
      });

      refs.helpClose?.addEventListener("click", function () {
        closeHelp();
      });

      refs.viewClose?.addEventListener("click", function () {
        closeView();
      });

      refs.modal?.addEventListener("click", function (event) {
        if (!event.target.closest("[data-diario-close-modal]")) return;
        closeEditor();
      });

      refs.viewModal?.addEventListener("click", function (event) {
        if (!event.target.closest("[data-diario-close-view]")) return;
        closeView();
      });

      refs.helpModal?.addEventListener("click", function (event) {
        if (!event.target.closest("[data-diario-close-help]")) return;
        closeHelp();
      });

      refs.viewEdit?.addEventListener("click", function () {
        const entry = state.entries.find(function (item) { return item.id === state.viewingId; }) || null;
        if (entry && canEditEntry(session, entry)) {
          openEditor(entry);
        }
      });

      refs.viewDelete?.addEventListener("click", async function () {
        const entryId = state.viewingId;
        if (!entryId || !canDeleteEntry(session)) return;
        state.entries = state.entries.filter(function (item) { return item.id !== entryId; });
        await window.AgendaGamaDataStore.remove("diario", entryId, DIARIO_SEED);
        closeView();
        if (state.editingId === entryId) {
          closeEditor();
        }
        setBoardFeedback("Registro excluido com sucesso.", "success");
        render();
      });

      refs.targetMode.addEventListener("change", function () {
        syncTargetFields();
      });

      refs.studentTurmaFilter.addEventListener("change", function () {
        state.selectedStudentTurma = refs.studentTurmaFilter.value;
        renderStudentTargetOptions([]);
        renderTargetSummary();
      });

      refs.studentTargets.addEventListener("change", function () {
        renderTargetSummary();
      });

      refs.turmaTargets.addEventListener("change", function () {
        renderTargetSummary();
      });

      refs.search.addEventListener("input", function () {
        state.searchTerm = refs.search.value;
        render();
      });

      refs.filterStudent.addEventListener("change", function () {
        state.selectedStudentId = refs.filterStudent.value;
        render();
      });

      refs.filterCategory.addEventListener("change", function () {
        state.selectedCategory = refs.filterCategory.value;
        render();
      });

      window.addEventListener("storage", function (event) {
        if (event.key !== "agenda-gama-diario") return;
        reloadEntries();
      });

      window.addEventListener("focus", function () {
        reloadEntries();
      });

      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && refs.modal && !refs.modal.hidden) {
          closeEditor({ keepFeedback: true });
          return;
        }
        if (event.key === "Escape" && refs.viewModal && !refs.viewModal.hidden) {
          closeView();
          return;
        }
        if (event.key === "Escape" && refs.helpModal && !refs.helpModal.hidden) {
          closeHelp();
        }
      });

      populateTargetOptions();
      renderAccessPanel();
      renderUploadPreview();
      syncRecordComposer();
      refs.entryDate.value = getTodayKey();
      refs.category.value = "rotina";
      refs.studentTurmaFilter.value = "all";
      syncTargetFields();

      if (!canCreateEntries(session) && refs.editorPanel) {
        refs.editorPanel.classList.add("diary-editor-readonly");
        refs.editorTitle.textContent = "Como acompanhar o diario";
        if (refs.editorDescription) {
          refs.editorDescription.textContent = "Os registros enviados pelos professores ficam organizados aqui para consulta da familia.";
        }
        refs.form.hidden = true;
        refs.openEditor?.setAttribute("hidden", "hidden");
      }

      if (!accessibleStudents.length) {
        refs.form.querySelectorAll("input, select, textarea, button").forEach(function (field) {
          if (field.type === "button") return;
          field.disabled = true;
        });
        setFeedback(canCreateEntries(session)
          ? "Nenhum aluno disponivel para voce registrar no diario agora."
          : "Nenhum aluno vinculado para visualizar no diario no momento.", "error");
      }

      render();
      applyRequestedEntry();
      window.AgendaGamaDiario.openEntryById = function (entryId) {
        return openEntryById(entryId);
      };
    }

    ensureShellContent(function () {
      const currentSession = window.AgendaGamaAuth.getSession();
      if (currentSession) {
        init(currentSession);
        return;
      }

      window.addEventListener("agenda-shell-ready", function handleReady(event) {
        window.removeEventListener("agenda-shell-ready", handleReady);
        init(event.detail?.session || null);
      });
    });
  }

  window.AgendaGamaDiario = window.AgendaGamaDiario || {};
  window.AgendaGamaDiario.mountDiario = mountDiario;
})();
