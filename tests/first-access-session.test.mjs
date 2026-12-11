import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Script } from "node:vm";

const source = readFileSync(resolve("assets/js/supabase.js"), "utf8").replace(
  'const supabaseModule = await import("https://esm.sh/@supabase/supabase-js@2");',
  "const supabaseModule = window.__supabaseModule;"
);
const authSource = readFileSync(resolve("assets/js/auth.js"), "utf8");
assert.match(authSource, /clearSession\(\)[\s\S]*index\.html\?password-created=1&force-logout=1/);
assert.match(authSource, /Senha criada com sucesso\. Redirecionando para a tela de login/);
assert.match(authSource, /if \(nextSession\.firstAccessPending\)[\s\S]*redirectAfterLogin\(nextSession\)/);
assert.match(authSource, /recoveryMode \|\| changePasswordMode \? undefined/);
assert.match(source, /complete_first_access[\s\S]*first_access_pending: false/);
assert.doesNotMatch(source, /await import\(/);
assert.match(source, /auth\.refreshSession\(\)/);
assert.match(source, /response\.error\?\.context\?\.status === 401/);
assert.match(source, /Authorization: `Bearer \$\{session\.access_token\}`/);

const stored = new Map();
let currentSession = null;
let setSessionCalls = 0;
let updateUserCalls = 0;
let recoveryRequest = null;
let failNextUpdate = false;
let refreshSessionCalls = 0;
let functionInvokeCalls = 0;
const makeSession = (tokens) => ({
  ...tokens,
  user: { id: "user-1", email: "responsavel@example.com" }
});

const client = {
  auth: {
    async getSession() {
      return { data: { session: currentSession }, error: null };
    },
    async setSession(tokens) {
      setSessionCalls += 1;
      currentSession = makeSession(tokens);
      return { data: { session: currentSession }, error: null };
    },
    async updateUser() {
      updateUserCalls += 1;
      if (failNextUpdate) {
        failNextUpdate = false;
        currentSession = null;
        return { data: { user: null }, error: new Error("Auth session missing!") };
      }
      return currentSession
        ? { data: { user: currentSession.user }, error: null }
        : { data: { user: null }, error: new Error("Auth session missing!") };
    },
    async resetPasswordForEmail(email, options) {
      recoveryRequest = { email, options };
      return { data: {}, error: null };
    },
    async signOut() {
      currentSession = null;
    },
    async refreshSession() {
      refreshSessionCalls += 1;
      currentSession = makeSession({ access_token: "refreshed-access", refresh_token: "refreshed-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600 });
      return { data: { session: currentSession }, error: null };
    }
  },
  functions: {
    async invoke(_name, options) {
      functionInvokeCalls += 1;
      if (functionInvokeCalls === 1) return { data: null, error: { context: { status: 401 } } };
      assert.equal(options.headers.Authorization, "Bearer refreshed-access");
      return { data: { ok: true }, error: null };
    }
  }
};

const location = {
  href: "https://agenda-gama.vercel.app/app/criar-senha.html#access_token=invite-access&refresh_token=invite-refresh&type=invite",
  origin: "https://agenda-gama.vercel.app"
};
const window = {
  AgendaGamaConfig: {
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "anon-key"
  },
  __supabaseModule: { createClient: () => client },
  location,
  history: {
    replaceState(_state, _title, nextUrl) {
      location.href = new URL(nextUrl, location.href).toString();
    }
  },
  sessionStorage: {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key)
  }
};

new Script(source, { filename: "assets/js/supabase.js" }).runInNewContext({
  window,
  URL,
  URLSearchParams,
  console,
  setTimeout,
  clearTimeout
});

const inviteSession = await window.AgendaGamaSupabase.recoverSessionFromUrl();
assert.equal(inviteSession.user.id, "user-1");
assert.equal(setSessionCalls, 1);
assert.ok(stored.has("agenda-gama-first-access-session"));
assert.equal(new URL(location.href).hash, "");

await window.AgendaGamaSupabase.requestPasswordRecovery("responsavel@example.com");
assert.equal(recoveryRequest.email, "responsavel@example.com");
assert.equal(
  recoveryRequest.options.redirectTo,
  "https://agenda-gama.vercel.app/app/criar-senha.html?password-recovery=1"
);

currentSession = null;
const passwordResult = await window.AgendaGamaSupabase.updatePassword("nova-senha", {
  first_access_pending: false
});
assert.equal(passwordResult.error, null);
assert.equal(setSessionCalls, 2);
assert.equal(updateUserCalls, 1);

failNextUpdate = true;
const retriedPasswordResult = await window.AgendaGamaSupabase.updatePassword("outra-senha", {
  first_access_pending: false
});
assert.equal(retriedPasswordResult.error, null);
assert.equal(setSessionCalls, 3);
assert.equal(updateUserCalls, 3);

const functionResult = await window.AgendaGamaSupabase.invokeFunction("financial-api", { action: "cancel_charge" });
assert.equal(functionResult.ok, true);
assert.equal(refreshSessionCalls, 1);
assert.equal(functionInvokeCalls, 2);

await window.AgendaGamaSupabase.signOut();
assert.equal(stored.has("agenda-gama-first-access-session"), false);

console.log("first access session recovery: ok");
