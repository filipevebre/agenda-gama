import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/data-store.js", import.meta.url), "utf8");
const calls = [];
const localValues = new Map();

const context = {
  crypto: { randomUUID: () => "generated-id" },
  console,
  localStorage: {
    getItem(key) { return localValues.get(key) ?? null; },
    setItem(key, value) { localValues.set(key, String(value)); }
  },
  window: {
    AgendaGamaSupabase: {
      async isConfigured() { return true; },
      async fetchTable(table) {
        calls.push(["list", table]);
        return [{
          id: "notice-1",
          title: "Aviso",
          summary: "Resumo",
          body: "Mensagem",
          audience: "responsaveis",
          target_turmas: ["1o Ano"],
          author_name: "Secretaria",
          author_role: "funcionarios"
        }];
      },
      async saveRow(table, row) {
        calls.push(["save", table, row]);
        return { ...row, id: row.id || "notice-2" };
      },
      async deleteRow(table, id) {
        calls.push(["remove", table, id]);
      }
    }
  }
};

vm.runInNewContext(source, context, { filename: "data-store.js" });
const store = context.window.AgendaGamaDataStore;

const listed = await store.list("notices", []);
assert.equal(calls[0][1], "school_notices");
assert.deepEqual(Array.from(listed[0].targetTurmas), ["1o Ano"]);

const saved = await store.save("notices", {
  title: "Novo aviso",
  summary: "Resumo",
  body: "Conteudo",
  audience: "all",
  targetTurmas: ["2o Ano"],
  authorName: "Direcao",
  authorRole: "administrador"
}, []);
assert.equal(calls[1][1], "school_notices");
assert.deepEqual(Array.from(calls[1][2].target_turmas), ["2o Ano"]);
assert.equal(saved.id, "notice-2");

await store.remove("notices", "notice-2", []);
assert.deepEqual(calls[2], ["remove", "school_notices", "notice-2"]);

console.log("remote notices data store contract: ok");
