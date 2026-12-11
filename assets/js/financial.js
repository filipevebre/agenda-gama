(function () {
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const labels = { draft: "Rascunho", pending: "Pendente", paid: "Paga", overdue: "Vencida", cancelled: "Cancelada", tuition: "Mensalidade", enrollment_fee: "Matrícula", other: "Cobrança avulsa" };
  let session; let charges = []; let delinquency = []; let agreements = []; let remittances = []; let payables = []; let dashboardData = null; let dashboardAuthorized = false; let selectedCharge = null; let selectedDelinquent = null; let financialStudents = []; const selectedStudentIds = new Set(); const selectedRemittanceIds = new Set();
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const effectiveStatus = (row) => row.status === "pending" && row.due_date < new Date().toISOString().slice(0, 10) ? "overdue" : row.status;
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const expenseCategories = { bank_income: "Entrada bancária", personnel: "Pessoal", utilities: "Contas e serviços", supplies: "Materiais", meals: "Alimentação", maintenance: "Manutenção", transport: "Transporte", software: "Sistemas e tecnologia", taxes: "Impostos e taxas", other: "Outras", refund: "Estornos" };
  const expenseCategoryOptions = Object.entries(expenseCategories).filter(([key]) => key !== "bank_income" && key !== "refund");
  const incomeCategoryOptions = [["bank_income", "Entrada bancária"]];
  let customFinancialCategories = [];
  let bankTemplates = []; let bankImports = { imports: [], voids: [] }; let statementPreview = null; let templateSampleText = ""; let templateSampleRows = []; let editingCsvTemplate = null;
  const dashboardDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const paymentMethodLabels = { pix: "Pix", bank_transfer: "Transferência", boleto: "Boleto", card: "Cartão", cash: "Dinheiro", other: "Outro" };
  const paymentMethodOptions = (selected = "") => `<option value="">Meio de pagamento</option>${Object.entries(paymentMethodLabels).map(([key, label]) => `<option value="${key}" ${key === selected ? "selected" : ""}>${label}</option>`).join("")}`;
  const categoryOptionsFor = (direction) => direction === "income"
    ? [...incomeCategoryOptions, ...customFinancialCategories.filter((item) => item.direction === "income").map((item) => [item.category_key, item.label])]
    : [...expenseCategoryOptions, ...customFinancialCategories.filter((item) => item.direction === "expense").map((item) => [item.category_key, item.label])];

  function fillCategorySelect(select, options) {
    const current = select.value;
    select.innerHTML = options.map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`).join("");
    if (options.some(([key]) => key === current)) select.value = current;
  }

  function renderCategoryManagers() {
    document.querySelectorAll("[data-category-manager]").forEach((manager) => {
      const scope = manager.dataset.categoryManager;
      const categories = customFinancialCategories.filter((item) => scope === "all" || item.direction === scope);
      manager.innerHTML = categories.length ? categories.map((item) => `<span class="financial-category-chip"><span>${esc(item.label)}${scope === "all" ? ` · ${item.direction === "income" ? "Entrada" : "Saída"}` : ""}</span><button type="button" data-delete-financial-category="${esc(item.category_key)}" aria-label="Excluir categoria ${esc(item.label)}" title="Excluir categoria">×</button></span>`).join("") : "";
      manager.querySelectorAll("[data-delete-financial-category]").forEach((button) => button.addEventListener("click", () => {
        const feedback = manager.closest(".financial-custom-category").querySelector("[aria-live]");
        removeFinancialCategory(button.dataset.deleteFinancialCategory, feedback);
      }));
    });
  }

  async function removeFinancialCategory(categoryKey, feedback) {
    const category = customFinancialCategories.find((item) => item.category_key === categoryKey);
    if (!category || !window.confirm(`Excluir a categoria "${category.label}"? Categorias já usadas em lançamentos não podem ser excluídas.`)) return;
    feedback.textContent = "Excluindo categoria..."; feedback.className = "";
    try {
      await window.AgendaGamaFinancialService.deleteFinancialCategory(categoryKey, session);
      await refreshFinancialCategories();
      feedback.textContent = "Categoria excluída."; feedback.className = "is-success";
    } catch (error) { feedback.textContent = error.message || "Não foi possível excluir a categoria."; feedback.className = "is-error"; }
  }

  async function refreshFinancialCategories() {
    customFinancialCategories = await window.AgendaGamaFinancialService.listFinancialCategories(session);
    customFinancialCategories.forEach((item) => { expenseCategories[item.category_key] = item.label; });
    renderCategoryManagers();
    fillCategorySelect(document.querySelector('#financial-payable-form [name="category"]'), categoryOptionsFor("expense"));
    fillCategorySelect(document.querySelector('#financial-expense-form [name="category"]'), categoryOptionsFor("expense"));
    fillCategorySelect(document.querySelector('#financial-csv-template-form [name="defaultExpenseCategory"]'), expenseCategoryOptions);
    document.querySelectorAll("[data-statement-category]").forEach((select) => {
      const row = statementPreview?.parsed.transactions[Number(select.dataset.statementCategory)];
      if (row) fillCategorySelect(select, categoryOptionsFor(row.direction));
    });
    if (dashboardData) renderFinancialDashboard();
    renderPayables();
  }

  async function addFinancialCategory(input, direction, feedback) {
    feedback.textContent = "Salvando categoria..."; feedback.className = "";
    try {
      await window.AgendaGamaFinancialService.createFinancialCategory(input.value, direction, session);
      await refreshFinancialCategories();
      feedback.textContent = "Categoria criada e disponível para seleção."; feedback.className = "is-success";
      input.value = "";
    } catch (error) { feedback.textContent = error.message || "Não foi possível criar a categoria."; feedback.className = "is-error"; }
  }

  function payableStatus(row) { return row.status === "open" && row.due_date < dashboardDate(new Date()) ? "overdue" : row.status; }

  function renderPayables() {
    const today = dashboardDate(new Date());
    const week = new Date(); week.setDate(week.getDate() + 7);
    const weekEnd = dashboardDate(week);
    const dateFrom = document.getElementById("financial-payable-date-from").value;
    const dateTo = document.getElementById("financial-payable-date-to").value;
    const inSelectedPeriod = (row) => (!dateFrom || row.due_date >= dateFrom) && (!dateTo || row.due_date <= dateTo);
    const activePayables = payables.filter((row) => !["paid", "cancelled"].includes(row.status) && inSelectedPeriod(row));
    const dueToday = activePayables.filter((row) => row.due_date === today);
    const upcoming = activePayables.filter((row) => row.due_date > today && row.due_date <= weekEnd);
    const overdue = activePayables.filter((row) => row.due_date < today);
    const banner = document.getElementById("financial-payables-alert-banner");
    const upcomingCount = dueToday.length + upcoming.length;
    if (upcomingCount || overdue.length) {
      banner.hidden = false;
      banner.innerHTML = `<strong>${overdue.length ? `${overdue.length} conta(s) em atraso` : "Atenção aos vencimentos"}</strong><span>${dueToday.length} vence(m) hoje · ${upcoming.length} nos próximos 7 dias</span><button class="btn secondary" type="button" data-open-payables>Ver contas</button>`;
    } else { banner.hidden = true; banner.innerHTML = ""; }
    const total = (items) => items.reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
    document.getElementById("financial-payables-summary").innerHTML = [
      ["Contas a vencer hoje", dueToday, "is-count"], ["Próximos 7 dias", upcoming, ""], ["Em atraso", overdue, "is-expense"], ["Em aberto", activePayables, ""]
    ].map(([title, rows, tone]) => `<article class="${tone}"><span>${title}</span><strong>${money.format(total(rows) / 100)}</strong><small>${rows.length} conta(s)</small></article>`).join("");
    const search = normalize(document.getElementById("financial-payable-search").value);
    const filterStatus = document.getElementById("financial-payable-status").value;
    const rows = payables.filter((row) => {
      const state = payableStatus(row);
      const matchesSearch = !search || normalize(`${row.description} ${row.vendor || ""} ${expenseCategories[row.category] || row.category}`).includes(search);
      return matchesSearch && inSelectedPeriod(row) && (!filterStatus || state === filterStatus);
    });
    document.getElementById("financial-payables-empty").hidden = rows.length > 0;
    document.getElementById("financial-payables-list").innerHTML = rows.map((row) => {
      const state = payableStatus(row);
      const statusLabel = { open: "Em aberto", overdue: "Em atraso", awaiting_approval: "Aguardando aprovação", paid: "Paga", cancelled: "Excluída" }[state];
      const recurrence = row.is_recurring ? ` · Recorrente ${row.recurrence_frequency === "yearly" ? "anual" : "mensal"}` : "";
      const editAmount = row.is_recurring && state !== "paid" && state !== "awaiting_approval" ? `<button class="btn secondary" type="button" data-edit-recurring-amount="${esc(row.id)}">Editar valor</button>` : "";
      const deleteAction = !["paid", "cancelled"].includes(state) ? `<button class="btn secondary" type="button" data-delete-payable="${esc(row.id)}">Excluir</button>` : "";
      const actions = state === "paid" || state === "cancelled" ? (state === "paid" ? `<button class="btn secondary" type="button" data-reopen-payable="${esc(row.id)}">Reabrir</button>` : "<small>Removida da operação; mantida no histórico</small>") : state === "awaiting_approval" ? `<button class="btn primary" type="button" data-approve-payable="${esc(row.id)}">Aprovar</button><button class="btn secondary" type="button" data-reject-payable="${esc(row.id)}">Rejeitar</button>${deleteAction}` : `${editAmount}<select aria-label="Meio de pagamento de ${esc(row.description)}" data-payable-method="${esc(row.id)}">${paymentMethodOptions(row.payment_method)}</select><button class="btn primary" type="button" data-mark-payable-paid="${esc(row.id)}">Marcar paga</button><button class="btn secondary" type="button" data-request-payable-approval="${esc(row.id)}">Pedir aprovação</button>${deleteAction}`;
      const approval = row.approval_decision === "approved" ? " · Aprovação registrada" : row.approval_decision === "rejected" ? " · Aprovação recusada" : "";
      const statusTone = state === "cancelled" ? "cancelled" : state === "paid" ? "paid" : state === "overdue" ? "overdue" : "pending";
      return `<article class="financial-row"><div class="financial-row-main"><span class="financial-status is-${statusTone}">${statusLabel}</span><h3>${esc(row.description)}</h3><p>${esc(expenseCategories[row.category] || row.category)}${row.vendor ? ` · ${esc(row.vendor)}` : ""}${recurrence}${approval}</p></div><div class="financial-row-meta"><span>Vencimento</span><strong>${new Date(`${row.due_date}T12:00:00`).toLocaleDateString("pt-BR")}</strong></div><div class="financial-row-meta"><span>Valor</span><strong>${money.format(Number(row.amount_cents) / 100)}</strong><small>${state === "paid" ? "Pago por" : "Meio previsto"}: ${paymentMethodLabels[row.payment_method] || "A definir"}</small></div><div class="financial-row-actions financial-payable-actions">${actions}</div></article>`;
    }).join("");
    bindPayableActions();
    banner.querySelector("[data-open-payables]")?.addEventListener("click", () => switchView("payables"));
  }

  async function refreshPayableData() {
    try {
      payables = await window.AgendaGamaFinancialService.listFinancialPayables(session);
      renderPayables();
    } catch (error) {
      payables = []; renderPayables();
      const message = error.message || "Não foi possível carregar os lançamentos.";
      const host = document.getElementById("financial-payables-empty"); host.textContent = message; host.hidden = false; host.classList.add("financial-batch-error");
    }
  }

  async function updatePaymentStatus(kind, id, status, method = null, decision = null) {
    try {
      await window.AgendaGamaFinancialService.setFinancialPaymentStatus(kind, id, status, method, decision, session);
      await refreshPayableData();
    } catch (error) { window.alert(error.message || "Não foi possível atualizar o lançamento."); }
  }

  function bindPayableActions() {
    document.querySelectorAll("[data-edit-recurring-amount]").forEach((button) => button.addEventListener("click", () => {
      const row = payables.find((item) => item.id === button.dataset.editRecurringAmount);
      if (!row) return;
      const form = document.getElementById("financial-recurring-amount-form");
      form.elements.payableId.value = row.id;
      form.elements.amount.value = (Number(row.amount_cents) / 100).toFixed(2);
      form.elements.scope.disabled = !row.recurrence_group_id;
      form.elements.scope.value = row.recurrence_group_id ? "future_open" : "single";
      document.getElementById("financial-recurring-amount-title").textContent = row.description;
      document.getElementById("financial-recurring-amount-feedback").textContent = "";
      document.getElementById("financial-recurring-amount-modal").hidden = false;
      form.elements.amount.focus();
    }));
    document.querySelectorAll("[data-mark-payable-paid]").forEach((button) => button.addEventListener("click", () => {
      const method = document.querySelector(`[data-payable-method="${button.dataset.markPayablePaid}"]`)?.value;
      if (!method) { window.alert("Selecione o meio de pagamento antes de marcar como paga."); return; }
      updatePaymentStatus("payable", button.dataset.markPayablePaid, "paid", method);
    }));
    document.querySelectorAll("[data-request-payable-approval]").forEach((button) => button.addEventListener("click", () => updatePaymentStatus("payable", button.dataset.requestPayableApproval, "awaiting_approval")));
    document.querySelectorAll("[data-approve-payable]").forEach((button) => button.addEventListener("click", () => updatePaymentStatus("payable", button.dataset.approvePayable, "open", null, "approved")));
    document.querySelectorAll("[data-reject-payable]").forEach((button) => button.addEventListener("click", () => updatePaymentStatus("payable", button.dataset.rejectPayable, "open", null, "rejected")));
    document.querySelectorAll("[data-reopen-payable]").forEach((button) => button.addEventListener("click", () => updatePaymentStatus("payable", button.dataset.reopenPayable, "open")));
    document.querySelectorAll("[data-delete-payable]").forEach((button) => button.addEventListener("click", async () => {
      const row = payables.find((item) => item.id === button.dataset.deletePayable);
      if (!row || !window.confirm(`Excluir “${row.description}”? Ela sairá da operação, mas continuará preservada no histórico financeiro.`)) return;
      try {
        await window.AgendaGamaFinancialService.deleteFinancialPayable(row.id, session);
        await refreshPayableData();
      } catch (error) { window.alert(error.message || "Não foi possível excluir esta conta."); }
    }));
  }

  async function loadFinancialDashboard() {
    if (!dashboardAuthorized) return;
    const feedback = document.getElementById("financial-dashboard-feedback");
    feedback.textContent = "Atualizando dados reais do financeiro...";
    try {
      dashboardData = await window.AgendaGamaFinancialService.getFinancialDashboard(
        document.getElementById("financial-dashboard-start").value,
        document.getElementById("financial-dashboard-end").value,
        session
      );
      feedback.textContent = "Dados carregados diretamente do banco de dados.";
      feedback.className = "financial-dashboard-feedback is-success";
      renderFinancialDashboard();
    } catch (error) {
      dashboardData = null;
      feedback.textContent = error.message || "Não foi possível atualizar o painel.";
      feedback.className = "financial-dashboard-feedback is-error";
      renderFinancialDashboard();
    }
  }

  function renderFinancialDashboard() {
    const data = dashboardData;
    const transactionsHost = document.getElementById("financial-dashboard-transactions");
    if (!data) {
      document.getElementById("financial-dashboard-summary").innerHTML = "";
      document.getElementById("financial-monthly-chart").innerHTML = "";
      document.getElementById("financial-expense-chart").innerHTML = "";
      transactionsHost.innerHTML = "";
      document.getElementById("financial-dashboard-count").textContent = "";
      document.getElementById("financial-dashboard-empty").hidden = false;
      return;
    }
    const income = Number(data.incomeCents || 0); const expense = Number(data.expenseCents || 0); const net = income - expense;
    const categoryFilter = document.getElementById("financial-dashboard-category");
    const selectedCategory = categoryFilter.value;
    const availableCategories = [...new Set((data.transactions || []).map((item) => item.category))].sort((a, b) =>
      (expenseCategories[a] || a).localeCompare(expenseCategories[b] || b, "pt-BR")
    );
    categoryFilter.innerHTML = `<option value="">Todas as categorias</option>${availableCategories.map((category) => `<option value="${esc(category)}">${esc(expenseCategories[category] || category)}</option>`).join("")}`;
    if (availableCategories.includes(selectedCategory)) categoryFilter.value = selectedCategory;
    const direction = document.getElementById("financial-dashboard-direction").value;
    const search = normalize(document.getElementById("financial-dashboard-search").value.trim());
    const items = (data.transactions || []).filter((item) => {
      const haystack = normalize(`${item.description} ${item.detail || ""} ${expenseCategories[item.category] || item.category}`);
      return (!direction || item.direction === direction) && (!categoryFilter.value || item.category === categoryFilter.value) && (!search || haystack.includes(search));
    });
    document.getElementById("financial-dashboard-summary").innerHTML = [
      ["Entradas confirmadas", income, "income", Number(data.incomeCount || 0)],
      ["Saídas e estornos", expense, "expense", Number(data.expenseCount || 0)],
      ["Saldo do período", net, net >= 0 ? "balance-positive" : "balance-negative", null],
      ["Movimentações", Number(data.incomeCount || 0) + Number(data.expenseCount || 0), "count", null]
    ].map(([label, amount, tone, count]) => `<article class="is-${tone}"><span>${label}</span><strong>${tone === "count" ? amount : money.format(amount / 100)}</strong>${count === null ? "" : `<small>${count} lançamento(s)</small>`}</article>`).join("");

    const monthly = Array.isArray(data.monthly) ? data.monthly : [];
    const maximum = Math.max(1, ...monthly.flatMap((item) => [Number(item.incomeCents || 0), Number(item.expenseCents || 0)]));
    document.getElementById("financial-monthly-chart").innerHTML = monthly.length ? monthly.map((item) => {
      const incomeHeight = Math.max(2, Number(item.incomeCents || 0) / maximum * 100);
      const expenseHeight = Math.max(2, Number(item.expenseCents || 0) / maximum * 100);
      const monthLabel = new Date(`${item.month}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      return `<div class="financial-month-column" title="${monthLabel}: entradas ${money.format(Number(item.incomeCents || 0) / 100)}; saídas ${money.format(Number(item.expenseCents || 0) / 100)}"><div class="financial-month-pair"><i class="is-income" style="height:${incomeHeight}%"></i><i class="is-expense" style="height:${expenseHeight}%"></i></div><small>${monthLabel}</small></div>`;
    }).join("") : `<p class="financial-empty">Sem movimentações mensais nesse período.</p>`;

    const categories = Array.isArray(data.expenseCategories) ? data.expenseCategories : [];
    const categoryTotal = categories.reduce((sum, item) => sum + Number(item.amountCents || 0), 0);
    const colors = ["#0f9a78", "#e5a52d", "#4278c5", "#d45a63", "#775ac8", "#19a6b5", "#ec7d36", "#5c758f", "#a4b0bf"];
    let cursor = 0;
    const gradient = categories.map((item, index) => {
      const size = categoryTotal ? Number(item.amountCents || 0) / categoryTotal * 100 : 0;
      const segment = `${colors[index % colors.length]} ${cursor}% ${cursor + size}%`;
      cursor += size;
      return segment;
    }).join(", ");
    document.getElementById("financial-expense-chart").innerHTML = categoryTotal ? `<div class="financial-donut" role="img" aria-label="Distribuição de saídas por categoria" style="background:conic-gradient(${gradient})"><span>${money.format(categoryTotal / 100)}<small>saídas</small></span></div><div class="financial-category-legend">${categories.map((item, index) => `<div><i style="background:${colors[index % colors.length]}"></i><span>${esc(expenseCategories[item.category] || item.category)}</span><strong>${money.format(Number(item.amountCents) / 100)}</strong></div>`).join("")}</div>` : `<p class="financial-empty">Nenhuma saída registrada no período.</p>`;

    document.getElementById("financial-dashboard-count").textContent = `${items.length}${(data.transactions || []).length >= 1000 ? "+" : ""} movimentação(ões)`;
    document.getElementById("financial-dashboard-empty").hidden = items.length > 0;
    transactionsHost.innerHTML = items.map((item) => {
      const outgoing = item.direction === "expense";
      const voidAction = outgoing && item.category !== "refund" ? `<button class="btn secondary" type="button" data-void-expense="${esc(item.id)}">Estornar</button>` : "";
      return `<article class="financial-transaction-row"><span class="financial-transaction-direction is-${outgoing ? "expense" : "income"}">${outgoing ? "Saída" : "Entrada"}</span><div><strong>${esc(item.description)}</strong><small>${esc(expenseCategories[item.category] || item.category)}${item.detail ? ` · ${esc(item.detail)}` : ""}</small></div><time datetime="${esc(item.date)}">${new Date(`${item.date}T12:00:00`).toLocaleDateString("pt-BR")}</time><strong class="is-${outgoing ? "expense" : "income"}">${outgoing ? "−" : "+"}${money.format(Number(item.amountCents) / 100)}</strong>${voidAction}</article>`;
    }).join("");
    transactionsHost.querySelectorAll("[data-void-expense]").forEach((button) => button.addEventListener("click", async () => {
      const reason = window.prompt("Motivo do estorno desta saída:");
      if (reason === null) return;
      if (reason.trim().length < 5) { window.alert("Informe um motivo com pelo menos 5 caracteres."); return; }
      try {
        await window.AgendaGamaFinancialService.voidFinancialExpense(button.dataset.voidExpense, reason, session);
        await loadFinancialDashboard();
      } catch (error) { window.alert(error.message || "Não foi possível estornar a saída."); }
    }));
  }

  function exportFinancialDashboard() {
    const data = dashboardData;
    if (!data) return;
    const rows = [["Data", "Movimento", "Categoria", "Descrição", "Detalhe", "Valor (centavos)"]];
    const direction = document.getElementById("financial-dashboard-direction").value;
    const category = document.getElementById("financial-dashboard-category").value;
    const search = normalize(document.getElementById("financial-dashboard-search").value.trim());
    (data.transactions || []).filter((item) => {
      const haystack = normalize(`${item.description} ${item.detail || ""} ${expenseCategories[item.category] || item.category}`);
      return (!direction || item.direction === direction) && (!category || item.category === category) && (!search || haystack.includes(search));
    }).forEach((item) => rows.push([item.date, item.direction === "income" ? "Entrada" : "Saída", expenseCategories[item.category] || item.category, item.description, item.detail || "", item.amountCents]));
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\n");
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    link.download = `painel-financeiro-${document.getElementById("financial-dashboard-start").value}-${document.getElementById("financial-dashboard-end").value}.csv`;
    link.click(); URL.revokeObjectURL(link.href);
  }

  function renderSelectedStudents() {
    const host = document.getElementById("financial-selected-students");
    host.innerHTML = financialStudents.filter((student) => selectedStudentIds.has(student.student_id)).map((student) => `<span class="financial-student-chip">${esc(student.student_name)}<button type="button" data-remove-student="${esc(student.student_id)}" aria-label="Remover ${esc(student.student_name)}">×</button></span>`).join("");
    host.querySelectorAll("[data-remove-student]").forEach((button) => button.addEventListener("click", () => { selectedStudentIds.delete(button.dataset.removeStudent); renderSelectedStudents(); renderStudentOptions(); }));
  }

  function renderStudentOptions() {
    const input = document.getElementById("financial-student-search");
    const options = document.getElementById("financial-student-options");
    const query = normalize(input.value);
    const matches = financialStudents.filter((student) => !selectedStudentIds.has(student.student_id) && (!query || normalize(`${student.student_name} ${student.student_registration} ${student.student_class}`).includes(query))).slice(0, 20);
    options.innerHTML = matches.length ? matches.map((student) => `<button class="financial-student-option" type="button" role="option" data-select-student="${esc(student.student_id)}"><span><strong>${esc(student.student_name)}</strong><small>${esc(student.student_registration)} · ${esc(student.student_class)}</small></span></button>`).join("") : `<p class="financial-empty">Nenhum aluno correspondente.</p>`;
    options.hidden = false; input.setAttribute("aria-expanded", "true");
    options.querySelectorAll("[data-select-student]").forEach((button) => button.addEventListener("click", () => { selectedStudentIds.add(button.dataset.selectStudent); input.value = ""; options.hidden = true; input.setAttribute("aria-expanded", "false"); renderSelectedStudents(); }));
  }

  function setupPeriodForm() {
    const form = document.getElementById("financial-form");
    const months = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    ["startMonth", "endMonth"].forEach((name) => { form.elements[name].innerHTML = months.map((label, index) => `<option value="${index + 1}">${label}</option>`).join(""); });
    form.elements.academicYear.value = new Date().getFullYear(); form.elements.startMonth.value = "1"; form.elements.endMonth.value = "12"; form.elements.dueDay.value = "10";
    const customForm = document.getElementById("financial-custom-form");
    const nextDue = new Date(); nextDue.setDate(nextDue.getDate() + 30);
    customForm.elements.academicYear.value = nextDue.getFullYear();
    customForm.elements.dueDate.value = `${nextDue.getFullYear()}-${String(nextDue.getMonth() + 1).padStart(2, "0")}-${String(nextDue.getDate()).padStart(2, "0")}`;
    const search = document.getElementById("financial-student-search");
    search.addEventListener("input", renderStudentOptions); search.addEventListener("focus", renderStudentOptions);
    document.addEventListener("click", (event) => { if (!event.target.closest(".financial-student-picker")) { document.getElementById("financial-student-options").hidden = true; search.setAttribute("aria-expanded", "false"); } });
  }

  function setupDiscountModes() {
    [["financial-form", "monthlyDiscountMode", "monthlyDiscount"], ["financial-custom-form", "discountMode", "discount"]].forEach(([formId, modeName, valueName]) => {
      const form = document.getElementById(formId);
      const mode = form.elements[modeName];
      const value = form.elements[valueName];
      const updateLimit = () => mode.value === "percent" ? value.setAttribute("max", "99.99") : value.removeAttribute("max");
      mode.addEventListener("change", updateLimit);
      updateLimit();
    });
  }

  function render() {
    const search = document.getElementById("financial-search").value.trim().toLowerCase();
    const status = document.getElementById("financial-status").value; const type = document.getElementById("financial-type").value;
    const year = Number(document.getElementById("financial-year").value || 0);
    const filtered = charges.filter((row) => (!search || `${row.student_name} ${row.description}`.toLowerCase().includes(search)) && (!status || effectiveStatus(row) === status) && (!type || row.charge_type === type) && (!year || Number(row.reference_year) === year));
    const open = charges.filter((row) => ["pending", "overdue"].includes(effectiveStatus(row))).reduce((sum, row) => sum + row.amount_cents, 0);
    const paid = charges.filter((row) => effectiveStatus(row) === "paid").reduce((sum, row) => sum + row.amount_cents, 0);
    const overdue = charges.filter((row) => effectiveStatus(row) === "overdue").reduce((sum, row) => sum + row.amount_cents, 0);
    const staff = ["administrador", "funcionarios"].includes(session.role);
    const summary = staff
      ? [["A receber", open], ["Recebido", paid], ["Em atraso", overdue], ["Cobranças", charges.length]]
      : [["Em aberto", open], ["Pago", paid], ["Vencido", overdue], ["Meus lançamentos", charges.length]];
    document.getElementById("financial-summary").innerHTML = summary.map(([title, value], index) => `<article><span>${title}</span><strong>${index === 3 ? value : money.format(value / 100)}</strong></article>`).join("");
    document.getElementById("financial-count").textContent = `${filtered.length} registro(s)`;
    document.getElementById("financial-empty").hidden = filtered.length > 0;
    document.getElementById("financial-list").innerHTML = filtered.map((row) => {
      const state = effectiveStatus(row);
      const staffAction = ["draft", "pending", "overdue"].includes(state) ? `<button class="btn primary" data-issue="${row.id}" type="button">Cobrar</button><button class="btn secondary" data-cancel-charge="${row.id}" type="button">Cancelar</button>` : `<small>${state === "cancelled" ? "Cobrança cancelada" : row.payment_method ? row.payment_method.replace("_", " + ") : "Quitada"}</small>`;
      const guardianCanView = ["pending", "overdue"].includes(state) && Boolean(row.pix_copy_paste || row.boleto_barcode || row.boleto_url);
      const guardianAction = guardianCanView ? `<button class="btn primary" data-view-payment="${row.id}" type="button">Ver pagamento</button>` : `<small>${state === "paid" ? "Pagamento confirmado" : "Aguardando emissão pela escola"}</small>`;
      const statusLabel = !staff && state === "draft" ? "Aguardando emissão" : (labels[state] || state);
      const selector = staff && ["draft", "pending"].includes(row.status) ? `<label class="financial-remittance-check"><input type="checkbox" data-remittance-charge="${row.id}" ${selectedRemittanceIds.has(row.id) ? "checked" : ""}> Selecionar para remessa</label>` : "";
      const discountPercent = Number(row.discount_percent || 0);
      const discountLabel = discountPercent > 0 ? `${discountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% (${money.format(Number(row.discount_cents) / 100)})` : money.format(Number(row.discount_cents || 0) / 100);
      const discount = Number(row.discount_cents || 0) > 0 ? `<small>Desconto de ${discountLabel} até ${new Date(`${row.discount_deadline}T12:00:00`).toLocaleDateString("pt-BR")} · paga ${money.format((Number(row.amount_cents) - Number(row.discount_cents)) / 100)}</small>` : "";
      return `<article class="financial-row"><div class="financial-row-main">${selector}<span class="financial-status is-${state}">${statusLabel}</span><h3>${esc(row.student_name)}</h3><p>${esc(row.description)} · ${labels[row.charge_type] || "Cobrança"}</p></div><div class="financial-row-meta"><span>Vencimento</span><strong>${new Date(`${row.due_date}T12:00:00`).toLocaleDateString("pt-BR")}</strong></div><div class="financial-row-meta"><span>Valor</span><strong>${money.format(row.amount_cents / 100)}</strong>${discount}</div><div class="financial-row-actions">${staff ? staffAction : guardianAction}</div></article>`;
    }).join("");
    document.querySelectorAll("[data-issue]").forEach((button) => button.addEventListener("click", () => openPayment(button.dataset.issue)));
    document.querySelectorAll("[data-cancel-charge]").forEach((button) => button.addEventListener("click", () => cancelCharge(button.dataset.cancelCharge)));
    document.querySelectorAll("[data-view-payment]").forEach((button) => button.addEventListener("click", () => viewPayment(button.dataset.viewPayment)));
    document.querySelectorAll("[data-remittance-charge]").forEach((input) => input.addEventListener("change", () => { input.checked ? selectedRemittanceIds.add(input.dataset.remittanceCharge) : selectedRemittanceIds.delete(input.dataset.remittanceCharge); const button=document.getElementById("financial-remittance"); button.disabled=!selectedRemittanceIds.size; button.textContent=`Gerar remessa (${selectedRemittanceIds.size})`; }));
  }

  function renderControls() {
    const aging = ["1-30", "31-60", "61-90", "90+"].map((bucket) => {
      const rows = delinquency.filter((item) => item.aging_bucket === bucket);
      return `<article><span>${bucket} dias</span><strong>${money.format(rows.reduce((sum, item) => sum + Number(item.overdue_amount_cents || 0), 0) / 100)}</strong><small>${rows.length} família(s)</small></article>`;
    });
    document.getElementById("financial-aging").innerHTML = aging.join("");
    document.getElementById("financial-delinquency-count").textContent = `${delinquency.length} inadimplente(s)`;
    document.getElementById("financial-delinquency-list").innerHTML = delinquency.length ? delinquency.map((item) => `<article class="financial-row"><div class="financial-row-main"><span class="financial-status is-overdue">${esc(item.aging_bucket)} dias</span><h3>${esc(item.student_name)}</h3><p>${esc(item.student_registration)} · ${esc(item.student_class)} · ${item.overdue_count} cobrança(s)</p></div><div><span>Mais antiga</span><strong>${new Date(`${item.oldest_due_date}T12:00:00`).toLocaleDateString("pt-BR")}</strong></div><div><span>Em atraso</span><strong>${money.format(Number(item.overdue_amount_cents) / 100)}</strong></div><div class="financial-row-actions"><button class="btn primary" type="button" data-create-agreement="${esc(item.account_id)}">Criar acordo</button></div></article>`).join("") : '<p class="financial-empty">Nenhuma inadimplência sem acordo ativo.</p>';
    document.getElementById("financial-agreements-count").textContent = `${agreements.length} acordo(s)`;
    document.getElementById("financial-agreements-list").innerHTML = agreements.length ? agreements.map((item) => `<article class="financial-row"><div class="financial-row-main"><span class="financial-status is-${item.status === "active" ? "pending" : item.status === "fulfilled" ? "paid" : "cancelled"}">${esc(item.status)}</span><h3>${esc(item.student_name)}</h3><p>${item.installments_paid}/${item.installments_total} parcela(s) pagas</p></div><div><span>Valor acordado</span><strong>${money.format(Number(item.agreed_amount_cents) / 100)}</strong></div><div><span>Saldo</span><strong>${money.format(Number(item.outstanding_amount_cents) / 100)}</strong></div><div><span>Próximo vencimento</span><strong>${item.next_due_date ? new Date(`${item.next_due_date}T12:00:00`).toLocaleDateString("pt-BR") : "—"}</strong></div></article>`).join("") : '<p class="financial-empty">Nenhum acordo registrado.</p>';
    document.querySelectorAll("[data-create-agreement]").forEach((button) => button.addEventListener("click", () => openAgreement(button.dataset.createAgreement)));
    const statusLabels={pending_approval:"Aguardando aprovação",approved:"Aprovada",generated:"Arquivo gerado",rejected:"Rejeitada",cancelled:"Cancelada"};
    document.getElementById("financial-remittances-count").textContent=`${remittances.length} lote(s)`;
    document.getElementById("financial-remittances-list").innerHTML=remittances.length?remittances.map((batch)=>`<article class="financial-row"><div class="financial-row-main"><span class="financial-status is-${batch.status==='generated'?'paid':batch.status==='rejected'?'cancelled':'pending'}">${statusLabels[batch.status]||esc(batch.status)}</span><h3>${batch.origin==='manual'?'Seleção manual':`Mensalidades ${String(batch.reference_month).padStart(2,'0')}/${batch.reference_year}`}</h3><p>${batch.charge_count} cobrança(s) · ${money.format(Number(batch.total_amount_cents)/100)}</p></div><div class="financial-row-actions">${batch.status==='pending_approval'?`<button class="btn primary" data-approve-remittance="${batch.id}" type="button">Aprovar</button><button class="btn secondary" data-reject-remittance="${batch.id}" type="button">Rejeitar</button>`:batch.status==='approved'?`<button class="btn primary" data-generate-remittance="${batch.id}" type="button">Gerar arquivo</button>`:'<small>Somente histórico</small>'}</div></article>`).join(""):'<p class="financial-empty">Nenhuma remessa preparada.</p>';
    document.querySelectorAll("[data-approve-remittance]").forEach((button)=>button.addEventListener("click",()=>decideRemittance(button.dataset.approveRemittance,true)));
    document.querySelectorAll("[data-reject-remittance]").forEach((button)=>button.addEventListener("click",()=>decideRemittance(button.dataset.rejectRemittance,false)));
    document.querySelectorAll("[data-generate-remittance]").forEach((button)=>button.addEventListener("click",()=>generateRemittanceFile(button.dataset.generateRemittance)));
  }

  function switchView(view) {
    const chargesView = view === "charges";
    document.getElementById("financial-dashboard-panel").hidden = view !== "dashboard";
    document.getElementById("financial-payables-panel").hidden = view !== "payables";
    document.querySelector(".financial-toolbar").hidden = !chargesView;
    document.querySelector(".financial-list-panel").hidden = !chargesView;
    document.getElementById("financial-form-panel").hidden = true;
    document.getElementById("financial-delinquency-panel").hidden = view !== "delinquency";
    document.getElementById("financial-agreements-panel").hidden = view !== "agreements";
    document.getElementById("financial-remittances-panel").hidden = view !== "remittances";
    document.getElementById("financial-bank-statements-panel").hidden = view !== "statements";
    document.querySelectorAll("[data-financial-view]").forEach((button) => { button.classList.toggle("primary", button.dataset.financialView === view); button.classList.toggle("secondary", button.dataset.financialView !== view); });
  }

  function csvFeedback(message, tone = "") {
    const host = document.getElementById("financial-csv-sample-feedback");
    host.textContent = message;
    host.className = `financial-wide financial-dashboard-feedback${tone ? ` is-${tone}` : ""}`;
  }

  function fillCsvColumnSelectors(headers, saved = {}) {
    const form = document.getElementById("financial-csv-template-form");
    const selects = ["dateColumn", "descriptionColumn", "amountColumn", "directionColumn", "debitColumn", "creditColumn", "referenceColumn"];
    selects.forEach((name) => {
      const select = form.elements[name];
      const optional = name === "referenceColumn" || ["amountColumn", "directionColumn", "debitColumn", "creditColumn"].includes(name);
      select.innerHTML = `${optional ? '<option value="">Não usar</option>' : ""}${headers.map((header, index) => `<option value="${index}">${esc(header || `Coluna ${index + 1}`)}</option>`).join("")}`;
      if (saved[name] != null && String(saved[name]) !== "") select.value = String(saved[name]);
    });
    form.querySelector(".financial-csv-column-mapping").hidden = false;
    updateCsvAmountMode();
  }

  function suggestCsvColumns(headers) {
    const find = (terms) => headers.findIndex((header) => terms.some((term) => normalize(header).includes(term)));
    const dateColumn = find(["data", "date"]);
    const descriptionColumn = find(["historico", "descricao", "description", "lancamento"]);
    const amountColumn = find(["valor", "amount", "debito", "credito"]);
    const referenceColumn = find(["documento", "referencia", "identificador", "document"]);
    return Object.fromEntries(Object.entries({ dateColumn, descriptionColumn, amountColumn, referenceColumn }).filter(([, index]) => index >= 0));
  }

  function updateCsvAmountMode() {
    const form = document.getElementById("financial-csv-template-form");
    const mode = form.elements.amountMode.value;
    form.querySelectorAll("[data-mode-field]").forEach((field) => {
      const type = field.dataset.modeField;
      field.hidden = type === "amount" ? mode === "split" : type !== mode;
    });
    form.elements.amountColumn.required = mode !== "split";
    form.elements.directionColumn.required = mode === "direction";
    form.elements.debitColumn.required = mode === "split";
    form.elements.creditColumn.required = mode === "split";
  }

  function csvTemplateConfig(form) {
    const value = (name) => form.elements[name].value;
    const delimiter = value("delimiter");
    return {
      delimiter: delimiter === "auto" ? (templateSampleText ? window.AgendaGamaFinancialCsv.detectDelimiter(templateSampleText) : ";") : delimiter,
      headerRowIndex: form.elements.hasHeader.checked ? Number(value("headerRowIndex") || 0) : -1,
      hasHeader: form.elements.hasHeader.checked,
      dateFormat: value("dateFormat"), decimalFormat: value("decimalFormat"), amountMode: value("amountMode"),
      dateColumn: Number(value("dateColumn")), descriptionColumn: Number(value("descriptionColumn")),
      amountColumn: value("amountColumn") === "" ? null : Number(value("amountColumn")),
      directionColumn: value("directionColumn") === "" ? null : Number(value("directionColumn")),
      debitColumn: value("debitColumn") === "" ? null : Number(value("debitColumn")),
      creditColumn: value("creditColumn") === "" ? null : Number(value("creditColumn")),
      referenceColumn: value("referenceColumn") === "" ? null : Number(value("referenceColumn")),
      creditValue: value("creditValue").trim() || "C", debitValue: value("debitValue").trim() || "D",
      defaultExpenseCategory: value("defaultExpenseCategory"), columnHeaders: JSON.parse(form.dataset.columnHeaders || "[]")
    };
  }

  async function readCsvTemplateSample(file = document.getElementById("financial-csv-template-form").elements.sampleFile.files[0]) {
    const form = document.getElementById("financial-csv-template-form");
    const save = document.getElementById("financial-csv-save-template");
    if (!file) {
      if (editingCsvTemplate) { save.disabled = false; csvFeedback("Modelo carregado. Revise os campos e salve as alterações.", "success"); }
      return;
    }
    if (file.size > 5 * 1024 * 1024) { save.disabled = true; csvFeedback("O arquivo de exemplo deve ter até 5 MB.", "error"); return; }
    try {
      const csv = window.AgendaGamaFinancialCsv;
      const isXlsx = /\.xlsx$/i.test(file.name || "");
      templateSampleText = isXlsx ? "" : await file.text();
      const delimiter = isXlsx ? ";" : form.elements.delimiter.value === "auto" ? csv.detectDelimiter(templateSampleText) : form.elements.delimiter.value;
      templateSampleRows = isXlsx ? await csv.parseXlsx(await file.arrayBuffer()) : csv.parseDelimited(templateSampleText, delimiter);
      const rows = templateSampleRows;
      if (!rows.length) throw new Error("O arquivo de exemplo está vazio.");
      const keywords = ["data", "historico", "descricao", "valor", "debito", "credito", "documento"];
      const detectedHeader = rows.slice(0, 20).reduce((best, row, index) => {
        const score = row.filter((value) => keywords.some((keyword) => normalize(value).includes(keyword))).length;
        return score > best.score ? { index, score } : best;
      }, { index: 0, score: 0 }).index;
      const headerSelect = form.elements.headerRowIndex;
      headerSelect.innerHTML = rows.slice(0, 30).map((_, index) => `<option value="${index}">Linha ${index + 1}</option>`).join("");
      const savedHeaderIndex = Number(editingCsvTemplate?.config?.headerRowIndex);
      headerSelect.value = Number.isInteger(savedHeaderIndex) && savedHeaderIndex >= 0 && savedHeaderIndex < Math.min(rows.length, 30) ? String(savedHeaderIndex) : String(detectedHeader);
      const headerRowIndex = form.elements.hasHeader.checked ? Number(headerSelect.value) : -1;
      const header = headerRowIndex >= 0 ? rows[headerRowIndex].map((value, index) => String(value ?? `Coluna ${index + 1}`)) : rows[0].map((_, index) => `Coluna ${index + 1}`);
      form.dataset.columnHeaders = JSON.stringify(header);
      const prior = editingCsvTemplate?.config || {};
      fillCsvColumnSelectors(header, { ...suggestCsvColumns(header), ...prior });
      const config = csvTemplateConfig(form);
      const parsed = csv.parseRowsWithTemplate(rows, config);
      save.disabled = parsed.transactions.length === 0;
      const label = isXlsx ? `Excel · cabeçalho na linha ${headerRowIndex + 1}` : `CSV · separador ${delimiter === "\t" ? "tabulação" : `“${delimiter}”`}`;
      csvFeedback(`${header.length} coluna(s) detectada(s) (${label}). ${parsed.transactions.length} linha(s) de dados reconhecidas${parsed.skipped.length ? `; ${parsed.skipped.length} ignorada(s) no exemplo` : ""}.`, parsed.transactions.length ? "success" : "error");
    } catch (error) { save.disabled = true; csvFeedback(error.message || "Não foi possível ler o arquivo de exemplo.", "error"); }
  }

  function renderBankTemplates() {
    const select = document.querySelector('#financial-statement-import-form [name="templateId"]');
    const selected = select.value;
    select.innerHTML = `<option value="">Selecione um modelo</option>${bankTemplates.map((template) => `<option value="${esc(template.id)}">${esc(template.bank_name)} · ${esc(template.template_name)}</option>`).join("")}`;
    if (bankTemplates.some((template) => template.id === selected)) select.value = selected;
    const host = document.getElementById("financial-csv-templates-list");
    host.innerHTML = bankTemplates.length ? bankTemplates.map((template) => `<article class="financial-csv-template-row"><div><strong>${esc(template.bank_name)}</strong><small>${esc(template.template_name)}</small></div><button class="btn secondary" type="button" data-edit-csv-template="${esc(template.id)}">Editar</button></article>`).join("") : '<p class="financial-empty">Cadastre um modelo usando um CSV de exemplo do banco.</p>';
    host.querySelectorAll("[data-edit-csv-template]").forEach((button) => button.addEventListener("click", () => openCsvTemplate(bankTemplates.find((item) => item.id === button.dataset.editCsvTemplate))));
  }

  function renderBankImports() {
    const host = document.getElementById("financial-bank-imports-list");
    const voided = new Set(bankImports.voids.map((item) => item.import_id));
    host.innerHTML = bankImports.imports.length ? bankImports.imports.map((item) => {
      const template = bankTemplates.find((entry) => entry.id === item.template_id);
      const isVoided = voided.has(item.id);
      return `<article class="financial-csv-template-row"><div><strong>${esc(item.file_name)}</strong><small>${esc(template ? `${template.bank_name} · ${template.template_name}` : "Modelo removido")} · ${new Date(item.created_at).toLocaleDateString("pt-BR")} · ${new Date(`${item.coverage_start}T12:00:00`).toLocaleDateString("pt-BR")}–${new Date(`${item.coverage_end}T12:00:00`).toLocaleDateString("pt-BR")}</small><small>${item.inserted_count} incluída(s), ${item.duplicate_count} duplicada(s)${isVoided ? " · estornada" : ""}</small></div>${isVoided ? "" : `<button class="btn secondary" type="button" data-void-csv-import="${esc(item.id)}">Estornar</button>`}</article>`;
    }).join("") : '<p class="financial-empty">Ainda não há importações de extrato.</p>';
    host.querySelectorAll("[data-void-csv-import]").forEach((button) => button.addEventListener("click", async () => {
      const reason = window.prompt("Motivo para estornar esta importação:");
      if (reason === null) return;
      try {
        await window.AgendaGamaFinancialService.voidFinancialBankImport(button.dataset.voidCsvImport, reason, session);
        await loadFinancialBankAssets(); await loadFinancialDashboard();
      } catch (error) { window.alert(error.message || "Não foi possível estornar a importação."); }
    }));
  }

  async function loadFinancialBankAssets() {
    if (!dashboardAuthorized) return;
    const feedback = document.getElementById("financial-statement-feedback");
    try {
      [bankTemplates, bankImports] = await Promise.all([
        window.AgendaGamaFinancialService.listFinancialCsvTemplates(session),
        window.AgendaGamaFinancialService.listFinancialBankImports(session)
      ]);
      renderBankTemplates(); renderBankImports();
    } catch (error) { feedback.textContent = error.message || "Não foi possível carregar modelos e importações."; feedback.className = "financial-dashboard-feedback is-error"; }
  }

  function openCsvTemplate(template = null) {
    const form = document.getElementById("financial-csv-template-form");
    editingCsvTemplate = template;
    templateSampleText = ""; templateSampleRows = [];
    form.hidden = false; form.reset();
    form.elements.sampleFile.required = !template;
    form.elements.bankName.value = template?.bank_name || "";
    form.elements.templateName.value = template?.template_name || "";
    const config = template?.config || {};
    for (const name of ["delimiter", "dateFormat", "decimalFormat", "amountMode", "creditValue", "debitValue", "defaultExpenseCategory"]) if (config[name] != null) form.elements[name].value = config[name];
    form.elements.hasHeader.checked = config.hasHeader ?? Number(config.headerRowIndex ?? 0) === 0;
    document.getElementById("financial-csv-save-template").disabled = !template;
    form.querySelector(".financial-csv-column-mapping").hidden = true;
    csvFeedback(template ? "Altere o nome ou as opções; envie novo CSV de exemplo para reconfigurar as colunas." : "Envie uma amostra CSV para detectar as colunas.");
    if (template) {
      const headers = config.columnHeaders || [];
      if (headers.length) { form.dataset.columnHeaders = JSON.stringify(headers); fillCsvColumnSelectors(headers, config); }
      updateCsvAmountMode();
    }
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function previewStatement() {
    const form = document.getElementById("financial-statement-import-form");
    const feedback = document.getElementById("financial-statement-feedback");
    const file = form.elements.statementFile.files[0];
    const template = bankTemplates.find((item) => item.id === form.elements.templateId.value);
    const preview = document.getElementById("financial-statement-preview");
    const confirm = document.getElementById("financial-statement-confirm");
    statementPreview = null; confirm.disabled = true; preview.hidden = true;
    if (!file || !template) { feedback.textContent = "Selecione um modelo e um arquivo CSV ou Excel."; feedback.className = "financial-dashboard-feedback is-error"; return; }
    if (file.size > 15 * 1024 * 1024) { feedback.textContent = "O extrato deve ter até 15 MB."; feedback.className = "financial-dashboard-feedback is-error"; return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = await window.AgendaGamaFinancialCsv.parseFileWithTemplate(file, template.config);
      const start = form.elements.coverageStart.value; const end = form.elements.coverageEnd.value;
      const outOfRange = parsed.transactions.filter((row) => row.date < start || row.date > end);
      if (!start || !end || start > end || outOfRange.length) throw new Error("Informe o período correto e confirme que todas as datas do CSV estão dentro dele.");
      if (!parsed.transactions.length) throw new Error("Nenhuma movimentação válida foi identificada. Confira o mapeamento do modelo.");
      if (parsed.transactions.length > 5000) throw new Error("O extrato excede o limite de 5.000 movimentações por arquivo.");
      statementPreview = { file, bytes, parsed };
      document.getElementById("financial-statement-preview-rows").innerHTML = parsed.transactions.map((row, index) => `<tr><td><input type="checkbox" data-statement-include="${index}" aria-label="Incluir ${esc(row.description)}" ${row.direction === "expense" ? "checked" : ""}></td><td>${new Date(`${row.date}T12:00:00`).toLocaleDateString("pt-BR")}</td><td>${row.direction === "income" ? "Entrada" : "Saída"}</td><td>${esc(row.description)}</td><td><select data-statement-category="${index}" aria-label="Categoria de ${esc(row.description)}">${categoryOptionsFor(row.direction).map(([key, label]) => `<option value="${esc(key)}" ${key === row.category ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></td><td>${money.format(row.amountCents / 100)}</td></tr>`).join("");
      document.getElementById("financial-statement-skipped").textContent = parsed.skipped.length ? `${parsed.skipped.length} linha(s) serão ignoradas por não corresponderem ao modelo (ex.: saldo inicial, cabeçalhos ou linhas sem valor).` : "Todas as linhas foram reconhecidas.";
      preview.hidden = false;
      document.querySelectorAll("[data-statement-include]").forEach((checkbox) => checkbox.addEventListener("change", updateStatementSelectionSummary));
      updateStatementSelectionSummary();
      feedback.textContent = `Prévia pronta para ${file.name}. O arquivo só será gravado após você confirmar.`; feedback.className = "financial-dashboard-feedback is-success";
    } catch (error) { feedback.textContent = error.message || "Não foi possível gerar a prévia."; feedback.className = "financial-dashboard-feedback is-error"; }
  }

  function updateStatementSelectionSummary() {
    if (!statementPreview) return;
    const selected = Array.from(document.querySelectorAll("[data-statement-include]:checked"), (box) => Number(box.dataset.statementInclude));
    const selectedRows = selected.map((index) => statementPreview.parsed.transactions[index]);
    const incomes = selectedRows.filter((row) => row.direction === "income").length;
    const expenses = selectedRows.length - incomes;
    document.getElementById("financial-statement-preview-summary").innerHTML = `<strong>${statementPreview.parsed.transactions.length} movimentação(ões) identificada(s)</strong><span>${selectedRows.length} selecionada(s) para importar · ${expenses} saída(s) · ${incomes} entrada(s)</span>`;
    document.getElementById("financial-statement-confirm").disabled = selectedRows.length === 0;
  }

  async function saveStatementImport(event) {
    event.preventDefault();
    if (!dashboardAuthorized || !statementPreview) return;
    const form = event.currentTarget; const confirm = document.getElementById("financial-statement-confirm"); const feedback = document.getElementById("financial-statement-feedback");
    confirm.disabled = true; feedback.textContent = "Gravando movimentações com segurança..."; feedback.className = "financial-dashboard-feedback";
    try {
      const transactions = statementPreview.parsed.transactions.map((row, index) => ({
        ...row,
        include: document.querySelector(`[data-statement-include="${index}"]`)?.checked === true,
        category: document.querySelector(`[data-statement-category="${index}"]`)?.value || row.category
      })).filter((row) => row.include).map(({ include, ...row }) => row);
      if (!transactions.length) throw new Error("Marque ao menos uma movimentação para importar.");
      const fullFileHash = await window.AgendaGamaFinancialCsv.sha256(statementPreview.bytes);
      const selectedFileHash = await window.AgendaGamaFinancialCsv.sha256(JSON.stringify({
        file: fullFileHash,
        selected: transactions.map(({ date, direction, description, amountCents, reference, duplicateIndex }) => [date, direction, description, amountCents, reference, duplicateIndex])
      }));
      const result = await window.AgendaGamaFinancialService.importFinancialBankStatement({
        templateId: form.elements.templateId.value, fileName: statementPreview.file.name,
        fileSha256: selectedFileHash,
        coverageStart: form.elements.coverageStart.value, coverageEnd: form.elements.coverageEnd.value, transactions
      }, session);
      feedback.textContent = result.duplicateFile ? "Este arquivo já foi importado anteriormente; não foram criados lançamentos duplicados." : `Importação concluída: ${result.inserted} lançamento(s) novo(s), ${result.duplicates} duplicado(s) ignorado(s).`;
      feedback.className = "financial-dashboard-feedback is-success";
      statementPreview = null; form.reset(); document.getElementById("financial-statement-preview").hidden = true;
      await loadFinancialBankAssets(); await loadFinancialDashboard();
    } catch (error) { feedback.textContent = error.message || "Não foi possível importar o extrato."; feedback.className = "financial-dashboard-feedback is-error"; confirm.disabled = false; }
  }

  function openAgreement(accountId) {
    selectedDelinquent = delinquency.find((item) => item.account_id === accountId);
    if (!selectedDelinquent) return;
    const form = document.getElementById("agreement-form"); form.reset(); form.elements.accountId.value = accountId; form.elements.installments.value = "1"; form.elements.discount.value = "0"; form.elements.fee.value = "0";
    const first = new Date(); first.setDate(first.getDate() + 7); form.elements.firstDueDate.value = first.toISOString().slice(0, 10);
    document.getElementById("agreement-summary").textContent = `${selectedDelinquent.student_name}: ${money.format(Number(selectedDelinquent.overdue_amount_cents) / 100)} em ${selectedDelinquent.overdue_count} cobrança(s).`;
    document.getElementById("agreement-feedback").textContent = ""; document.getElementById("agreement-modal").hidden = false;
  }

  function fillBillingForm(row) {
    const form = document.getElementById("financial-billing-form");
    form.hidden = false;
    for (const name of ["billingName", "billingDocument", "billingEmail", "billingAddress", "billingDistrict", "billingCity", "billingState", "billingPostalCode"]) {
      const key = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
      form.elements[name].value = row?.[key] || "";
    }
  }
  async function completeAddressFromPostalCode(form) {
    const postalCode = String(form.elements.billingPostalCode.value || "").replace(/\D/g, "");
    if (postalCode.length !== 8) return;
    try {
      const response = await fetch(`https://viacep.com.br/ws/${postalCode}/json/`, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const address = await response.json();
      if (address.erro) return;
      if (!form.elements.billingCity.value && address.localidade) form.elements.billingCity.value = address.localidade;
      if (!form.elements.billingState.value && address.uf) form.elements.billingState.value = address.uf;
      if (!form.elements.billingDistrict.value && address.bairro) form.elements.billingDistrict.value = address.bairro;
    } catch (error) {
      console.warn("[Agenda Gama] Não foi possível completar o endereço pelo CEP.", error);
    }
  }
  async function saveBillingForm() {
    const form = document.getElementById("financial-billing-form");
    if (!form.reportValidity()) throw new Error("Confira os dados do responsável pela cobrança.");
    const values = Object.fromEntries(new FormData(form));
    const saved = await window.AgendaGamaFinancialService.updateBillingAccount(selectedCharge.account_id, values, session);
    const chargeId = selectedCharge.id;
    selectedCharge = { ...selectedCharge, ...saved, id: chargeId, account_id: saved.id || selectedCharge.account_id };
    charges = charges.map((row) => row.id === selectedCharge.id ? selectedCharge : row);
  }
  function openPayment(id) { selectedCharge = charges.find((row) => row.id === id); fillBillingForm(selectedCharge); document.getElementById("financial-modal-title").textContent = "Emitir cobrança"; document.getElementById("financial-modal-description").textContent = "Confira os dados do responsável antes de emitir."; document.getElementById("financial-modal-student").textContent = selectedCharge?.student_name || "Aluno"; document.getElementById("financial-consult-documents").hidden = false; document.getElementById("financial-student-documents").hidden = true; document.getElementById("financial-student-documents").innerHTML = ""; document.getElementById("financial-methods").hidden = false; document.getElementById("financial-payment-result").innerHTML = ""; document.querySelector(".financial-modal-footer").classList.remove("has-payment-result"); document.getElementById("financial-modal").hidden = false; }
  async function consultStudentDocuments() {
    if (!selectedCharge) return;
    const button = document.getElementById("financial-consult-documents");
    const panel = document.getElementById("financial-student-documents");
    button.disabled = true; button.textContent = "Consultando..."; panel.hidden = false; panel.innerHTML = '<p class="financial-documents-feedback">Buscando a ficha protegida do aluno...</p>';
    try {
      const data = await window.AgendaGamaFinancialService.getStudentDocuments(selectedCharge.id, session);
      const form = document.getElementById("financial-billing-form");
      const cpfButtons = (data.cpfOptions || []).map((option) => `<button type="button" class="financial-cpf-option" data-use-cpf="${esc(option.document)}" data-use-name="${esc(option.name || "")}"><span>${esc(option.source)}</span><strong>${esc(option.name || "Responsável")}</strong><small>CPF •••.${esc(option.document.slice(-3))}-••</small></button>`).join("");
      const documentLinks = (data.documents || []).map((document) => `<a class="financial-document-link${document.url ? "" : " is-disabled"}" ${document.url ? `href="${esc(document.url)}" target="_blank" rel="noopener noreferrer"` : 'aria-disabled="true"'}><span>▤</span><div><strong>${esc(document.name || document.fileName || "Documento")}</strong><small>${esc(document.subcategory || document.category || "Arquivo do aluno")}</small></div><b>${document.url ? "Abrir" : "Indisponível"}</b></a>`).join("");
      panel.innerHTML = `<div class="financial-documents-heading"><div><strong>Ficha de ${esc(data.student?.name || selectedCharge.student_name)}</strong><small>Dados visíveis somente para a equipe autorizada.</small></div><button type="button" class="financial-documents-close" aria-label="Ocultar consulta">×</button></div>${cpfButtons ? `<div class="financial-cpf-options"><p>Escolha o CPF do responsável pela cobrança:</p>${cpfButtons}</div>` : '<p class="financial-documents-feedback">Nenhum CPF foi encontrado na ficha.</p>'}${documentLinks ? `<div class="financial-document-list"><p>Documentos encontrados (${data.documents.length})</p>${documentLinks}</div>` : '<p class="financial-documents-feedback">Nenhum documento anexado para este aluno.</p>'}`;
      if (!form.elements.billingAddress.value && data.address?.address) form.elements.billingAddress.value = data.address.address;
      if (!form.elements.billingDistrict.value && data.address?.district) form.elements.billingDistrict.value = data.address.district;
      if (!form.elements.billingPostalCode.value && data.address?.postalCode) form.elements.billingPostalCode.value = data.address.postalCode;
      if (!form.elements.billingEmail.value && data.responsible?.email) form.elements.billingEmail.value = data.responsible.email;
      await completeAddressFromPostalCode(form);
      panel.querySelectorAll("[data-use-cpf]").forEach((item) => item.addEventListener("click", () => { form.elements.billingDocument.value = item.dataset.useCpf; if (item.dataset.useName) form.elements.billingName.value = item.dataset.useName; panel.querySelectorAll("[data-use-cpf]").forEach((choice) => choice.classList.toggle("is-selected", choice === item)); form.elements.billingDocument.focus(); }));
      panel.querySelector(".financial-documents-close").addEventListener("click", () => { panel.hidden = true; });
    } catch (error) { panel.innerHTML = `<p class="financial-documents-feedback is-error">${esc(error.message || "Não foi possível consultar a ficha.")}</p>`; }
    finally { button.disabled = false; button.textContent = "Consultar documentos do aluno"; }
  }
  function viewPayment(id) {
    selectedCharge = charges.find((row) => row.id === id);
    document.getElementById("financial-modal-title").textContent = "Dados para pagamento";
    document.getElementById("financial-modal-description").textContent = "Use o Pix ou boleto disponibilizado pela escola.";
    document.getElementById("financial-billing-form").hidden = true;
    document.getElementById("financial-consult-documents").hidden = true;
    document.getElementById("financial-student-documents").hidden = true;
    document.getElementById("financial-methods").hidden = true;
    document.getElementById("financial-payment-result").innerHTML = paymentResultMarkup(selectedCharge);
    document.getElementById("financial-modal").hidden = false;
  }
  function paymentResultMarkup(charge, emitted = false) {
    const items = [];
    if (Number(charge.discount_cents || 0) > 0 && charge.discount_deadline) {
      const percent = Number(charge.discount_percent || 0);
      const discountLabel = percent > 0 ? `${percent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% (${money.format(Number(charge.discount_cents) / 100)})` : money.format(Number(charge.discount_cents) / 100);
      items.push(`<div class="financial-discount-note"><strong>Desconto para pagamento antecipado</strong><span>${discountLabel} até ${new Date(`${charge.discount_deadline}T12:00:00`).toLocaleDateString("pt-BR")} · total com desconto ${money.format((Number(charge.amount_cents) - Number(charge.discount_cents)) / 100)}</span></div>`);
    }
    if (charge.pix_copy_paste) items.push(`<div class="financial-payment-code"><span>Pix copia e cola</span><code>${esc(charge.pix_copy_paste)}</code><button type="button" class="btn secondary" data-copy-payment="${esc(charge.pix_copy_paste)}">Copiar código Pix</button></div>`);
    if (charge.boleto_barcode) items.push(`<div class="financial-payment-code"><span>Linha digitável</span><code>${esc(charge.boleto_barcode)}</code><button type="button" class="btn secondary" data-copy-payment="${esc(charge.boleto_barcode)}">Copiar linha digitável</button></div>`);
    const canGeneratePdf = Boolean(charge.id && charge.boleto_barcode);
    const openButton = charge.boleto_url ? `<a class="btn primary financial-open-boleto" href="${esc(charge.boleto_url)}" target="_blank" rel="noopener noreferrer">Abrir boleto</a>` : canGeneratePdf ? `<button type="button" class="btn primary financial-open-boleto" data-boleto-pdf="${esc(charge.id)}">Abrir boleto em PDF</button>` : `<small class="financial-no-boleto">Aguardando o Santander devolver a linha digitável do boleto.</small>`;
    return `<div class="financial-success">${emitted ? "<strong>Cobrança emitida com sucesso.</strong>" : ""}${items.join("")}${openButton}</div>`;
  }
  async function issue(method) { const result = document.getElementById("financial-payment-result"); result.textContent = "Salvando dados e emitindo cobrança..."; try { await saveBillingForm(); const updated = await window.AgendaGamaFinancialService.issueCharge(selectedCharge.id, method, session); selectedCharge = { ...selectedCharge, ...updated }; charges = charges.map((row) => row.id === updated.id ? { ...row, ...updated } : row); result.innerHTML = paymentResultMarkup(selectedCharge, true); document.getElementById("financial-methods").hidden = true; document.querySelector(".financial-modal-footer").classList.add("has-payment-result"); render(); } catch (error) { result.textContent = error.message; } }
  async function openBoletoPdf(chargeId, button) { const original = button.textContent; const preview = window.open("about:blank", "_blank"); if (preview) preview.opener = null; button.disabled = true; button.textContent = "Gerando PDF..."; try { const file = await window.AgendaGamaFinancialService.getBoletoPdf(chargeId, session); const binary = atob(file.contentBase64); const bytes = new Uint8Array(binary.length); for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index); const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType || "application/pdf" })); if (preview && !preview.closed) preview.location.href = url; else { const link = document.createElement("a"); link.href = url; link.download = file.fileName || "boleto.pdf"; link.click(); } setTimeout(() => URL.revokeObjectURL(url), 60000); } catch (error) { if (preview && !preview.closed) preview.close(); window.alert(error.message || "Não foi possível gerar o PDF do boleto."); } finally { button.disabled = false; button.textContent = original; } }
  async function cancelCharge(id) { const row = charges.find((item) => item.id === id); if (!row) return; const reason = window.prompt(`Motivo do cancelamento de ${row.description}:`); if (reason === null) return; if (reason.trim().length < 5) { window.alert("Informe um motivo com pelo menos 5 caracteres."); return; } if (!window.confirm("Cancelar esta cobrança? Cobranças pagas não podem ser canceladas.")) return; try { const updated = await window.AgendaGamaFinancialService.cancelCharge(id, reason, session); charges = charges.map((item) => item.id === updated.id ? { ...item, ...updated } : item); render(); } catch (error) { window.alert(error.message || "Não foi possível cancelar a cobrança."); } }
  function exportCsv() { const header = ["Aluno", "Tipo", "Descrição", "Competência", "Vencimento", "Status", "Valor"]; const rows = charges.map((row) => [row.student_name, labels[row.charge_type], row.description, `${row.reference_month || ""}/${row.reference_year}`, row.due_date, labels[effectiveStatus(row)], (row.amount_cents / 100).toFixed(2)]); const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\n"); const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); link.download = `financeiro-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(link.href); }
  async function createManualRemittance(){ if(!selectedRemittanceIds.size)return; try{await window.AgendaGamaFinancialService.createCnabBatch({origin:"manual",chargeIds:Array.from(selectedRemittanceIds)},session); selectedRemittanceIds.clear(); remittances=await window.AgendaGamaFinancialService.listCnabBatches(session); render(); renderControls(); switchView("remittances");}catch(error){window.alert(error.message||"Não foi possível preparar a remessa.");}}
  async function decideRemittance(id,approved){const reason=approved?null:window.prompt("Motivo da rejeição:"); if(!approved&&reason===null)return; try{await window.AgendaGamaFinancialService.decideCnabBatch(id,approved,reason,session); remittances=await window.AgendaGamaFinancialService.listCnabBatches(session); renderControls();}catch(error){window.alert(error.message||"Não foi possível registrar a decisão.");}}
  async function generateRemittanceFile(id){const value=window.prompt("Número sequencial do arquivo homologado pelo financeiro:"); if(value===null)return; try{const result=await window.AgendaGamaFinancialService.generateCnabFile(id,Number(value),session); const link=document.createElement("a"); link.href=URL.createObjectURL(new Blob([result.content],{type:"text/plain;charset=us-ascii"})); link.download=result.file.original_name; link.click(); URL.revokeObjectURL(link.href); remittances=await window.AgendaGamaFinancialService.listCnabBatches(session); renderControls();}catch(error){window.alert(error.message||"Não foi possível gerar o arquivo.");}}

  async function mount() {
    ["financial-modal", "agreement-modal"].forEach((id) => {
      const modal = document.getElementById(id);
      if (modal && modal.parentElement !== document.body) document.body.appendChild(modal);
    });
    session = await window.AgendaGamaAuth.getSession(); if (!session) return;
    const staff = ["administrador", "funcionarios"].includes(session.role);
    if (staff) {
      try { dashboardAuthorized = await window.AgendaGamaFinancialService.canAccessFinancialDashboard(session); }
      catch { dashboardAuthorized = false; }
    }
    document.querySelector('[data-financial-view="dashboard"]').hidden = !dashboardAuthorized;
    document.querySelector('[data-financial-view="payables"]').hidden = !dashboardAuthorized;
    document.querySelector('[data-financial-link="payroll"]').hidden = !dashboardAuthorized;
    document.querySelector('[data-financial-view="statements"]').hidden = !dashboardAuthorized;
    document.querySelector('#financial-status option[value="draft"]').textContent = staff ? "Rascunho" : "Aguardando emissão";
    document.getElementById("financial-title").textContent = staff ? "Gestão financeira" : "Meu financeiro";
    document.getElementById("financial-description").textContent = staff ? "Controle mensalidades, matrícula, cobranças e histórico." : "Consulte cobranças, vencimentos e meios de pagamento dos alunos vinculados.";
    document.getElementById("financial-environment").textContent = window.AgendaGamaFinancialService.environment;
    document.getElementById("financial-environment-card").hidden = !staff;
    document.getElementById("financial-new").hidden = !staff; document.getElementById("financial-export").hidden = !staff; document.getElementById("financial-remittance").hidden = !staff;
    document.getElementById("financial-form-panel").hidden = true;
    document.getElementById("financial-year").value = new Date().getFullYear();
    let loadError = null;
    try {
      charges = await window.AgendaGamaFinancialService.listCharges(session);
      if (staff) [financialStudents, delinquency, agreements, remittances] = await Promise.all([window.AgendaGamaFinancialService.listFinancialStudents(session), window.AgendaGamaFinancialService.listDelinquency(session), window.AgendaGamaFinancialService.listAgreements(session), window.AgendaGamaFinancialService.listCnabBatches(session)]);
    } catch (error) {
      charges = []; financialStudents = []; loadError = error.message || "Não foi possível carregar os dados financeiros reais.";
    }
    setupPeriodForm(); setupDiscountModes(); render(); if (staff) { document.getElementById("financial-control").hidden = false; renderControls(); }
    const today = new Date();
    document.getElementById("financial-dashboard-start").value = `${today.getFullYear()}-01-01`;
    document.getElementById("financial-dashboard-end").value = dashboardDate(today);
    if (dashboardAuthorized) {
      await refreshFinancialCategories();
      await Promise.all([loadFinancialDashboard(), refreshPayableData()]);
      const now = new Date();
      document.getElementById("financial-payable-form").elements.dueDate.value = dashboardDate(now);
      document.getElementById("financial-payable-form").elements.recurrenceUntil.value = dashboardDate(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
      switchView("dashboard");
    }
    if (loadError) { const empty = document.getElementById("financial-empty"); empty.hidden = false; empty.textContent = loadError; empty.classList.add("financial-batch-error"); }
    ["financial-search", "financial-status", "financial-type", "financial-year"].forEach((id) => document.getElementById(id).addEventListener("input", render));
    document.getElementById("financial-new").addEventListener("click", () => { if (staff) { document.getElementById("financial-form-panel").hidden = false; document.getElementById("financial-student-search").focus(); } });
    document.querySelectorAll("[data-charge-form]").forEach((button) => button.addEventListener("click", () => {
      const custom = button.dataset.chargeForm === "custom";
      document.getElementById("financial-form").hidden = custom;
      document.getElementById("financial-custom-form").hidden = !custom;
      document.querySelectorAll("[data-charge-form]").forEach((tab) => {
        const active = tab === button;
        tab.classList.toggle("primary", active);
        tab.classList.toggle("secondary", !active);
      });
    }));
    document.getElementById("financial-close").addEventListener("click", () => document.getElementById("financial-form-panel").hidden = true);
    document.getElementById("financial-export").addEventListener("click", exportCsv);
    document.getElementById("financial-remittance").addEventListener("click", createManualRemittance);
    document.getElementById("financial-dashboard-apply").addEventListener("click", loadFinancialDashboard);
    document.getElementById("financial-dashboard-search").addEventListener("input", renderFinancialDashboard);
    document.getElementById("financial-dashboard-direction").addEventListener("change", renderFinancialDashboard);
    document.getElementById("financial-dashboard-category").addEventListener("change", renderFinancialDashboard);
    document.getElementById("financial-dashboard-export").addEventListener("click", exportFinancialDashboard);
    document.getElementById("financial-expense-add-category").addEventListener("click", () => addFinancialCategory(document.getElementById("financial-expense-new-category"), "expense", document.getElementById("financial-expense-category-feedback")));
    document.getElementById("financial-payable-add-category").addEventListener("click", () => addFinancialCategory(document.getElementById("financial-payable-new-category"), "expense", document.getElementById("financial-payable-category-feedback")));
    document.getElementById("financial-statement-add-category").addEventListener("click", () => addFinancialCategory(document.getElementById("financial-statement-new-category"), document.getElementById("financial-statement-new-category-direction").value, document.getElementById("financial-statement-category-feedback")));
    document.getElementById("financial-statement-select-expenses").addEventListener("click", () => {
      document.querySelectorAll("[data-statement-include]").forEach((checkbox) => { const row = statementPreview?.parsed.transactions[Number(checkbox.dataset.statementInclude)]; checkbox.checked = row?.direction === "expense"; });
      updateStatementSelectionSummary();
    });
    document.getElementById("financial-statement-clear-selection").addEventListener("click", () => {
      document.querySelectorAll("[data-statement-include]").forEach((checkbox) => { checkbox.checked = false; });
      updateStatementSelectionSummary();
    });
    document.getElementById("financial-expense-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!dashboardAuthorized) return;
      const form = event.currentTarget; const feedback = document.getElementById("financial-expense-feedback");
      const input = Object.fromEntries(new FormData(form));
      try {
        await window.AgendaGamaFinancialService.createFinancialExpense(input, session);
        feedback.textContent = "Saída registrada e incluída no painel."; feedback.className = "financial-wide financial-batch-success";
        form.reset(); form.elements.occurredOn.value = dashboardDate(new Date());
        await loadFinancialDashboard();
      } catch (error) {
        feedback.textContent = error.message || "Não foi possível registrar a saída."; feedback.className = "financial-wide financial-batch-error";
      }
    });
    const payableForm = document.getElementById("financial-payable-form");
    payableForm.elements.recurring.addEventListener("change", () => {
      payableForm.querySelectorAll("[data-recurring-fields]").forEach((field) => { field.hidden = !payableForm.elements.recurring.checked; });
      payableForm.elements.recurrenceUntil.required = payableForm.elements.recurring.checked;
    });
    payableForm.addEventListener("submit", async (event) => {
      event.preventDefault(); if (!dashboardAuthorized) return;
      const feedback = document.getElementById("financial-payable-feedback");
      try {
        const created = await window.AgendaGamaFinancialService.createFinancialPayable(Object.fromEntries(new FormData(payableForm)), session);
        feedback.textContent = `${created.length || 1} conta(s) cadastrada(s).`; feedback.className = "financial-wide financial-batch-success";
        payableForm.reset(); payableForm.elements.dueDate.value = dashboardDate(new Date()); payableForm.elements.recurrenceUntil.value = dashboardDate(new Date(new Date().getFullYear() + 1, new Date().getMonth(), new Date().getDate()));
        payableForm.querySelectorAll("[data-recurring-fields]").forEach((field) => { field.hidden = true; }); payableForm.elements.recurrenceUntil.required = false;
        await refreshPayableData();
      } catch (error) { feedback.textContent = error.message || "Não foi possível cadastrar a conta."; feedback.className = "financial-wide financial-batch-error"; }
    });
    document.getElementById("financial-payable-search").addEventListener("input", renderPayables);
    document.getElementById("financial-payable-status").addEventListener("change", renderPayables);
    document.getElementById("financial-payable-date-from").addEventListener("change", renderPayables);
    document.getElementById("financial-payable-date-to").addEventListener("change", renderPayables);
    document.getElementById("financial-payable-period-clear").addEventListener("click", () => {
      document.getElementById("financial-payable-date-from").value = "";
      document.getElementById("financial-payable-date-to").value = "";
      renderPayables();
    });
    const recurringAmountModal = document.getElementById("financial-recurring-amount-modal");
    document.getElementById("financial-recurring-amount-close").addEventListener("click", () => { recurringAmountModal.hidden = true; });
    document.getElementById("financial-recurring-amount-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!dashboardAuthorized) return;
      const form = event.currentTarget;
      const feedback = document.getElementById("financial-recurring-amount-feedback");
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        const changed = await window.AgendaGamaFinancialService.updateRecurringPayableAmount(form.elements.payableId.value, form.elements.amount.value, form.elements.scope.value, session);
        feedback.textContent = `${changed} conta(s) em aberto atualizada(s). Itens pagos ou aguardando aprovação foram preservados.`;
        feedback.className = "financial-wide financial-batch-success";
        await refreshPayableData();
        window.setTimeout(() => { recurringAmountModal.hidden = true; }, 900);
      } catch (error) {
        feedback.textContent = error.message || "Não foi possível atualizar o valor.";
        feedback.className = "financial-wide financial-batch-error";
      } finally { submit.disabled = false; }
    });
    document.getElementById("financial-modal-close").addEventListener("click", () => document.getElementById("financial-modal").hidden = true);
    document.getElementById("financial-payment-result").addEventListener("click", async (event) => { const pdfButton = event.target.closest("[data-boleto-pdf]"); if (pdfButton) { await openBoletoPdf(pdfButton.dataset.boletoPdf, pdfButton); return; } const button = event.target.closest("[data-copy-payment]"); if (!button) return; const original = button.textContent; try { await navigator.clipboard.writeText(button.dataset.copyPayment); button.textContent = "Copiado!"; } catch { window.prompt("Copie o código abaixo:", button.dataset.copyPayment); } setTimeout(() => { button.textContent = original; }, 1800); });
    document.getElementById("financial-consult-documents").addEventListener("click", consultStudentDocuments);
    document.querySelector('#financial-billing-form [name="billingPostalCode"]').addEventListener("blur", (event) => completeAddressFromPostalCode(event.currentTarget.form));
    document.getElementById("agreement-close").addEventListener("click", () => document.getElementById("agreement-modal").hidden = true);
    document.getElementById("financial-expense-form").elements.occurredOn.value = dashboardDate(new Date());
    document.querySelectorAll("[data-financial-view]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.financialView)));
    const todayForImport = new Date(); const monthStart = new Date(todayForImport.getFullYear(), todayForImport.getMonth(), 1);
    const statementForm = document.getElementById("financial-statement-import-form");
    statementForm.elements.coverageStart.value = dashboardDate(monthStart); statementForm.elements.coverageEnd.value = dashboardDate(todayForImport);
    document.getElementById("financial-template-new").addEventListener("click", () => openCsvTemplate());
    document.getElementById("financial-csv-cancel-template").addEventListener("click", () => { document.getElementById("financial-csv-template-form").hidden = true; editingCsvTemplate = null; });
    const templateForm = document.getElementById("financial-csv-template-form");
    templateForm.elements.sampleFile.addEventListener("change", () => readCsvTemplateSample().catch((error) => csvFeedback(error.message, "error")));
    templateForm.elements.delimiter.addEventListener("change", () => { if (templateForm.elements.sampleFile.files[0]) readCsvTemplateSample(); });
    templateForm.elements.hasHeader.addEventListener("change", () => { if (templateForm.elements.sampleFile.files[0]) readCsvTemplateSample(); });
    templateForm.elements.headerRowIndex.addEventListener("change", () => {
      if (!templateForm.elements.sampleFile.files[0] || !templateForm.elements.hasHeader.checked) return;
      const header = templateSampleRows[Number(templateForm.elements.headerRowIndex.value)] || [];
      templateForm.dataset.columnHeaders = JSON.stringify(header);
      fillCsvColumnSelectors(header, suggestCsvColumns(header));
      const parsed = window.AgendaGamaFinancialCsv.parseRowsWithTemplate(templateSampleRows, csvTemplateConfig(templateForm));
      document.getElementById("financial-csv-save-template").disabled = parsed.transactions.length === 0;
      csvFeedback(`${header.length} coluna(s) detectada(s) no cabeçalho da linha ${Number(templateForm.elements.headerRowIndex.value) + 1}. ${parsed.transactions.length} linha(s) reconhecidas${parsed.skipped.length ? `; ${parsed.skipped.length} ignorada(s)` : ""}.`, parsed.transactions.length ? "success" : "error");
    });
    templateForm.elements.amountMode.addEventListener("change", updateCsvAmountMode);
    templateForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!dashboardAuthorized) return;
      try {
        const config = csvTemplateConfig(templateForm);
        if (!config.columnHeaders.length) throw new Error("Envie o CSV de exemplo para definir as colunas do modelo.");
        await window.AgendaGamaFinancialService.saveFinancialCsvTemplate({ id: editingCsvTemplate?.id || null, bankName: templateForm.elements.bankName.value, templateName: templateForm.elements.templateName.value, config }, session);
        const feedback = document.getElementById("financial-statement-feedback");
        feedback.textContent = "Modelo salvo. Você poderá reutilizá-lo nos próximos extratos."; feedback.className = "financial-dashboard-feedback is-success";
        editingCsvTemplate = null; templateForm.hidden = true; await loadFinancialBankAssets();
      } catch (error) { csvFeedback(error.message || "Não foi possível salvar o modelo.", "error"); }
    });
    document.getElementById("financial-statement-preview-button").addEventListener("click", previewStatement);
    statementForm.elements.statementFile.addEventListener("change", () => { statementPreview = null; document.getElementById("financial-statement-confirm").disabled = true; document.getElementById("financial-statement-preview").hidden = true; });
    statementForm.elements.templateId.addEventListener("change", () => { statementPreview = null; document.getElementById("financial-statement-confirm").disabled = true; document.getElementById("financial-statement-preview").hidden = true; });
    ["coverageStart", "coverageEnd"].forEach((name) => statementForm.elements[name].addEventListener("change", () => { statementPreview = null; document.getElementById("financial-statement-confirm").disabled = true; document.getElementById("financial-statement-preview").hidden = true; }));
    statementForm.addEventListener("submit", saveStatementImport);
    document.querySelector('[data-financial-view="statements"]').addEventListener("click", loadFinancialBankAssets);
    document.querySelectorAll("[data-method]").forEach((button) => button.addEventListener("click", () => issue(button.dataset.method)));
    document.getElementById("financial-form").addEventListener("submit", async (event) => {
      event.preventDefault(); if (!staff) return;
      const feedback = document.getElementById("financial-batch-feedback");
      try {
        const input = Object.fromEntries(new FormData(event.currentTarget)); input.studentIds = Array.from(selectedStudentIds);
        const result = await window.AgendaGamaFinancialService.generateTuitionPeriod(input, session);
        charges = await window.AgendaGamaFinancialService.listCharges(session);
        document.getElementById("financial-year").value = String(input.academicYear);
        document.getElementById("financial-search").value = "";
        document.getElementById("financial-status").value = "";
        document.getElementById("financial-type").value = "";
        render();
        feedback.className = "financial-wide financial-batch-success";
        feedback.textContent = `${result.inserted} mensalidade(s) criada(s). ${result.existing} já existia(m) e não foi(ram) duplicada(s).`;
      } catch (error) {
        feedback.className = "financial-wide financial-batch-error"; feedback.textContent = error.message;
      }
    });
    document.getElementById("financial-custom-form").addEventListener("submit", async (event) => {
      event.preventDefault(); if (!staff) return;
      const feedback = document.getElementById("financial-custom-feedback");
      try {
        const input = Object.fromEntries(new FormData(event.currentTarget)); input.studentIds = Array.from(selectedStudentIds);
        const result = await window.AgendaGamaFinancialService.createCharge(input, session);
        charges = await window.AgendaGamaFinancialService.listCharges(session);
        document.getElementById("financial-year").value = String(input.academicYear);
        document.getElementById("financial-search").value = input.description;
        document.getElementById("financial-status").value = "draft";
        document.getElementById("financial-type").value = "other";
        render();
        feedback.className = "financial-wide financial-batch-success";
        feedback.textContent = `${result.inserted} cobrança(s) de ${input.description} criada(s) como rascunho. ${result.existing} já existia(m) e não foi(ram) duplicada(s).`;
      } catch (error) {
        feedback.className = "financial-wide financial-batch-error"; feedback.textContent = error.message;
      }
    });
    document.getElementById("agreement-form").addEventListener("submit", async (event) => {
      event.preventDefault(); if (!staff || !selectedDelinquent) return;
      const feedback = document.getElementById("agreement-feedback");
      try { const input = Object.fromEntries(new FormData(event.currentTarget)); input.chargeIds = selectedDelinquent.charge_ids; await window.AgendaGamaFinancialService.createAgreement(input, session); [delinquency, agreements] = await Promise.all([window.AgendaGamaFinancialService.listDelinquency(session), window.AgendaGamaFinancialService.listAgreements(session)]); renderControls(); feedback.textContent = "Acordo criado com sucesso."; feedback.className = "financial-wide financial-batch-success"; setTimeout(() => { document.getElementById("agreement-modal").hidden = true; switchView("agreements"); }, 500); } catch (error) { feedback.textContent = error.message; feedback.className = "financial-wide financial-batch-error"; }
    });
  }
  window.AgendaGamaFinancial = { mount };
})();
