import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../assets/js/data-store.js", import.meta.url), "utf8");
const calls = [];
const remoteCompensation = {
  id: "comp-1",
  attendance_record_id: "record-1",
  session_id: "session-1",
  teacher_user_id: "teacher-1",
  teacher_name: "Professora",
  certificate_path: "teacher-1/session-1/record-1/comp-1.pdf",
  certificate_name: "atestado.pdf",
  certificate_mime_type: "application/pdf",
  certificate_size: 1024,
  note: "Entregue pela família",
  created_at: "2026-10-20T12:00:00Z"
};
const context = {
  crypto: { randomUUID: () => "generated-id" },
  console,
  localStorage: {
    getItem() { throw new Error("Compensações não devem usar armazenamento local."); },
    setItem() { throw new Error("Compensações não devem usar armazenamento local."); }
  },
  window: {
    AgendaGamaSupabase: {
      async isConfigured() { return true; },
      async fetchTable(table) {
        calls.push(["list", table]);
        return [remoteCompensation];
      },
      async saveRow(table, row) {
        calls.push(["save", table, row]);
        return row;
      },
      async insertRow(table, row) {
        calls.push(["insert", table, row]);
        return row;
      }
    }
  }
};

vm.runInNewContext(source, context, { filename: "data-store.js" });
const store = context.window.AgendaGamaDataStore;

const listed = await store.list("attendanceCompensations", []);
assert.equal(calls[0][1], "attendance_absence_compensations");
assert.equal(listed[0].attendanceRecordId, "record-1");
assert.equal(listed[0].certificatePath, remoteCompensation.certificate_path);
assert.equal(listed[0].certificateSize, 1024);

await store.save("attendanceCompensations", {
  id: "comp-2",
  attendanceRecordId: "record-2",
  sessionId: "session-2",
  teacherUserId: "teacher-1",
  teacherName: "Professora",
  certificatePath: "teacher-1/session-2/record-2/comp-2.pdf",
  certificateName: "novo.pdf",
  certificateMimeType: "application/pdf",
  certificateSize: 512
}, []);
assert.equal(calls[1][1], "attendance_absence_compensations");
assert.equal(calls[1][2].attendance_record_id, "record-2");
assert.equal(calls[1][2].certificate_path, "teacher-1/session-2/record-2/comp-2.pdf");

const migration = await readFile(new URL("../supabase/migrations/20261020172328_attendance_absence_compensation.sql", import.meta.url), "utf8");
assert.match(migration, /enable row level security/i);
assert.match(migration, /for insert[\s\S]*record\.status = 'absent'[\s\S]*session_record\.status = 'completed'/i);
assert.match(migration, /attendance-medical-certificates'[\s\S]*false/i);
assert.match(migration, /current_user_role\(\) = 'professores'[\s\S]*current_professor_has_turma/i);
assert.doesNotMatch(migration, /for update\s+to authenticated/i);

const request = await store.list("attendanceCompensationRequests", []);
assert.equal(calls[2][1], "attendance_absence_compensation_requests");
assert.equal(request.length, 1);
assert.equal(request[0].status, "pending");
assert.equal(request[0].reviewNote, "");

await store.insert("attendanceCompensationRequests", {
  id: "request-2",
  attendanceRecordId: "record-2",
  sessionId: "session-2",
  requesterUserId: "guardian-1",
  requesterName: "Responsável",
  certificatePath: "guardian-1/session-2/record-2/request-2.pdf",
  certificateName: "atestado.pdf",
  certificateMimeType: "application/pdf",
  certificateSize: 512,
  note: "Atestado anexado"
}, []);
assert.equal(calls[3][0], "insert");
assert.equal(calls[3][1], "attendance_absence_compensation_requests");
assert.equal(calls[3][2].requester_user_id, "guardian-1");
assert.equal(calls[3][2].certificate_path, "guardian-1/session-2/record-2/request-2.pdf");

const requestMigration = await readFile(new URL("../supabase/migrations/20261027170333_guardian_attendance_compensation_requests.sql", import.meta.url), "utf8");
assert.match(requestMigration, /enable row level security/i);
assert.match(requestMigration, /current_user_role\(\) = 'responsaveis'[\s\S]*current_responsavel_has_student/i);
assert.match(requestMigration, /status = 'pending'[\s\S]*session_record\.status = 'completed'/i);
assert.match(requestMigration, /one_active_per_absence/i);
assert.match(requestMigration, /for update to authenticated[\s\S]*current_professor_has_turma/i);
assert.match(requestMigration, /grant update \(status, reviewed_by, reviewer_name, reviewed_at, review_note\)/i);
assert.match(requestMigration, /rejection_note_check[\s\S]*length\(btrim\(review_note\)\) >= 8/i);
assert.match(requestMigration, /guardians_insert_own_attendance_compensation_certificates/i);
assert.match(requestMigration, /staff_select_attendance_compensation_request_certificates/i);
assert.match(requestMigration, /attendance-medical-certificates/);

console.log("attendance absence compensation contract: ok");
