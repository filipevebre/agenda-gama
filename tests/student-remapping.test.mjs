import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const edge = await read("supabase/functions/sync-arquivo-student/index.ts");
const cloud = await read("arquivo-gama/cloud.js");
const app = await read("arquivo-gama/app.js");
const page = await read("arquivo-gama/index.html");

assert.match(edge, /ALLOWED_ROLES\.has\(profile\.role\)/, "class listing and remapping must remain behind staff authorization");
assert.match(edge, /requestedAction === "list_classes"/, "the function must list official Agenda classes");
assert.match(edge, /turmaSchoolYears\(turma\)\.includes\(schoolYear\)/, "listed classes must match the chosen academic year");
assert.match(edge, /requestedAction === "remap_student"/, "the function must process remapping requests");
assert.match(edge, /turmaSchoolYears\(targetTurma\)\.includes\(Number\(enrollment\.school_year\)\)/, "the target class must be available for the enrollment year");
assert.match(edge, /shift: targetTurma\.turno/, "remapping must update the shift along with the class");
assert.match(edge, /let turma = requestedTurma \|\|/, "the selected official class must be used during Agenda synchronization");
assert.match(cloud, /listAgendaClasses\(schoolYear\)/, "the Arquivo Gama client must fetch official classes by year");
assert.match(cloud, /remapAgendaStudent\(studentId,enrollmentId,turmaId\)/, "the Arquivo Gama client must send a remap action");
assert.match(app, /class-roster-grid/, "the student page must render class rosters");
assert.match(app, /data-remap-student/, "students in rosters must have a remap action");
assert.match(app, /Remanejar aluno/, "the remap dialog must have an explicit confirmation action");
assert.match(page, /id="class-roster-year"/, "the class roster must be filterable by school year");
assert.match(page, /id="student-remap-destination"/, "the remap dialog must offer a destination class selector");

console.log("student remapping contracts: ok");
