(function () {
  const environment = String(window.AgendaGamaConfig?.financialEnvironment || "mock").toLowerCase();

  function isStaff(session) {
    return ["administrador", "funcionarios"].includes(session?.role);
  }

  async function requireClient() {
    if (!window.AgendaGamaSupabase || !await window.AgendaGamaSupabase.isConfigured()) {
      throw new Error("O Financeiro não está conectado ao Supabase. Nenhum dado de exemplo será exibido.");
    }
    const client = await window.AgendaGamaSupabase.getClient();
    if (!client) throw new Error("Não foi possível acessar os dados financeiros reais.");
    return client;
  }

  async function listCharges() {
    const client = await requireClient();
    const { data, error } = await client.from("financial_charge_overview").select("*").order("due_date", { ascending: false });
    if (error) throw new Error(error.message || "Não foi possível carregar as cobranças reais.");
    return data || [];
  }

  async function listFinancialStudents(session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode consultar o diretório de cobrança.");
    const client = await requireClient();
    const { data, error } = await client.from("financial_account_directory").select("*").eq("active", true).order("student_name");
    if (error) throw new Error(error.message || "Não foi possível carregar os alunos reais.");
    return data || [];
  }

  async function listDelinquency(session) {
    if (!isStaff(session)) return [];
    const client = await requireClient();
    const { data, error } = await client.from("financial_delinquency_overview").select("*").order("max_days_overdue", { ascending: false });
    if (error) throw new Error(error.message || "Não foi possível carregar a inadimplência.");
    return data || [];
  }

  async function listAgreements(session) {
    if (!isStaff(session)) return [];
    const client = await requireClient();
    const { data, error } = await client.from("financial_agreement_overview").select("*").order("accepted_at", { ascending: false });
    if (error) throw new Error(error.message || "Não foi possível carregar os acordos.");
    return data || [];
  }

  async function canAccessFinancialDashboard(session) {
    if (!isStaff(session)) return false;
    const client = await requireClient();
    const { data, error } = await client.rpc("can_access_financial_dashboard");
    if (error) throw new Error(error.message || "Não foi possível verificar a permissão do painel financeiro.");
    return data === true;
  }

  async function getFinancialDashboard(startDate, endDate, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis financeiro, administrativo e direção.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(endDate)) || startDate > endDate) {
      throw new Error("Selecione um período válido para o painel.");
    }
    const client = await requireClient();
    const { data, error } = await client.rpc("get_financial_dashboard", {
      target_start_date: startDate,
      target_end_date: endDate
    });
    if (error) throw new Error(error.message || "Não foi possível carregar o painel financeiro real.");
    return data || { incomeCents: 0, expenseCents: 0, incomeCount: 0, expenseCount: 0, monthly: [], expenseCategories: [], transactions: [] };
  }

  async function createFinancialExpense(input, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis financeiro, administrativo e direção.");
    const amountCents = Math.round(Number(input.amount) * 100);
    const allowedCategories = new Set(["personnel", "utilities", "supplies", "meals", "maintenance", "transport", "software", "taxes", "other"]);
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Informe um valor de saída válido.");
    if (!allowedCategories.has(input.category) && !(await listFinancialCategories(session)).some((item) => item.direction === "expense" && item.category_key === input.category)) throw new Error("Selecione uma categoria válida.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.occurredOn || ""))) throw new Error("Informe a data da saída.");
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_expense", {
      target_description: String(input.description || "").trim(),
      target_category: input.category,
      target_amount_cents: amountCents,
      target_occurred_on: input.occurredOn,
      target_vendor: String(input.vendor || "").trim() || null,
      target_notes: String(input.notes || "").trim() || null
    });
    if (error) throw new Error(error.message || "Não foi possível registrar a saída.");
    return data;
  }

  async function voidFinancialExpense(expenseId, reason, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis financeiro, administrativo e direção.");
    if (String(reason || "").trim().length < 5) throw new Error("Informe o motivo do estorno com pelo menos 5 caracteres.");
    const client = await requireClient();
    const { data, error } = await client.rpc("void_financial_expense", {
      target_expense_id: expenseId,
      target_reason: String(reason).trim()
    });
    if (error) throw new Error(error.message || "Não foi possível estornar a saída.");
    return data;
  }

  async function listFinancialPayables(session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.from("financial_payables").select("*").order("due_date", { ascending: true }).limit(1000);
    if (error) throw new Error(error.message || "Não foi possível carregar as contas a pagar.");
    return data || [];
  }

  async function listFinancialCategories(session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.from("financial_custom_categories").select("category_key,label,direction").order("direction").order("label");
    if (error) throw new Error(error.message || "Não foi possível carregar as categorias financeiras.");
    return data || [];
  }

  async function createFinancialCategory(name, direction, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const cleanName = String(name || "").trim();
    if (cleanName.length < 2 || cleanName.length > 60) throw new Error("A categoria precisa ter de 2 a 60 caracteres.");
    if (!["income", "expense"].includes(direction)) throw new Error("Selecione se a categoria será para entrada ou saída.");
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_custom_category", { target_name: cleanName, target_direction: direction });
    if (error) throw new Error(error.message || "Não foi possível criar a categoria.");
    return data;
  }

  async function deleteFinancialCategory(categoryKey, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.rpc("delete_financial_custom_category", { target_category: categoryKey });
    if (error) throw new Error(error.message || "Não foi possível excluir a categoria.");
    return data;
  }

  async function createFinancialPayable(input, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const amountCents = Math.round(Number(input.amount) * 100);
    const recurring = input.recurring === true || input.recurring === "on";
    const allowedCategories = new Set(["personnel", "utilities", "supplies", "meals", "maintenance", "transport", "software", "taxes", "other"]);
    if (!allowedCategories.has(input.category) && !(await listFinancialCategories(session)).some((item) => item.direction === "expense" && item.category_key === input.category)) throw new Error("Selecione uma categoria válida.");
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Informe um valor válido para a conta.");
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(input.dueDate || ""))) throw new Error("Informe o vencimento da conta.");
    if (recurring && (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(input.recurrenceUntil || "")) || input.recurrenceUntil < input.dueDate)) throw new Error("Para conta recorrente, informe uma data final posterior ao primeiro vencimento.");
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_payable", {
      target_description: String(input.description || "").trim(),
      target_category: input.category,
      target_amount_cents: amountCents,
      target_due_date: input.dueDate,
      target_payment_method: input.paymentMethod || null,
      target_vendor: String(input.vendor || "").trim() || null,
      target_notes: String(input.notes || "").trim() || null,
      target_recurring: recurring,
      target_recurrence_frequency: recurring ? input.frequency : null,
      target_recurrence_until: recurring ? input.recurrenceUntil : null
    });
    if (error) throw new Error(error.message || "Não foi possível cadastrar a conta.");
    return data || [];
  }

  async function deleteFinancialPayable(payableId, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.rpc("cancel_financial_payable", { target_payable_id: payableId });
    if (error) throw new Error(error.message || "Não foi possível excluir esta conta.");
    return data;
  }

  async function updateRecurringPayableAmount(payableId, amount, scope, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Informe um valor válido para a conta.");
    if (!['single', 'future_open'].includes(scope)) throw new Error("Selecione quais contas recorrentes devem ser atualizadas.");
    const client = await requireClient();
    const { data, error } = await client.rpc("update_recurring_payable_amount", {
      target_payable_id: payableId,
      target_amount_cents: amountCents,
      target_scope: scope
    });
    if (error) throw new Error(error.message || "Não foi possível atualizar o valor da conta.");
    return Number(data || 0);
  }

  async function listFinancialPayroll(session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito à folha de pagamento.");
    const client = await requireClient();
    const { data, error } = await client.from("financial_payroll_entries").select("*").order("reference_month", { ascending: false }).order("employee_name").limit(1000);
    if (error) throw new Error(error.message || "Não foi possível carregar a folha de pagamento.");
    return data || [];
  }

  async function createFinancialPayrollEntry(input, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito à folha de pagamento.");
    const referenceMonth = `${input.referenceMonth}-01`;
    const grossCents = Math.round(Number(input.grossAmount) * 100);
    const deductionsCents = Math.round(Number(input.deductions || 0) * 100);
    if (!/^\d{4}-\d{2}-01$/.test(referenceMonth) || !/^\d{4}-\d{2}-\d{2}$/.test(String(input.dueDate || ""))) throw new Error("Informe competência e vencimento válidos.");
    if (!Number.isInteger(grossCents) || grossCents <= 0 || !Number.isInteger(deductionsCents) || deductionsCents < 0 || deductionsCents >= grossCents) throw new Error("Confira salário bruto e descontos; o valor líquido precisa ser positivo.");
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_payroll_entry", {
      target_employee_name: String(input.employeeName || "").trim(),
      target_reference_month: referenceMonth,
      target_due_date: input.dueDate,
      target_gross_amount_cents: grossCents,
      target_deductions_cents: deductionsCents,
      target_notes: String(input.notes || "").trim() || null
    });
    if (error) throw new Error(error.message || "Não foi possível registrar a folha.");
    return data;
  }

  async function setFinancialPaymentStatus(kind, id, status, paymentMethod, approvalDecision, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.rpc("set_financial_payment_status", {
      target_kind: kind,
      target_id: id,
      target_status: status,
      target_payment_method: paymentMethod || null,
      target_approval_decision: approvalDecision || null
    });
    if (error) throw new Error(error.message || "Não foi possível atualizar o status do pagamento.");
    return data === true;
  }

  async function listFinancialCsvTemplates(session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const { data, error } = await client.from("financial_csv_templates").select("id,bank_name,template_name,config,updated_at").order("bank_name").order("template_name");
    if (error) throw new Error(error.message || "Não foi possível carregar os modelos CSV.");
    return data || [];
  }

  async function saveFinancialCsvTemplate(input, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const config = input.config || {};
    if (!String(input.bankName || "").trim() || !String(input.templateName || "").trim()) throw new Error("Informe o banco e o nome do modelo.");
    if (!Number.isInteger(Number(config.dateColumn)) || !Number.isInteger(Number(config.descriptionColumn))) throw new Error("Selecione as colunas de data e descrição.");
    if (!["signed", "direction", "split"].includes(config.amountMode)) throw new Error("Selecione como o CSV identifica débito e crédito.");
    if (config.amountMode === "signed" && !Number.isInteger(Number(config.amountColumn))) throw new Error("Selecione a coluna do valor.");
    if (config.amountMode === "direction" && (!Number.isInteger(Number(config.amountColumn)) || !Number.isInteger(Number(config.directionColumn)))) throw new Error("Selecione as colunas de valor e débito/crédito.");
    if (config.amountMode === "split" && (!Number.isInteger(Number(config.debitColumn)) || !Number.isInteger(Number(config.creditColumn)))) throw new Error("Selecione as colunas de débito e crédito.");
    const client = await requireClient();
    const { data, error } = await client.rpc("save_financial_csv_template", {
      target_template_id: input.id || null,
      target_bank_name: String(input.bankName).trim(),
      target_template_name: String(input.templateName).trim(),
      target_config: config
    });
    if (error) throw new Error(error.message || "Não foi possível salvar o modelo CSV.");
    return data;
  }

  async function listFinancialBankImports(session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    const client = await requireClient();
    const [importsResult, voidsResult] = await Promise.all([
      client.from("financial_bank_imports").select("id,template_id,file_name,coverage_start,coverage_end,row_count,inserted_count,duplicate_count,created_at").order("created_at", { ascending: false }).limit(100),
      client.from("financial_bank_import_voids").select("import_id,reason,voided_at").order("voided_at", { ascending: false })
    ]);
    if (importsResult.error) throw new Error(importsResult.error.message || "Não foi possível carregar as importações.");
    if (voidsResult.error) throw new Error(voidsResult.error.message || "Não foi possível carregar os estornos de importação.");
    return { imports: importsResult.data || [], voids: voidsResult.data || [] };
  }

  async function importFinancialBankStatement(input, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    if (!input.templateId || !/^[a-f0-9]{64}$/.test(String(input.fileSha256 || ""))) throw new Error("Selecione um modelo e um arquivo CSV válido.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.coverageStart || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(input.coverageEnd || "")) || input.coverageStart > input.coverageEnd) throw new Error("Informe um período válido para o extrato.");
    if (!Array.isArray(input.transactions) || !input.transactions.length || input.transactions.length > 5000) throw new Error("O extrato precisa conter de 1 a 5.000 movimentações válidas.");
    const client = await requireClient();
    const { data, error } = await client.rpc("import_financial_bank_statement", {
      target_template_id: input.templateId,
      target_file_name: String(input.fileName || "extrato.csv").slice(0, 255),
      target_file_sha256: input.fileSha256,
      target_coverage_start: input.coverageStart,
      target_coverage_end: input.coverageEnd,
      target_rows: input.transactions.map((row) => ({
        date: row.date,
        direction: row.direction,
        category: row.category || (row.direction === "income" ? "bank_income" : "other"),
        description: String(row.description || "").slice(0, 300),
        reference: String(row.reference || "").slice(0, 120),
        amountCents: Number(row.amountCents),
        duplicateIndex: Number(row.duplicateIndex)
      }))
    });
    if (error) throw new Error(error.message || "Não foi possível importar o extrato.");
    return data;
  }

  async function voidFinancialBankImport(importId, reason, session) {
    if (!await canAccessFinancialDashboard(session)) throw new Error("Acesso restrito aos perfis autorizados do financeiro.");
    if (String(reason || "").trim().length < 5) throw new Error("Informe o motivo do estorno com pelo menos 5 caracteres.");
    const client = await requireClient();
    const { data, error } = await client.rpc("void_financial_bank_import", { target_import_id: importId, target_reason: String(reason).trim() });
    if (error) throw new Error(error.message || "Não foi possível estornar a importação.");
    return data;
  }

  async function createAgreement(input, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode criar acordos.");
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_agreement", {
      target_account_id: input.accountId,
      target_charge_ids: input.chargeIds,
      target_discount_cents: Math.round(Number(input.discount || 0) * 100),
      target_fee_cents: Math.round(Number(input.fee || 0) * 100),
      target_installments: Number(input.installments),
      first_due_date: input.firstDueDate,
      target_notes: input.notes || null
    });
    if (error) throw new Error(error.message || "Não foi possível criar o acordo.");
    return data;
  }

  async function generateTuitionPeriod(input, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode gerar mensalidades.");
    const studentIds = Array.from(new Set(input.studentIds || []));
    const year = Number(input.academicYear); const start = Number(input.startMonth); const end = Number(input.endMonth);
    const amountCents = Math.round(Number(input.monthlyAmount) * 100); const dueDay = Number(input.dueDay);
    const monthlyDiscountValue = Number(input.monthlyDiscount || 0);
    const monthlyDiscountMode = input.monthlyDiscountMode === "percent" ? "percent" : "amount";
    const monthlyDiscountPercent = monthlyDiscountMode === "percent" ? monthlyDiscountValue : 0;
    const monthlyDiscountCents = monthlyDiscountMode === "amount" ? Math.round(monthlyDiscountValue * 100) : Math.round(amountCents * monthlyDiscountPercent / 100);
    const discountDaysBeforeDue = Number(input.discountDaysBeforeDue || 5);
    if (!studentIds.length) throw new Error("Selecione ao menos um aluno.");
    if (start < 1 || end > 12 || start > end) throw new Error("Período de competências inválido.");
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Ano letivo inválido.");
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Valor mensal inválido.");
    if (!Number.isFinite(monthlyDiscountValue) || monthlyDiscountValue < 0 || (monthlyDiscountMode === "percent" && (monthlyDiscountValue >= 100 || Math.abs(monthlyDiscountValue * 100 - Math.round(monthlyDiscountValue * 100)) > 1e-7))) throw new Error("Informe um desconto percentual entre 0 e 99,99%, com até duas casas decimais.");
    if (!Number.isInteger(monthlyDiscountCents) || monthlyDiscountCents < 0 || monthlyDiscountCents >= amountCents || (monthlyDiscountPercent > 0 && monthlyDiscountCents === 0)) throw new Error("O desconto precisa ser menor que o valor mensal e resultar em pelo menos R$ 0,01.");
    if (monthlyDiscountCents > 0 && (!Number.isInteger(discountDaysBeforeDue) || discountDaysBeforeDue < 1 || discountDaysBeforeDue > 90)) throw new Error("Informe de 1 a 90 dias de antecedência para o desconto.");
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw new Error("Dia de vencimento inválido.");
    if (!new Set(["pix", "boleto", "boleto_pix"]).has(input.paymentMethod)) throw new Error("Método de pagamento inválido.");

    const client = await requireClient();
    const description = String(input.description || "Mensalidade").trim();
    if (description.length < 2 || description.length > 70) throw new Error("Informe um nome entre 2 e 70 caracteres.");
    const { data, error } = await client.rpc("generate_financial_tuition_period_custom_for_students", {
      target_student_ids: studentIds,
      target_year: year,
      start_month: start,
      end_month: end,
      monthly_amount_cents: amountCents,
      due_day: dueDay,
      target_payment_method: input.paymentMethod,
      target_description: description,
      target_monthly_discount_cents: monthlyDiscountMode === "percent" ? 0 : monthlyDiscountCents,
      target_discount_days_before_due: discountDaysBeforeDue,
      target_monthly_discount_percent: monthlyDiscountPercent
    });
    if (error) throw new Error(error.message || "Não foi possível gerar as mensalidades.");
    return data;
  }

  async function createCharge(input, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode criar cobranças.");
    const studentIds = Array.from(new Set(input.studentIds || []));
    const description = String(input.description || "").trim();
    const amountCents = Math.round(Number(input.amount) * 100);
    const discountValue = Number(input.discount || 0);
    const discountMode = input.discountMode === "percent" ? "percent" : "amount";
    const discountPercent = discountMode === "percent" ? discountValue : 0;
    const discountCents = discountMode === "percent" ? Math.round(amountCents * discountPercent / 100) : Math.round(discountValue * 100);
    const dueDate = String(input.dueDate || "");
    const discountDeadline = String(input.discountDeadline || "") || null;
    const year = Number(input.academicYear);
    if (!studentIds.length) throw new Error("Selecione ao menos um aluno.");
    if (description.length < 2 || description.length > 100) throw new Error("Informe uma descrição entre 2 e 100 caracteres.");
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Informe um valor válido para a cobrança.");
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Informe um ano de referência válido.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("Informe a data de vencimento.");
    if (!Number.isFinite(discountValue) || discountValue < 0 || (discountMode === "percent" && (discountValue >= 100 || Math.abs(discountValue * 100 - Math.round(discountValue * 100)) > 1e-7))) throw new Error("Informe um desconto percentual entre 0 e 99,99%, com até duas casas decimais.");
    if (!Number.isInteger(discountCents) || discountCents < 0 || discountCents >= amountCents || (discountPercent > 0 && discountCents === 0)) throw new Error("O desconto precisa ser menor que o valor da cobrança e resultar em pelo menos R$ 0,01.");
    const today = new Date().toISOString().slice(0, 10);
    if ((discountCents > 0 && (!discountDeadline || discountDeadline < today || discountDeadline >= dueDate)) || (discountCents === 0 && discountDeadline)) {
      throw new Error("Para usar desconto, informe uma data de hoje até antes do vencimento. Sem desconto, deixe a data limite vazia.");
    }
    const client = await requireClient();
    const { data, error } = await client.rpc("create_financial_manual_charges_for_students", {
      target_student_ids: studentIds,
      target_year: year,
      target_description: description,
      target_amount_cents: amountCents,
      target_due_date: dueDate,
      target_discount_cents: discountMode === "percent" ? 0 : discountCents,
      target_discount_deadline: discountDeadline,
      target_creation_batch_id: crypto.randomUUID(),
      target_discount_percent: discountPercent
    });
    if (error) throw new Error(error.message || "Não foi possível criar a cobrança avulsa.");
    return data;
  }

  async function updateBillingAccount(accountId, input, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode atualizar dados de cobrança.");
    const documentNumber = String(input.billingDocument || "").replace(/\D/g, "");
    const postalCode = String(input.billingPostalCode || "").replace(/\D/g, "");
    if (![11, 14].includes(documentNumber.length)) throw new Error("Informe um CPF ou CNPJ válido para o responsável.");
    if (postalCode.length !== 8) throw new Error("Informe um CEP com 8 números.");
    if (!String(input.billingName || "").trim() || !String(input.billingAddress || "").trim() || !String(input.billingDistrict || "").trim() || !String(input.billingCity || "").trim() || !/^[A-Za-z]{2}$/.test(String(input.billingState || ""))) {
      throw new Error("Preencha nome, endereço, bairro, cidade e UF do responsável.");
    }
    const client = await requireClient();
    const values = {
      billing_name: String(input.billingName).trim(), billing_document: documentNumber,
      billing_email: String(input.billingEmail || "").trim(), billing_address: String(input.billingAddress).trim(),
      billing_district: String(input.billingDistrict).trim(), billing_city: String(input.billingCity).trim(),
      billing_state: String(input.billingState).trim().toUpperCase(), billing_postal_code: postalCode
    };
    const { data, error } = await client.from("financial_accounts").update(values).eq("id", accountId).select("*").single();
    if (error) throw new Error(error.message || "Não foi possível salvar os dados de cobrança.");
    return data;
  }

  async function issueCharge(chargeId, method, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode emitir cobranças.");
    if (!new Set(["pix", "boleto", "boleto_pix"]).has(method)) throw new Error("Forma de pagamento inválida.");
    await requireClient();
    try {
      const response = await window.AgendaGamaSupabase.invokeFunction("financial-api", { action: "issue_charge", chargeId, method });
      if (!response?.data) throw new Error("A emissão não retornou uma cobrança válida.");
      return response.data;
    } catch (error) {
      const detail = String(error?.message || "");
      if (/failed to send|fetch failed|network|edge function/i.test(detail)) {
        throw new Error("Não foi possível conectar ao serviço de emissão. Verifique sua conexão e tente novamente.");
      }
      throw new Error(detail || "Não foi possível emitir a cobrança agora.");
    }
  }

  async function getStudentDocuments(chargeId, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe pode consultar documentos do aluno.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("financial-student-documents", { chargeId });
    if (!response?.data) throw new Error("A consulta não retornou a ficha do aluno.");
    return response.data;
  }

  async function getBoletoPdf(chargeId, session) {
    if (!isStaff(session) && session?.role !== "responsaveis") throw new Error("Apenas a equipe financeira ou o responsável vinculado pode abrir o PDF do boleto.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("financial-api", { action: "boleto_pdf", chargeId });
    if (!response?.data?.contentBase64) throw new Error("O PDF do boleto não foi gerado.");
    return response.data;
  }

  async function cancelCharge(chargeId, reason, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode cancelar cobranças.");
    if (String(reason || "").trim().length < 5) throw new Error("Informe o motivo do cancelamento.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("financial-api", { action: "cancel_charge", chargeId, reason: String(reason).trim() });
    if (!response?.data) throw new Error("O cancelamento não retornou uma cobrança válida.");
    return response.data;
  }

  async function listCnabBatches(session) {
    if (!isStaff(session)) return [];
    const client = await requireClient();
    const { data, error } = await client.from("financial_cnab_batches").select("*").order("created_at", { ascending: false });
    if (error) throw new Error(error.message || "Não foi possível carregar as remessas.");
    return data || [];
  }

  async function createCnabBatch(input, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode preparar remessas.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("santander-cnab", { action: "create_batch", ...input });
    if (!response?.data) throw new Error("A criação da remessa não retornou um lote válido.");
    return response.data;
  }

  async function decideCnabBatch(batchId, approved, reason, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode aprovar remessas.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("santander-cnab", { action: "approve_batch", batchId, approved, reason });
    if (!response?.data) throw new Error("A decisão da remessa não foi registrada.");
    return response.data;
  }

  async function generateCnabFile(batchId, fileSequence, session) {
    if (!isStaff(session)) throw new Error("Apenas a equipe financeira pode gerar o arquivo.");
    await requireClient();
    const response = await window.AgendaGamaSupabase.invokeFunction("santander-cnab", { action: "generate_file", batchId, fileSequence });
    if (!response?.data?.content) throw new Error("O arquivo ainda não pode ser gerado. Confira aprovação e dados de homologação.");
    return response.data;
  }

  window.AgendaGamaFinancialService = { environment, listCharges, listFinancialStudents, listDelinquency, listAgreements, listCnabBatches, canAccessFinancialDashboard, getFinancialDashboard, createFinancialExpense, voidFinancialExpense, listFinancialPayables, listFinancialCategories, createFinancialCategory, deleteFinancialCategory, createFinancialPayable, deleteFinancialPayable, updateRecurringPayableAmount, listFinancialPayroll, createFinancialPayrollEntry, setFinancialPaymentStatus, listFinancialCsvTemplates, saveFinancialCsvTemplate, listFinancialBankImports, importFinancialBankStatement, voidFinancialBankImport, createAgreement, generateTuitionPeriod, createCharge, updateBillingAccount, issueCharge, getBoletoPdf, getStudentDocuments, cancelCharge, createCnabBatch, decideCnabBatch, generateCnabFile };
})();
