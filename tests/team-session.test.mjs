import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

function route({ errorCode, account, records = {}, approved = "" } = {}) {
  const compiledModule = { exports: {} },
    logged = [],
    created = [];
  const code = ts.transpileModule(
    readFileSync("src/app/api/auth/team-session/route.ts", "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    },
  ).outputText;
  vm.runInNewContext(code, {
    module: compiledModule,
    exports: compiledModule.exports,
    URL,
    Response,
    process: { env: { SITE_TEAM_ENROLLMENT_EMAILS: approved } },
    console: { error: (...args) => logged.push(args) },
    require: (id) => {
      if (id === "firebase-admin/firestore")
        return { FieldValue: { serverTimestamp: () => "timestamp" } };
      if (id === "@/lib/server/site-team")
        return { siteTeam: () => ({ id: "school", name: "School" }) };
      if (id === "@/lib/firebase/admin")
        return {
          getFirebaseAdmin: () => ({
            db: {
              doc: (path) => path,
              runTransaction: (fn) =>
                fn({
                  getAll: async (...paths) =>
                    paths.map((path) => ({
                      exists: Object.hasOwn(records, path),
                      data: () => records[path],
                    })),
                  create: (path) => created.push(path),
                  set() {},
                  update() {},
                }),
            },
            auth: {
              verifyIdToken: async (_token, checkRevoked) => {
                assert.equal(checkRevoked, true);
                if (account) return account;
                throw Object.assign(new Error("Sensitive diagnostic details"), {
                  code: errorCode,
                });
              },
            },
          }),
        };
      throw new Error(`Unexpected import ${id}`);
    },
  });
  return { ...compiledModule.exports, logged, created };
}
const request = () =>
  new Request("http://localhost:3000/api/auth/team-session", {
    method: "POST",
    headers: { authorization: "Bearer test-token" },
  });
test("school authentication distinguishes server credentials from invalid user sessions", async () => {
  for (const code of [
    "app/invalid-credential",
    "auth/internal-error",
    undefined,
  ]) {
    const handler = route({ errorCode: code });
    const response = await handler.POST(request());
    assert.equal(response.status, 503);
    assert.match(
      (await response.json()).message,
      /server's Firebase credentials/,
    );
    assert.deepEqual(handler.logged[0], [
      "School token verification failed:",
      code || "unknown",
    ]);
  }
  for (const code of [
    "auth/id-token-expired",
    "auth/id-token-revoked",
    "auth/invalid-id-token",
    "auth/argument-error",
    "auth/user-disabled",
    "auth/user-not-found",
  ]) {
    const response = await route({ errorCode: code }).POST(request());
    assert.equal(response.status, 401);
    assert.equal(
      (await response.json()).message,
      "Your session expired. Sign in again.",
    );
  }
});

test("a new student needs a verified and approved email before joining", async () => {
  for (const [email, email_verified, expected] of [
    ["student@example.com", false, null],
    ["unknown@example.com", true, null],
    ["Student@Example.com", true, "school"],
  ]) {
    const handler = route({
      account: { uid: "student", email, email_verified },
      approved: " other@example.com, STUDENT@example.com ",
    });
    const response = await handler.POST(request());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).teamId, expected);
    assert.deepEqual(
      handler.created,
      expected ? ["teams/school/members/student"] : [],
    );
  }
});

test("existing members retain access and deleting accounts cannot enroll", async () => {
  const account = { uid: "student", email: "student@example.com" };
  const records = { "teams/school/members/student": {} };
  const existing = await route({ account, records }).POST(request());
  assert.equal((await existing.json()).teamId, "school");
  const deleting = await route({
    account,
    records: { ...records, "privacyJobs/student": {} },
  }).POST(request());
  assert.equal((await deleting.json()).teamId, null);
});
