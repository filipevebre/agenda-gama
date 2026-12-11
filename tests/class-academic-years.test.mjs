import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const migration = await read("supabase/migrations/20261029192435_class_academic_years.sql");
const classForm = await read("app/organizacao/cadastro-turmas.html");
const classList = await read("assets/js/turmas.js");
const studentForm = await read("app/organizacao/cadastro-alunos.html");
const sync = await read("supabase/functions/sync-arquivo-student/index.ts");
const attendance = await read("assets/js/attendance.js");
const gradebook = await read("assets/js/gradebook.js");
const diary = await read("assets/js/diario.js");
const dashboard = await read("assets/js/dashboard.js");
const forms = await read("assets/js/forms.js");

assert.match(migration, /add column if not exists anos_letivos integer\[\]/i);
assert.match(migration, /add column if not exists ano_letivo integer/i);
assert.match(migration, /turmas_nome_turno_unique_idx/i);
assert.match(classForm, /name="anos_letivos"/);
assert.match(classForm, /Edite o cadastro atual para acrescentar outro ano letivo/);
assert.match(classList, /turmaInstances\(\)/);
assert.match(classList, /ano_letivo: Number\(destino\.ano\)/);
assert.match(studentForm, /id="aluno-ano-letivo"/);
assert.match(studentForm, /turmaYears\(turma\)\.includes\(year\)/);
assert.match(forms, /agenda-gama-crud-edit/);
assert.match(forms, /config\.onEditingStateChange/);
assert.match(forms, /items\.find\(function \(candidate\)/);
assert.match(classForm, /Editar turma/);
assert.match(classForm, /agenda-shell-ready[\s\S]*renderYearOptions\(selectedYears\)/, "year options must wait until the shell has rendered the form");
assert.match(sync, /anos_letivos: \[schoolYear\]/);
assert.match(sync, /ano_letivo: schoolYear/);
for (const operationalModule of [gradebook, diary, dashboard]) {
  assert.match(operationalModule, /student\.ano_letivo \|\| new Date\(\)\.getFullYear\(\)/, "operational screens must not mix future-year students with the current school year");
}
assert.match(attendance, /function academicYearFromDate\(value\)/, "attendance must derive the school year from the selected call date");
assert.match(attendance, /studentAcademicYear\(student\) === selectedAcademicYear/, "attendance must show students from the selected call year");

console.log("class academic years contracts: ok");
