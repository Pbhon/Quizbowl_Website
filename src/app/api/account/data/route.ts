import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  authenticatePractice,
  PracticeError,
} from "@/lib/server/practice-persistence";
import {
  accountRecords,
  requestAccountDeletion,
  requireRecentAuthentication,
} from "@/lib/server/account-data";
export const runtime = "nodejs";
export const maxDuration = 300;
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
async function account(request: Request) {
  const current = (await authenticatePractice(request))!;
  requireRecentAuthentication(current.authTime);
  return current;
}
function failure(error: unknown) {
  return Response.json(
    {
      error:
        error instanceof PracticeError
          ? error.message
          : "Your data request could not be completed. Please retry.",
    },
    {
      status:
        error instanceof PracticeError
          ? error.status
          : error instanceof SyntaxError
            ? 400
            : 503,
      headers,
    },
  );
}
export async function GET(request: Request) {
  try {
    const current = await account(request);
    if (new URL(request.url).search)
      throw new PracticeError(
        "Data exports do not accept account selectors.",
        400,
      );
    const user = await getFirebaseAdmin().auth.getUser(current.uid);
    const metadata = JSON.stringify({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      account: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        emailVerified: user.emailVerified,
        createdAt: user.metadata.creationTime,
      },
    });
    const records = accountRecords(current.db, current.uid);
    const encoder = new TextEncoder();
    let first = true;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(`${metadata.slice(0, -1)},"records":[`),
        );
      },
      async pull(controller) {
        const next = await records.next();
        if (next.done) {
          controller.enqueue(encoder.encode("]}\n"));
          controller.close();
          return;
        }
        controller.enqueue(
          encoder.encode(`${first ? "" : ","}${JSON.stringify(next.value)}`),
        );
        first = false;
      },
      async cancel() {
        await records.return(undefined);
      },
    });
    return new Response(stream, {
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="quizbowl-account-data.json"',
      },
    });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    const current = await account(request);
    const text = await request.text();
    if (text.length > 512) throw new PracticeError("Request too large.", 413);
    const body = JSON.parse(text);
    if (
      !body ||
      body.action !== "request-deletion" ||
      Object.keys(body).length !== 1
    )
      throw new PracticeError("Confirm your account deletion request.", 400);
    return Response.json(
      await requestAccountDeletion(current.db, current.uid),
      { status: 202, headers },
    );
  } catch (error) {
    return failure(error);
  }
}
