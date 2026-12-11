(function () {
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const methods = { pix: "Pix", bank_transfer: "Transferência", boleto: "Boleto", card: "Cartão", cash: "Dinheiro", other: "Outro" };
  let session;
  let entries = [];
  const today = () => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
  const methodOptions = (selected) => `<option value="">Meio de pagamento</option>${Object.entries(methods).map(([key, label]) => `<option value="${key}" ${selected === key ? "selected" : ""}>${label}</option>`).join("")}`;

  function currentStatus(row) { return row.status === "open" && row.due_date < today() ? "overdue" : row.status; }

  function render() {
    const filter = document.getElementById("financial-payroll-filter").value;
    const rows = entries.filter((row) => !filter || row.reference_month.startsWith(filter));
    const outstanding = rows.filter((row) => row.status !== "paid");
    const paid = rows.filter((row) => row.status === "paid");
    const overdue = rows.filter((row) => row.status !== "paid" && row.due_date < today());
    const total = (list) => list.reduce((sum, row) => sum + Number(row.net_amount_cents || 0), 0);
    document.getElementById("financial-payroll-summary").innerHTML = [
      ["Líquido da competência", money.format(total(rows) / 100), `${rows.length} lançamento(s)`, ""],
      ["Em aberto", money.format(total(outstanding) / 100), `${outstanding.length} pagamento(s)`, ""],
      ["Pagamentos realizados", money.format(total(paid) / 100), `${paid.length} pagamento(s)`, "is-balance-positive"],
      ["Em atraso", money.format(total(overdue) / 100), `${overdue.length} pagamento(s)`, "is-expense"]
    ].map(([title, amount, detail, tone]) => `<article class="${tone}"><span>${title}</span><strong>${amount}</strong><small>${detail}</small></article>`).join("");
    document.getElementById("financial-payroll-empty").hidden = rows.length > 0;
    document.getElementById("financial-payroll-list").innerHTML = rows.map((row) => {
      const state = currentStatus(row);
      const label = { open: "Em aberto", overdue: "Em atraso", awaiting_approval: "Aguardando aprovação", paid: "Paga" }[state];
      const approval = row.approval_decision === "approved" ? " · Aprovação registrada" : row.approval_decision === "rejected" ? " · Aprovação recusada" : "";
      let actions;
      if (state === "paid") actions = `<button class="btn secondary" type="button" data-reopen-payroll="${esc(row.id)}">Reabrir</button>`;
      else if (state === "awaiting_approval") actions = `<button class="btn primary" type="button" data-approve-payroll="${esc(row.id)}">Aprovar</button><button class="btn secondary" type="button" data-reject-payroll="${esc(row.id)}">Rejeitar</button>`;
      else actions = `<select aria-label="Meio de pagamento de ${esc(row.employee_name)}" data-payroll-method="${esc(row.id)}">${methodOptions(row.payment_method)}</select><button class="btn primary" type="button" data-mark-payroll-paid="${esc(row.id)}">Marcar paga</button><button class="btn secondary" type="button" data-request-payroll-approval="${esc(row.id)}">Pedir aprovação</button>`;
      const month = new Date(`${row.reference_month}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
      return `<article class="financial-row"><div class="financial-row-main"><span class="financial-status is-${state === "paid" ? "paid" : state === "overdue" ? "overdue" : "pending"}">${label}</span><h3>${esc(row.employee_name)}</h3><p>Competência ${esc(month)}${approval}${state === "paid" ? ` · ${methods[row.payment_method] || "Meio não informado"}` : ""}</p></div><div class="financial-row-meta"><span>Vencimento</span><strong>${new Date(`${row.due_date}T12:00:00`).toLocaleDateString("pt-BR")}</strong></div><div class="financial-row-meta"><span>Bruto · Descontos · Líquido</span><strong>${money.format(Number(row.gross_amount_cents) / 100)}</strong><small>− ${money.format(Number(row.deductions_cents) / 100)} = ${money.format(Number(row.net_amount_cents) / 100)}</small></div><div class="financial-row-actions financial-payable-actions">${actions}</div></article>`;
    }).join("");
    bindActions();
  }

  async function refresh() {
    entries = await window.AgendaGamaFinancialService.listFinancialPayroll(session);
    render();
  }

  async function setStatus(id, status, method = null, decision = null) {
    try {
      await window.AgendaGamaFinancialService.setFinancialPaymentStatus("payroll", id, status, method, decision, session);
      await refresh();
    } catch (error) { window.alert(error.message || "Não foi possível atualizar a folha."); }
  }

  function bindActions() {
    document.querySelectorAll("[data-mark-payroll-paid]").forEach((button) => button.addEventListener("click", () => {
      const method = document.querySelector(`[data-payroll-method="${button.dataset.markPayrollPaid}"]`)?.value;
      if (!method) { window.alert("Selecione o meio de pagamento antes de marcar como paga."); return; }
      setStatus(button.dataset.markPayrollPaid, "paid", method);
    }));
    document.querySelectorAll("[data-request-payroll-approval]").forEach((button) => button.addEventListener("click", () => setStatus(button.dataset.requestPayrollApproval, "awaiting_approval")));
    document.querySelectorAll("[data-approve-payroll]").forEach((button) => button.addEventListener("click", () => setStatus(button.dataset.approvePayroll, "open", null, "approved")));
    document.querySelectorAll("[data-reject-payroll]").forEach((button) => button.addEventListener("click", () => setStatus(button.dataset.rejectPayroll, "open", null, "rejected")));
    document.querySelectorAll("[data-reopen-payroll]").forEach((button) => button.addEventListener("click", () => setStatus(button.dataset.reopenPayroll, "open")));
  }

  async function mount() {
    session = await window.AgendaGamaAuth.getSession();
    if (!session) return;
    const allowed = await window.AgendaGamaFinancialService.canAccessFinancialDashboard(session).catch(() => false);
    if (!allowed) {
      document.getElementById("financial-payroll-access-error").hidden = false;
      return;
    }
    document.getElementById("financial-payroll-page").hidden = false;
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const form = document.getElementById("financial-payroll-form");
    form.elements.referenceMonth.value = month;
    form.elements.dueDate.value = `${month}-${String(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
    document.getElementById("financial-payroll-filter").value = month;
    document.getElementById("financial-payroll-filter").addEventListener("change", render);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const feedback = document.getElementById("financial-payroll-feedback");
      try {
        await window.AgendaGamaFinancialService.createFinancialPayrollEntry(Object.fromEntries(new FormData(form)), session);
        feedback.textContent = "Lançamento da folha salvo."; feedback.className = "financial-wide financial-batch-success";
        form.reset(); form.elements.referenceMonth.value = month;
        form.elements.dueDate.value = `${month}-${String(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
        form.elements.deductions.value = "0";
        await refresh();
      } catch (error) { feedback.textContent = error.message || "Não foi possível registrar a folha."; feedback.className = "financial-wide financial-batch-error"; }
    });
    try { await refresh(); }
    catch (error) { const host = document.getElementById("financial-payroll-empty"); host.textContent = error.message || "Não foi possível carregar a folha."; host.hidden = false; host.classList.add("financial-batch-error"); }
  }

  window.AgendaGamaFinancialPayroll = { mount };
})();
