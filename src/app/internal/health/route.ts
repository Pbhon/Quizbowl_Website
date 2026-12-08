import { getFirebaseAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function GET() {
  let ok = false;
  try {
    const { db } = getFirebaseAdmin();
    const state = (await db.doc("operations/data-maintenance").get()).data();
    ok =
      state?.lastSucceeded === true &&
      state.lastSuccess > Date.now() - 27 * 3600_000;
  } catch {
    // Expose only the status, without project, credential, or account details.
  }
  return Response.json(
    { ok },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
