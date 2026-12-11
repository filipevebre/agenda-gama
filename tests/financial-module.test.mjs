import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const migration = await read("supabase/migrations/20261002180000_financial_module.sql");
const customChargeMigration = await read("supabase/migrations/20261110140500_add_custom_financial_charges_and_discounts.sql");
const percentageDiscountMigration = await read("supabase/migrations/20261110184707_financial_percentage_discounts.sql");
const dashboardMigration = await read("supabase/migrations/20261110194716_financial_dashboard_and_expenses.sql");
const statementImportMigration = await read("supabase/migrations/20261110204500_financial_csv_statement_imports.sql");
const otherChargeTypeMigration = await read("supabase/migrations/20261110140204_add_financial_other_charge_type.sql");
const cancelledReplacementMigration = await read("supabase/migrations/20261021135339_allow_recreate_cancelled_financial_charge.sql");
const serviceWorker = await read("sw.js");

for (const table of ["financial_accounts", "financial_charges", "financial_payments", "financial_webhook_events", "financial_audit_logs"]) {
  assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
}
assert.match(migration, /security_invoker\s*=\s*true/i);
assert.match(migration, /guardian_user_id = \(select auth\.uid\(\)\)/i);
assert.doesNotMatch(migration, /card|credit_card|getnet/i);
assert.match(cancelledReplacementMigration, /where status <> 'cancelled'/i);
assert.match(cancelledReplacementMigration, /financial_charges_active_competence_uidx/i);
assert.match(cancelledReplacementMigration, /on conflict[\s\S]*where status <> 'cancelled'[\s\S]*do nothing/i);
assert.match(otherChargeTypeMigration, /add value if not exists 'other'/i);
assert.match(customChargeMigration, /discount_cents integer not null default 0/i);
assert.match(customChargeMigration, /discount_deadline date/i);
assert.match(customChargeMigration, /discount_deadline < due_date/i);
assert.match(customChargeMigration, /create_financial_manual_charges_for_students/i);
assert.match(customChargeMigration, /financial_charges_creation_batch_account_uidx/i);
assert.match(customChargeMigration, /security invoker/i);
assert.match(percentageDiscountMigration, /add column if not exists discount_percent numeric\(5,2\)/i);
assert.match(percentageDiscountMigration, /round\(monthly_amount_cents \* safe_discount_percent \/ 100\)/i);
assert.match(percentageDiscountMigration, /round\(target_amount_cents \* safe_discount_percent \/ 100\)/i);
assert.match(percentageDiscountMigration, /c\.discount_percent/i);
assert.match(percentageDiscountMigration, /revoke all on function public\.create_financial_manual_charges_for_students\([^;]*numeric\)/i);
assert.match(dashboardMigration, /create table if not exists public\.financial_expenses/i);
assert.match(dashboardMigration, /create or replace function public\.can_access_financial_dashboard/i);
assert.match(dashboardMigration, /e\.setor ilike '%financeir%'/i);
assert.match(dashboardMigration, /e\.cargo ilike '%diretor%'/i);
assert.match(dashboardMigration, /create or replace function public\.get_financial_dashboard/i);
assert.match(dashboardMigration, /financial_payments p[\s\S]*p\.status = 'paid'/i);
assert.match(dashboardMigration, /financial_expense_voids/i);
assert.match(dashboardMigration, /security definer[\s\S]*void_financial_expense/i);
assert.match(statementImportMigration, /create table if not exists public\.financial_csv_templates/i);
assert.match(statementImportMigration, /create table if not exists public\.financial_bank_imports/i);
assert.match(statementImportMigration, /row_fingerprint text not null/i);
assert.match(statementImportMigration, /file_sha256 text not null unique/i);
assert.match(statementImportMigration, /can_access_financial_dashboard\(\)/i);
assert.match(statementImportMigration, /financial_bank_transactions/i);
assert.match(statementImportMigration, /occurred_on between i\.coverage_start and i\.coverage_end/i);
assert.match(statementImportMigration, /create or replace function public\.void_financial_bank_import/i);
assert.doesNotMatch(statementImportMigration, /banking api|open banking/i);

const students = [
  { account_id: null, student_id: "student-1", student_name: "Aluno 1", student_registration: "R001", student_class: "Turma A", active: true },
  { account_id: "account-2", student_id: "student-2", student_name: "Aluno 2", student_registration: "R002", student_class: "Turma B", active: true }
];
const generated = new Set();
const client = {
  from(table) {
    const query = {
      select() { return query; },
      eq() { return query; },
      order() { return query; },
      limit() { return query; },
      then(resolve, reject) { return Promise.resolve({ data: table === "financial_account_directory" ? students : [], error: null }).then(resolve, reject); }
    };
    return query;
  },
  async rpc(name, args) {
    if (name === "can_access_financial_dashboard") return { data: true, error: null };
    if (name === "get_financial_dashboard") return { data: { incomeCents: 25000, expenseCents: 5000, incomeCount: 1, expenseCount: 1, monthly: [], expenseCategories: [], transactions: [] }, error: null };
    if (name === "create_financial_expense") {
      assert.equal(args.target_amount_cents, 1250);
      assert.equal(args.target_category, "supplies");
      assert.equal(args.target_description, "Material escolar");
      return { data: { id: "expense-1", ...args }, error: null };
    }
    if (name === "void_financial_expense") return { data: { expense_id: args.target_expense_id }, error: null };
    if (name === "save_financial_csv_template") {
      assert.equal(args.target_bank_name, "Banco Teste");
      assert.equal(args.target_config.amountMode, "signed");
      return { data: { id: "template-1", bank_name: args.target_bank_name, template_name: args.target_template_name, config: args.target_config }, error: null };
    }
    if (name === "import_financial_bank_statement") {
      assert.equal(args.target_rows[0].category, "supplies");
      assert.equal(args.target_rows[1].category, "other");
      assert.equal(args.target_rows[0].amountCents, 1200);
      return { data: { importId: "import-1", inserted: 2, duplicates: 0, duplicateFile: false }, error: null };
    }
    if (name === "void_financial_bank_import") return { data: { import_id: args.target_import_id }, error: null };
    if (name === "create_financial_manual_charges_for_students") {
      assert.equal(args.target_description, "Material didático");
      assert.equal(args.target_discount_cents, args.target_discount_percent > 0 ? 0 : 5000);
      assert.equal(args.target_discount_deadline, args.target_discount_percent > 0 ? "2035-06-05" : "2030-06-05");
      assert.equal(args.target_discount_percent, args.target_discount_percent > 0 ? 3 : 0);
      return { data: { requested: args.target_student_ids.length, inserted: args.target_student_ids.length, existing: 0 }, error: null };
    }
    assert.equal(name, "generate_financial_tuition_period_custom_for_students");
    assert.equal(args.target_description, "Mensalidade");
    assert.equal(args.target_monthly_discount_cents, args.target_year === 2032 ? 2500 : 0);
    assert.equal(args.target_monthly_discount_percent, args.target_year === 2033 ? 3 : 0);
    assert.equal(args.target_discount_days_before_due, 5);
    let inserted = 0; let existing = 0;
    for (const studentId of new Set(args.target_student_ids)) {
      for (let month = args.start_month; month <= args.end_month; month += 1) {
        const key = `${studentId}:${args.target_year}:${month}:tuition`;
        if (generated.has(key)) existing += 1;
        else { generated.add(key); inserted += 1; }
      }
    }
    return { data: { requested: inserted + existing, inserted, existing }, error: null };
  }
};
const sandbox = {
  window: { AgendaGamaConfig: { financialEnvironment: "mock" }, AgendaGamaSupabase: { isConfigured: async () => true, getClient: async () => client, invokeFunction: async () => ({ data: {} }) } },
  Date,
  crypto: { randomUUID: () => "batch-test-id" }
};
vm.runInNewContext(await read("assets/js/financial-service.js"), sandbox);
const service = sandbox.window.AgendaGamaFinancialService;
const adminSession = { role: "administrador", userId: "admin" };
const guardianSession = { role: "responsaveis", userId: "guardian" };
const teacherSession = { role: "professor", userId: "teacher" };
const financeSession = { role: "funcionarios", userId: "finance-user" };

assert.deepEqual(Array.from(await service.listCharges(adminSession)), []);
assert.equal((await service.listFinancialStudents(adminSession)).length, 2);
assert.ok((await service.listFinancialStudents(adminSession)).some((student) => student.account_id === null));
await assert.rejects(() => service.listFinancialStudents(guardianSession), /Apenas a equipe financeira/);
assert.equal(await service.canAccessFinancialDashboard(adminSession), true);
assert.equal(await service.canAccessFinancialDashboard(financeSession), true);
assert.equal(await service.canAccessFinancialDashboard(guardianSession), false);
const dashboard = await service.getFinancialDashboard("2030-01-01", "2030-12-31", financeSession);
assert.equal(dashboard.incomeCents, 25000);
const template = await service.saveFinancialCsvTemplate({ bankName: "Banco Teste", templateName: "Extrato CSV", config: { dateColumn: 0, descriptionColumn: 1, amountMode: "signed", amountColumn: 2, defaultExpenseCategory: "supplies" } }, financeSession);
assert.equal(template.id, "template-1");
const imported = await service.importFinancialBankStatement({ templateId: "template-1", fileName: "extrato.csv", fileSha256: "a".repeat(64), coverageStart: "2030-01-01", coverageEnd: "2030-01-31", transactions: [{ date: "2030-01-02", direction: "expense", category: "supplies", description: "Papelaria", amountCents: 1200, duplicateIndex: 1 }, { date: "2030-01-03", direction: "income", category: "other", description: "Recebimento", amountCents: 3000, duplicateIndex: 1 }] }, financeSession);
assert.equal(imported.inserted, 2);
await assert.rejects(() => service.importFinancialBankStatement({ templateId: "template-1", fileSha256: "invalid", coverageStart: "2030-01-01", coverageEnd: "2030-01-31", transactions: [{ amountCents: 100 }] }, guardianSession), /Acesso restrito/);
await assert.rejects(() => service.voidFinancialBankImport("import-1", "x", financeSession), /pelo menos 5 caracteres/);
const expense = await service.createFinancialExpense({ description: "Material escolar", category: "supplies", amount: "12.50", occurredOn: "2030-03-01" }, financeSession);
assert.equal(expense.id, "expense-1");
await assert.rejects(() => service.getFinancialDashboard("2030-12-31", "2030-01-01", financeSession), /período válido/);
await assert.rejects(() => service.createFinancialExpense({ description: "No", category: "invalid", amount: "12", occurredOn: "2030-03-01" }, financeSession), /categoria válida/);
await assert.rejects(() => service.voidFinancialExpense("expense-1", "não", financeSession), /5 caracteres/);
await assert.rejects(() => service.getFinancialDashboard("2030-01-01", "2030-12-31", guardianSession), /restrito/);

const fullYear = await service.generateTuitionPeriod({ studentIds: ["student-1"], academicYear: 2030, startMonth: 1, endMonth: 12, monthlyAmount: "750.00", dueDay: 31, paymentMethod: "boleto_pix", description: "Mensalidade" }, adminSession);
assert.equal(fullYear.inserted, 12);
assert.equal(fullYear.existing, 0);
const duplicateRun = await service.generateTuitionPeriod({ studentIds: ["student-1"], academicYear: 2030, startMonth: 1, endMonth: 12, monthlyAmount: "750.00", dueDay: 31, paymentMethod: "boleto_pix", description: "Mensalidade" }, adminSession);
assert.equal(duplicateRun.inserted, 0);
assert.equal(duplicateRun.existing, 12);
const juneToDecember = await service.generateTuitionPeriod({ studentIds: ["student-2"], academicYear: 2031, startMonth: 6, endMonth: 12, monthlyAmount: "800.00", dueDay: 10, paymentMethod: "pix", description: "Mensalidade" }, adminSession);
assert.equal(juneToDecember.inserted, 7);
assert.equal(juneToDecember.requested, 7);
const monthlyDiscount = await service.generateTuitionPeriod({ studentIds: ["student-2"], academicYear: 2032, startMonth: 10, endMonth: 10, monthlyAmount: "800.00", monthlyDiscount: "25.00", discountDaysBeforeDue: "5", dueDay: 10, paymentMethod: "boleto", description: "Mensalidade" }, adminSession);
assert.equal(monthlyDiscount.inserted, 1);
const monthlyPercentDiscount = await service.generateTuitionPeriod({ studentIds: ["student-2"], academicYear: 2033, startMonth: 10, endMonth: 10, monthlyAmount: "800.00", monthlyDiscount: "3", monthlyDiscountMode: "percent", discountDaysBeforeDue: "5", dueDay: 10, paymentMethod: "boleto", description: "Mensalidade" }, adminSession);
assert.equal(monthlyPercentDiscount.inserted, 1);
await assert.rejects(() => service.generateTuitionPeriod({ studentIds: ["student-1"], academicYear: 2030, startMonth: 1, endMonth: 12, monthlyAmount: "750.00", monthlyDiscount: "100", monthlyDiscountMode: "percent", dueDay: 10, paymentMethod: "pix" }, adminSession), /99,99%/);
await assert.rejects(() => service.generateTuitionPeriod({ studentIds: ["student-1"], academicYear: 2030, startMonth: 1, endMonth: 12, monthlyAmount: "750.00", dueDay: 10, paymentMethod: "pix" }, guardianSession), /Apenas a equipe financeira/);
const manualCharge = await service.createCharge({ studentIds: ["student-1", "student-2"], academicYear: 2030, description: "Material didático", amount: "250.00", dueDate: "2030-06-20", discount: "50.00", discountDeadline: "2030-06-05" }, adminSession);
assert.equal(manualCharge.inserted, 2);
const percentageManualCharge = await service.createCharge({ studentIds: ["student-1"], academicYear: 2030, description: "Material didático", amount: "250.00", dueDate: "2035-06-20", discount: "3", discountMode: "percent", discountDeadline: "2035-06-05" }, adminSession);
assert.equal(percentageManualCharge.inserted, 1);
await assert.rejects(() => service.createCharge({ studentIds: ["student-1"], academicYear: 2030, description: "Material", amount: "20.00", dueDate: "2030-06-20", discount: "5.00", discountDeadline: "2030-06-20" }, adminSession), /antes do vencimento/);
await assert.rejects(() => service.createCharge({ studentIds: ["student-1"], academicYear: 2030, description: "Material", amount: "20.00", dueDate: "2030-06-20", discount: "0", discountDeadline: "2030-06-05" }, adminSession), /deixe a data limite vazia/);
await assert.rejects(() => service.createCharge({ studentIds: ["student-1"], academicYear: 2030, description: "Material", amount: "20.00", dueDate: "2030-06-20" }, guardianSession), /Apenas a equipe financeira/);
await assert.rejects(() => service.issueCharge("charge", "pix", guardianSession), /Apenas a equipe financeira/);
const boletoCalls = [];
sandbox.window.AgendaGamaSupabase.invokeFunction = async (...args) => { boletoCalls.push(args); return { data: { contentBase64: "JVBERi0=", fileName: "boleto.pdf", mimeType: "application/pdf" } }; };
assert.equal((await service.getBoletoPdf("charge-guardian", guardianSession)).fileName, "boleto.pdf");
assert.equal(boletoCalls[0][1].action, "boleto_pdf");
await assert.rejects(() => service.getBoletoPdf("charge", teacherSession), /responsável vinculado/);

const offlineSandbox = { window: { AgendaGamaConfig: { financialEnvironment: "mock" }, AgendaGamaSupabase: { isConfigured: async () => false } }, Date };
vm.runInNewContext(await read("assets/js/financial-service.js"), offlineSandbox);
await assert.rejects(() => offlineSandbox.window.AgendaGamaFinancialService.listCharges(), /Nenhum dado de exemplo será exibido/);

const serviceSource = await read("assets/js/financial-service.js");
const financialUiSource = await read("assets/js/financial.js");
assert.doesNotMatch(serviceSource, /Ana Clara|Miguel Santos|Helena Costa|example\.invalid|mock-tuition|localStorage|function seed/i);
assert.match(serviceSource, /isConfigured\(\)/);
assert.match(serviceSource, /generate_financial_tuition_period_custom_for_students/);
assert.match(serviceSource, /create_financial_manual_charges_for_students/);
assert.ok(financialUiSource.includes('document.getElementById("financial-year").value = String(input.academicYear);'));
assert.ok(financialUiSource.includes('document.getElementById("financial-status").value = "";'));
assert.ok(financialUiSource.includes('document.getElementById("financial-search").value = "";'));
assert.match(financialUiSource, /document\.body\.appendChild\(modal\)/);
assert.match(financialUiSource, /\["financial-modal", "agreement-modal"\]/);
assert.match(serviceSource, /Não foi possível conectar ao serviço de emissão/);
assert.match(financialUiSource, /viacep\.com\.br\/ws\/\$\{postalCode\}\/json/);
assert.match(financialUiSource, /billingCity\.value = address\.localidade/);
assert.match(financialUiSource, /await completeAddressFromPostalCode\(form\)/);
assert.match(financialUiSource, /const chargeId = selectedCharge\.id/);
assert.match(financialUiSource, /\.\.\.saved, id: chargeId, account_id: saved\.id/);
assert.match(financialUiSource, /Copiar linha digitável/);
assert.match(financialUiSource, /Abrir boleto em PDF/);
assert.match(financialUiSource, /Aguardando o Santander devolver a linha digitável do boleto/);
assert.match(financialUiSource, /navigator\.clipboard\.writeText/);
assert.match(financialUiSource, /data-boleto-pdf/);
assert.match(financialUiSource, /getBoletoPdf/);
assert.match(serviceWorker, /url\.pathname === "\/assets\/js\/financial\.js"[\s\S]*networkFirst\(request\)/);
assert.match(serviceWorker, /url\.pathname === "\/assets\/js\/financial-service\.js"/);
assert.match(financialUiSource, /financial-remittance"\)\.hidden = !staff/);

const provider = await read("supabase/functions/_shared/financial-provider.ts");
assert.match(provider, /FINANCIAL_ENVIRONMENT/);
assert.match(provider, /SANTANDER_CLIENT_ID/);
assert.match(provider, /SANTANDER_PRODUCTION_CLIENT_ID/);
assert.match(provider, /SANTANDER_PRODUCTION_WORKSPACE_ID/);
assert.match(provider, /consultProductionSantanderCharge/);
assert.match(provider, /isDefinitiveSantanderPayment\(status, detailReason\)/);
assert.match(provider, /status !== "BAIXADO"/);
assert.match(provider, /Deno\.createHttpClient/);
assert.match(provider, /auth\/oauth\/v2\/token/);
assert.match(provider, /collection_bill_management\/v2/);
assert.match(provider, /DUPLICATA_SERVICO/);
assert.match(provider, /finePercentage:\s*"2\.00"/);
assert.match(provider, /interestPercentage:\s*"1\.00"/);
assert.match(provider, /protestType:\s*"SEM_PROTESTO"/);
assert.match(provider, /async function numericNsu/);
assert.match(provider, /VALOR_DATA_FIXA/);
assert.match(provider, /discountOne: \{ value:/);
assert.match(provider, /10n \*\* 20n/);
assert.match(provider, /const nsuCode = await numericNsu\(idempotencyKey\)/);
assert.doesNotMatch(provider, /nsuCode:\s*idempotencyKey\.replace/);
assert.match(provider, /findField\(result, new Set\(\["qrcodepix"/);
assert.doesNotMatch(provider, /client_secret\s*[:=]\s*["'][^"']+["']/i);
assert.doesNotMatch(provider, /example\.invalid/i);

const financialApi = await read("supabase/functions/financial-api/index.ts");
const cnabFunction = await read("supabase/functions/santander-cnab/index.ts");
const financialDocuments = await read("supabase/functions/financial-student-documents/index.ts");
assert.match(financialApi, /idempotency_key/);
assert.match(financialApi, /financial_payments/);
assert.match(financialApi, /charge\.issue_failed/);
assert.match(financialApi, /Acesso financeiro administrativo nao autorizado/);
assert.match(financialApi, /req\.method === "OPTIONS"/);
assert.match(financialApi, /action === "cancel_charge"/);
assert.match(financialApi, /financial_charges"\)[\s\S]*\.select\("\*"\)/);
assert.match(financialApi, /financial_accounts"\)[\s\S]*billing_city/);
assert.doesNotMatch(financialApi, /financial_accounts!inner/);
assert.match(financialDocuments, /financial_charges"\)\.select\("account_id"\)/);
assert.match(financialDocuments, /financial_accounts"\)\.select\("student_id"\)/);
assert.doesNotMatch(financialDocuments, /financial_charges"\)\.select\("student_id"\)/);
assert.match(financialDocuments, /if \(!sourceStudent\)[\s\S]*ilike\("full_name", agendaStudent\.nome\)/);
assert.match(financialApi, /integration_status/);
assert.match(financialApi, /create_production_workspace/);
assert.match(financialApi, /profile\.role !== "administrador"/);
assert.match(financialApi, /bankNumber:\s*charge\.bank_our_number/);
assert.match(financialApi, /Uma cobranca paga nao pode ser cancelada/);
assert.match(financialApi, /charge\.cancelled/);
assert.doesNotMatch(financialApi, /SANTANDER_CLIENT_SECRET\s*=\s*["']/i);
assert.match(financialApi, /\^Santander rejeitou a operacao:/);
assert.match(financialApi, /body\.action === "boleto_pdf"/);
assert.match(financialApi, /guardian_user_id === user\.id/);
assert.match(financialApi, /\.eq\("auth_user_id", user\.id\)/);
assert.match(financialApi, /Esta cobranca nao pertence a um aluno vinculado a sua conta/);
assert.match(financialApi, /createBoletoPdf/);
assert.match(financialApi, /discountCents: charge\.discount_cents/);
assert.match(cnabFunction, /discount_cents/);
assert.match(cnabFunction, /nao transmite descontos/i);

const financialHtml = await read("app/financeiro.html");
assert.match(financialHtml, /data-method="boleto_pix">Emitir boleto com Pix</);
assert.match(financialHtml, /placeholder="Ex\.: Material didático"/);
assert.match(financialHtml, /name="discountDeadline"/);
assert.match(financialHtml, /name="monthlyDiscountMode"[\s\S]*Percentual \(%\)/);
assert.match(financialHtml, /name="discountMode"[\s\S]*Percentual \(%\)/);
assert.match(financialHtml, /id="financial-dashboard-panel"/);
assert.match(financialHtml, /id="financial-expense-form"/);
assert.match(financialHtml, /data-financial-view="dashboard"/);
assert.match(financialHtml, /id="financial-dashboard-category"/);
assert.match(financialUiSource, /financial-dashboard-summary/);
assert.match(financialUiSource, /financial-monthly-chart/);
assert.match(financialUiSource, /financial-expense-chart/);
assert.match(financialUiSource, /financial-dashboard-category/);
assert.match(financialUiSource, /data\.transactions \|\| \[\]/);
assert.match(financialUiSource, /% \(\$\{money\.format/);
assert.doesNotMatch(financialHtml, /Emitir boleto de teste/);
const sharedCss = await read("assets/css/styles.css");
assert.match(sharedCss, /privacy-policy-sidebar-link\s*\{[^}]*display:\s*flex/s);
assert.match(sharedCss, /privacy-policy-sidebar-link \.sidebar-link-icon\s*\{\s*flex:\s*0 0 21px/s);

const boletoPdf = await read("supabase/functions/_shared/boleto-pdf.ts");
assert.match(boletoPdf, /PDFDocument/);
assert.match(boletoPdf, /QRCode\.toDataURL/);
assert.match(boletoPdf, /Pague com Pix/);
assert.match(boletoPdf, /Pagamento por boleto bancario/);
assert.match(boletoPdf, /Confirme beneficiario, valor e vencimento/);

const financialCss = await read("assets/css/financial.css");
assert.match(financialCss, /body\[data-page="financial"\] \.financial-modal/);
assert.match(financialCss, /-webkit-overflow-scrolling:touch/);
assert.match(financialCss, /max-height:none/);
assert.match(financialCss, /financial-modal-header\{position:sticky/);
assert.match(financialCss, /financial-modal-header \.financial-modal-close\{position:absolute/);

const webhook = await read("supabase/functions/santander-webhook/index.ts");
assert.match(webhook, /WBHKPAGEST/);
assert.match(webhook, /SANTANDER_WEBHOOK_TOKEN/);
assert.match(webhook, /amountCents >= Number\(charge\.amount_cents\)/);
assert.match(webhook, /isPayment && isFullPayment && isDefinitivePixPayment/);
assert.match(webhook, /awaiting_bank_reconciliation: isFullPayment && !isDefinitivePixPayment/);
assert.match(webhook, /partial_payment: !isFullPayment/);
assert.match(webhook, /existing\.processing_status/);
assert.match(webhook, /processing_status: "failed"/);
assert.match(webhook, /Santander pode reenviar o evento/);
assert.doesNotMatch(webhook, /SANTANDER_WEBHOOK_SECRET/);

const reconciliation = await read("supabase/functions/santander-reconciliation/index.ts");
assert.match(reconciliation, /const batchSize = 20/);
assert.match(reconciliation, /\(interval \* batchSize\) % pendingCount/);
assert.match(reconciliation, /\.range\(offset, offset \+ batchSize - 1\)/);
assert.match(reconciliation, /checks\.push\(\{status:result\.status,paid:result\.paid,reasonAvailable:Boolean\(result\.detailReason\),detailsAvailable:result\.detailQuerySucceeded,signals:result.settlementSignals\}\)/);
const providerSource = await read("supabase/functions/_shared/financial-provider.ts");
assert.match(providerSource, /tipoConsulta=settlement/);
assert.match(providerSource, /isDefinitiveSantanderPayment\(status, detailReason\)/);

const financialUi = await read("assets/js/financial.js");
assert.match(financialUi, /Cobrança avulsa/);
assert.match(financialUi, /Desconto para pagamento antecipado/);
assert.match(financialUi, /financial-environment-card"\)\.hidden = !staff/);
assert.match(financialUi, /staff \? staffAction : guardianAction/);
assert.match(financialUi, /Ver pagamento/);
assert.match(financialUi, /student_registration/);
assert.match(financialUi, /input\.studentIds = Array\.from\(selectedStudentIds\)/);
assert.match(financialUi, /Não foi possível carregar os dados financeiros reais/);
assert.match(financialUi, /!staff && state === "draft" \? "Aguardando emissão"/);
assert.match(financialUi, /staff \? "Rascunho" : "Aguardando emissão"/);
assert.match(financialUi, /Inadimplentes|financial-delinquency/);
assert.match(financialUi, /Criar acordo/);
assert.match(financialUi, /data-cancel-charge/);
assert.match(serviceSource, /Apenas a equipe financeira pode cancelar cobranças/);
assert.match(serviceSource, /createCnabBatch/);
assert.match(serviceSource, /approve_batch/);
assert.match(serviceSource, /generate_file/);
assert.match(financialUi, /data-remittance-charge/);
assert.match(financialUi, /Gerar arquivo/);

const cancellationMigration = await read("supabase/migrations/20261005144310_financial_charge_cancellation.sql");
assert.match(cancellationMigration, /cancellation_reason text/);

const agreementsMigration = await read("supabase/migrations/20261002201907_financial_collections_and_agreements.sql");
for (const table of ["financial_agreements", "financial_agreement_charges", "financial_agreement_installments", "financial_collection_actions"]) {
  assert.match(agreementsMigration, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
}
assert.match(agreementsMigration, /financial_delinquency_overview with \(security_invoker=true\)/i);
assert.match(agreementsMigration, /create_financial_agreement/);
assert.match(agreementsMigration, /Apenas a equipe financeira pode criar acordos/);

const periodMigration = await read("supabase/migrations/20261009140242_reapply_financial_tuition_period_generation.sql");
assert.match(periodMigration, /on conflict \(account_id, charge_type, reference_year, reference_month\) do nothing/i);
const realDataMigration = await read("supabase/migrations/20261002193323_financial_real_data_accounts.sql");
assert.match(realDataMigration, /alter column billing_document drop not null/i);
assert.match(realDataMigration, /having count\(\*\) = 1/i);
assert.match(realDataMigration, /left join public\.financial_accounts/i);
assert.match(realDataMigration, /generate_financial_tuition_period_for_students/i);
assert.match(realDataMigration, /target_student_ids/i);
assert.doesNotMatch(realDataMigration, /mock-guardian|example\.invalid/i);

console.log("financial module contracts: ok");
