import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const inviteTemplate = readFileSync("supabase/templates/invite.html", "utf8");
const recoveryTemplate = readFileSync("supabase/templates/recovery.html", "utf8");
const confirmationPage = readFileSync("app/confirmar-acesso.html", "utf8");
const confirmationScript = readFileSync("assets/js/confirm-access.js", "utf8");

assert.match(inviteTemplate, /confirmar-acesso\.html#token_hash=\{\{ \.TokenHash \}\}&type=invite/);
assert.match(recoveryTemplate, /confirmar-acesso\.html#token_hash=\{\{ \.TokenHash \}\}&type=recovery/);
assert.doesNotMatch(inviteTemplate, /\.ConfirmationURL/);
assert.doesNotMatch(recoveryTemplate, /\.ConfirmationURL/);
assert.match(confirmationPage, /confirm-access-button/);
assert.match(confirmationScript, /addEventListener\("click"/);
assert.match(confirmationScript, /await auth\.recoverSessionFromUrl\(\)/);
assert.match(confirmationScript, /if \(type === "recovery"\) destination\.searchParams\.set\("password-recovery", "1"\)/);
assert.match(confirmationScript, /window\.location\.replace/);
assert.match(confirmationScript, /token_hash/);

let clickHandler;
let validationCalls = 0;
let destination = "";
const button = {
  hidden: false,
  disabled: false,
  textContent: "Confirmar e criar senha",
  addEventListener(_type, handler) { clickHandler = handler; }
};
const feedback = { textContent: "", className: "" };
const location = {
  href: "https://agendagama.web.app/app/confirmar-acesso.html#token_hash=test-token&type=invite",
  hash: "#token_hash=test-token&type=invite",
  replace(url) { destination = url; }
};
const window = {
  location,
  AgendaGamaSupabase: {
    async recoverSessionFromUrl() {
      validationCalls += 1;
      return { user: { id: "user-1" } };
    }
  }
};
new Script(confirmationScript).runInNewContext({
  document: { getElementById(id) { return id === "confirm-access-button" ? button : feedback; } },
  window,
  URL,
  URLSearchParams
});
assert.equal(validationCalls, 0, "loading or previewing the email link must not consume it");
await clickHandler();
assert.equal(validationCalls, 1, "the token should be verified once after an explicit tap");
assert.match(destination, /\/app\/criar-senha\.html$/);
assert.doesNotMatch(destination, /token_hash|test-token/);

console.log("email link protection: ok");
