import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

const noticeMigration = await read("supabase/migrations/20261001103000_restore_school_notices.sql");
assert.match(noticeMigration, /create table if not exists public\.school_notices/i);
assert.match(noticeMigration, /alter table public\.school_notices enable row level security/i);
assert.match(noticeMigration, /revoke all on table public\.school_notices from anon/i);
assert.match(noticeMigration, /grant select, insert, update, delete on table public\.school_notices to authenticated/i);
assert.match(noticeMigration, /notify pgrst, 'reload schema'/i);

const sharedPush = await read("supabase/functions/_shared/push.ts");
assert.match(sharedPush, /FunctionHttpError/);
assert.match(sharedPush, /Sessao invalida ou expirada\.", 401/);

const appSource = await read("assets/js/app.js");
assert.match(appSource, /parsed\.filter\(function \(item\)[\s\S]{0,120}!item\.readAt/);
assert.match(appSource, /const notification = notifications\.find\(\(item\) => item\.id === notificationId\);\s*acknowledgeNotification\(notification\);\s*const nextNotifications = notifications\.filter\(\(item\) => item\.id !== notificationId\)/);
assert.match(appSource, /function wasNotificationAcknowledged\(sessionKey, alert\)/);
assert.equal((appSource.match(/if \(wasNotificationAcknowledged\(sessionKey, alert\)\) return;/g) || []).length, 3);
assert.match(appSource, /if \(!localHref\) return;/);

const hostedAppSource = await read("www/assets/js/app.js");
assert.match(hostedAppSource, /function wasNotificationAcknowledged\(sessionKey, alert\)/);
assert.equal((hostedAppSource.match(/if \(wasNotificationAcknowledged\(sessionKey, alert\)\) return;/g) || []).length, 3);
const hostedServiceWorker = await read("www/sw.js");
assert.match(hostedServiceWorker, /const CACHE_NAME = "agenda-gama-pwa-v\d+"/);

const pwaSource = await read("assets/js/pwa.js");
assert.match(pwaSource, /trustedLegacyOrigins/);
assert.match(pwaSource, /https:\/\/agenda-gama-android\.web\.app/);
assert.match(pwaSource, /https:\/\/agenda-gama\.vercel\.app/);

for (const functionName of [
  "upsert-push-subscription",
  "remove-push-subscription",
  "upsert-native-push-token",
  "remove-native-push-token",
  "send-push-notifications"
]) {
  const source = await read(`supabase/functions/${functionName}/index.ts`);
  assert.match(source, /getFunctionErrorStatus/);
  assert.doesNotMatch(source, /catch \(error\)[\s\S]{0,300}status: 500/);
}

const notificationFunction = await read("supabase/functions/send-push-notifications/index.ts");
assert.match(notificationFunction, /Novo registro no diário escolar/);
assert.match(notificationFunction, /sem incluir|não inclui detalhes|nao inclui detalhes/i);
assert.match(notificationFunction, /const emailDelivery = await sendNotificationEmails\(emailJobs\)/);

console.log("database and push integrity contracts: ok");
