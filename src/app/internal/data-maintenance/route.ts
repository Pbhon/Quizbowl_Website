import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  maintainData,
  retentionCutoff,
} from "../../../../scripts/data-maintenance.mjs";

export const runtime = "nodejs";
export const maxDuration = 180;

const headers = { "Cache-Control": "no-store" };
const hash = (value: string) => createHash("sha256").update(value).digest();

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (
    request.method !== "GET" ||
    process.env.VERCEL_ENV !== "production" ||
    !secret ||
    secret.length < 32 ||
    !timingSafeEqual(
      hash(request.headers.get("authorization") || ""),
      hash(`Bearer ${secret}`),
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });

  try {
    const rawDays = process.env.DATA_RETENTION_DAYS;
    const days = rawDays ? Number(rawDays) : undefined;
    if (days !== undefined) retentionCutoff(days);
    const { db, auth } = getFirebaseAdmin();
    const run = db.doc("operations/data-maintenance");
    const lease = randomUUID();
    const started = Date.now();
    const acquired = await db.runTransaction(async (tx) => {
      const state = (await tx.get(run)).data();
      if (
        state?.leaseUntil > started ||
        state?.lastSuccess > started - 20 * 3600_000
      )
        return false;
      tx.set(run, { lease, leaseUntil: started + 4 * 60_000 }, { merge: true });
      return true;
    });
    if (!acquired)
      return Response.json({ status: "already run or running" }, { headers });

    let success = false;
    try {
      const result = await maintainData(db, auth, {
        apply: true,
        deletions: true,
        days,
        continueAfterJobError: true,
      });
      success = result.deletionErrors === 0;
      if (success) console.info("Scheduled data maintenance completed", result);
      else
        console.error(
          "Scheduled data maintenance had failed deletion jobs",
          result.deletionErrors,
        );
      return Response.json(
        { ok: success },
        { status: success ? 200 : 503, headers },
      );
    } finally {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(run)).data()?.lease !== lease) return;
        tx.set(
          run,
          {
            lease: null,
            leaseUntil: 0,
            lastCompleted: Date.now(),
            ...(success ? { lastSuccess: Date.now() } : {}),
            lastSucceeded: success,
          },
          { merge: true },
        );
      });
    }
  } catch {
    console.error("Scheduled data maintenance failed");
    return Response.json({ ok: false }, { status: 503, headers });
  }
}
