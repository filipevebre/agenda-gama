import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const source = await readFile(new URL("assets/js/financial-csv-import.js", root), "utf8");
const sandbox = { window: {}, crypto: webcrypto, TextEncoder };
vm.runInNewContext(source, sandbox);
const csv = sandbox.window.AgendaGamaFinancialCsv;

assert.equal(csv.detectDelimiter("Data;Descrição;Valor\n01/02/2026;Teste;1,00"), ";");
assert.deepEqual(Array.from(csv.parseDelimited('"Data";"Descrição"\r\n01/02/2026;"Compra; papel"', ";").flat()), ["Data", "Descrição", "01/02/2026", "Compra; papel"]);
const multilineCsv = '"Data";"Descrição";"Valor"\r\n"10/11/2026";"Pagamento de\r\nmensalidade";"10,00"';
assert.equal(csv.detectDelimiter(multilineCsv), ";", "delimiter detection must honor quoted fields that span lines");
assert.deepEqual(Array.from(csv.parseDelimited(multilineCsv, ";").at(-1)), ["10/11/2026", "Pagamento de\r\nmensalidade", "10,00"]);
assert.deepEqual(Array.from(csv.parseDelimited('11/11/2026;Tarifa "serviços";2,00', ";")[0]), ["11/11/2026", 'Tarifa "serviços"', "2,00"]);
assert.equal(csv.parseDate("31/02/2026", "dmy"), null);
assert.equal(csv.parseDate("2026-11-10", "ymd"), "2026-11-10");
assert.equal(csv.parseAmount(-3000, "comma").cents, 300000);
assert.equal(csv.parseAmount(-3000, "comma").negative, true);

const excelRows = [["AGENCIA", "", "CONTA"], [], ["Data", "Histórico", "Documento", "Valor (R$)", "Saldo (R$)"], ["09/11/2026", "PIX ENVIADO", "", -3000, 215.28], ["10/11/2026", "PIX RECEBIDO", "", 617.7, 832.98]];
const excelPreview = csv.parseRowsWithTemplate(excelRows, {
  delimiter: ";", headerRowIndex: 2, dateFormat: "dmy", decimalFormat: "comma", amountMode: "signed",
  dateColumn: 0, descriptionColumn: 1, amountColumn: 3, referenceColumn: 2, defaultExpenseCategory: "other"
});
assert.equal(excelPreview.transactions.length, 2);
assert.equal(excelPreview.transactions[0].sourceRow, 4);
assert.equal(excelPreview.transactions[0].direction, "expense");
assert.equal(excelPreview.transactions[0].amountCents, 300000);
assert.equal(excelPreview.transactions[1].direction, "income");
assert.equal(excelPreview.transactions[1].amountCents, 61770);

const signed = csv.parseWithTemplate([
  "Data;Descrição;Valor;Documento",
  '10/11/2026;"Compra; papel";-1.234,56;ref-1',
  "11/11/2026;Venda;250,00;ref-2",
  '10/11/2026;"Compra; papel";-1.234,56;ref-1',
  "31/02/2026;Linha inválida;12,00;ref-3"
].join("\n"), {
  delimiter: ";", headerRowIndex: 0, dateFormat: "dmy", decimalFormat: "comma", amountMode: "signed",
  dateColumn: 0, descriptionColumn: 1, amountColumn: 2, referenceColumn: 3, defaultExpenseCategory: "supplies"
});
assert.equal(signed.transactions.length, 3);
assert.equal(signed.transactions[0].direction, "expense");
assert.equal(signed.transactions[0].amountCents, 123456);
assert.equal(signed.transactions[0].category, "supplies");
assert.equal(signed.transactions[1].direction, "income");
assert.equal(signed.transactions[1].amountCents, 25000);
assert.equal(signed.transactions[2].duplicateIndex, 2);
assert.equal(signed.skipped.length, 1);

const direction = csv.parseWithTemplate("10/11/2026;Tarifa;12,50;D\n10/11/2026;Crédito;2,00;C", {
  delimiter: ";", headerRowIndex: -1, dateFormat: "dmy", decimalFormat: "comma", amountMode: "direction",
  dateColumn: 0, descriptionColumn: 1, amountColumn: 2, directionColumn: 3, debitValue: "D", creditValue: "C", defaultExpenseCategory: "utilities"
});
assert.deepEqual(Array.from(direction.transactions, (row) => row.direction), ["expense", "income"]);

const split = csv.parseWithTemplate("2026-11-10|Material|10.25|\n2026-11-11|Mensalidade||500.00\n2026-11-12|Erro|1.00|2.00", {
  delimiter: "|", headerRowIndex: -1, dateFormat: "ymd", decimalFormat: "dot", amountMode: "split",
  dateColumn: 0, descriptionColumn: 1, debitColumn: 2, creditColumn: 3, defaultExpenseCategory: "other"
});
assert.equal(split.transactions.length, 2);
assert.equal(split.transactions[0].amountCents, 1025);
assert.equal(split.transactions[1].direction, "income");
assert.equal(split.skipped.length, 1);

assert.match(await csv.sha256("extrato"), /^[a-f0-9]{64}$/);
console.log("financial-csv-import.test.mjs: importação CSV verificada");
