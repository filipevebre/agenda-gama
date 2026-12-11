import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../app/organizacao/alunos.html", import.meta.url), "utf8");
const store = await readFile(new URL("../assets/js/data-store.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261008123233_archive_students_safely.sql", import.meta.url), "utf8");
const archivePage = await readFile(new URL("../app/organizacao/ex-alunos.html", import.meta.url), "utf8");
const archiveScript = await readFile(new URL("../assets/js/archived-students.js", import.meta.url), "utf8");

assert.match(page, /archived_at: new Date\(\)\.toISOString\(\)/);
assert.match(page, /O aluno será arquivado/);
assert.match(page, /feedbackId: "alunos-feedback"/);
assert.match(store, /key === "alunos"/);
assert.match(store, /!item\.archived_at/);
assert.match(migration, /add column if not exists archived_at timestamptz/);
assert.match(migration, /where archived_at is null/);
assert.match(archivePage, /Alunos arquivados/);
assert.match(archiveScript, /archived_at: null/);
assert.match(archiveScript, /Restaurar aluno/);

console.log("student deletion contracts: ok");
