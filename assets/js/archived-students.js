(function () {
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  let archivedStudents = [];

  function formatDate(value) {
    if (!value) return "—";
    return new Date(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function setFeedback(message, type = "") {
    const feedback = document.getElementById("ex-alunos-feedback");
    feedback.hidden = !message;
    feedback.textContent = message || "";
    feedback.className = type ? `feedback ${type}` : "feedback";
  }

  function render() {
    const query = document.getElementById("ex-alunos-search").value.trim().toLowerCase();
    const visible = archivedStudents.filter((student) => !query || `${student.nome} ${student.matricula} ${student.turma} ${student.turno}`.toLowerCase().includes(query));
    document.getElementById("total-ex-alunos").textContent = String(archivedStudents.length).padStart(2, "0");
    document.getElementById("ex-alunos-empty").hidden = visible.length > 0;
    document.getElementById("ex-alunos-table-body").innerHTML = visible.map((student) => `
      <tr data-id="${escapeHtml(student.id)}">
        <td data-label="Aluno"><strong>${escapeHtml(student.nome)}</strong></td>
        <td data-label="Matrícula">${escapeHtml(student.matricula)}</td>
        <td data-label="Última turma">${escapeHtml(student.turma)}</td>
        <td data-label="Turno"><span class="tag">${escapeHtml(student.turno)}</span></td>
        <td data-label="Arquivado em">${formatDate(student.archived_at)}</td>
        <td data-label="Ações"><button class="btn btn-primary btn-sm" type="button" data-restore-student="${escapeHtml(student.id)}">Restaurar aluno</button></td>
      </tr>
    `).join("");
  }

  async function load() {
    const rows = await window.AgendaGamaSupabase.fetchTable("alunos");
    archivedStudents = rows.filter((student) => Boolean(student.archived_at));
    render();
  }

  async function restore(studentId, button) {
    const student = archivedStudents.find((item) => item.id === studentId);
    if (!student || !window.confirm(`Restaurar ${student.nome} para a lista de alunos ativos?`)) return;
    button.disabled = true;
    button.textContent = "Restaurando...";
    setFeedback("", "");
    try {
      await window.AgendaGamaSupabase.saveRow("alunos", { ...student, archived_at: null });
      archivedStudents = archivedStudents.filter((item) => item.id !== studentId);
      render();
      setFeedback(`${student.nome} foi restaurado com sucesso.`, "success");
    } catch (error) {
      setFeedback(error?.message || "Não foi possível restaurar o aluno.", "error");
      button.disabled = false;
      button.textContent = "Restaurar aluno";
    }
  }

  async function mount() {
    try {
      await load();
      document.getElementById("ex-alunos-search").addEventListener("input", render);
      document.getElementById("ex-alunos-table-body").addEventListener("click", (event) => {
        const button = event.target.closest("[data-restore-student]");
        if (button) restore(button.dataset.restoreStudent, button);
      });
    } catch (error) {
      setFeedback(error?.message || "Não foi possível carregar os ex-alunos.", "error");
    }
  }

  window.AgendaGamaArchivedStudents = { mount };
})();
