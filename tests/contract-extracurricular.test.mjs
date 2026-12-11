import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const signing = await read("supabase/functions/contract-signing/index.ts");
const enrollment = await read("assets/js/enrollment.js");

for (const activity of ["Teatro", "Futebol", "Ginástica Rítmica", "Balé", "Taekwondo"]) {
  assert.ok(signing.includes(activity), `server should support ${activity}`);
  assert.ok(enrollment.includes(activity), `guardian form should offer ${activity}`);
}

assert.match(enrollment, /name="extracurricularNone"/);
assert.match(enrollment, /formData\.getAll\("extracurricularActivities"\)/);
assert.match(signing, /function isInfantil/);
assert.match(signing, /const infantilExtracurricularIds = \["teatro", "futebol", "ginastica_ritmica"\]/);
assert.match(signing, /const allowedExtracurricularActivities = isInfantil/);
assert.match(signing, /Balé e Taekwondo já estão incluídos no valor da mensalidade/);
assert.match(enrollment, /allowedExtracurricularActivities/);
assert.match(enrollment, /\.filter\(\(\[value\]\)=>allowed\.has\(value\)\)/);
assert.match(signing, /selectedActivities\.length \* 80/);
assert.match(signing, /guardianFields: fields/);
assert.match(signing, /contractSha256 = await sha256\(JSON\.stringify\(snapshot\) \+ renderedHtml\)/);
assert.match(enrollment, /Forma de pagamento do material didático/);
assert.match(enrollment, /name="materialPaymentChoice"/);
assert.match(signing, /materialPaymentPlans/);
assert.match(signing, /value: "infantil_cash", label: "Infantil — à vista — R\$ 850,00", amount: 850/);
assert.match(signing, /value: "infantil_6", label: "Infantil — até 6 parcelas — R\$ 900,00", amount: 900/);
assert.match(signing, /value: "infantil_10", label: "Infantil — até 10 parcelas — R\$ 950,00", amount: 950/);
assert.match(signing, /if \(isInfantil\(\{ enrollment \}\)\) return "infantil"/);
assert.match(signing, /MATERIAL DIDÁTICO\\s\*\[–-\]\\s\*\(\?:ENSINO FUNDAMENTAL\|INFANTIL\)/);
assert.match(signing, /R\$ 1\.350,00/);
assert.match(signing, /R\$ 1\.650,00/);
assert.match(signing, /Selecione uma forma de pagamento do material didático válida para a etapa do aluno/);
assert.match(signing, /renderMaterialPayment\(rendered, fields\.materialPaymentChoice\)/);
for (const field of ["contractor1Rg", "contractor1Cpf", "contractor2Rg", "contractor2Cpf"]) {
  assert.ok(enrollment.includes(`field("${field}"`), `guardian form should expose ${field}`);
  assert.ok(signing.includes(`${field}:`), `signing function should preserve ${field}`);
}
for (const period of ["integral_manha", "integral_tarde"]) {
  assert.ok(enrollment.includes(`option("${period}"`), `guardian form should offer ${period}`);
  assert.ok(signing.includes(`${period}:`), `signing function should label ${period}`);
}
assert.doesNotMatch(enrollment, /option\("integral",/);
assert.doesNotMatch(signing, /(?:^|\s|,)integral:\s*"Integral/);
assert.match(signing, /Object\.hasOwn\(periodLabels, fields\.contractedPeriod\)/);

console.log("contract extracurricular selection: ok");
