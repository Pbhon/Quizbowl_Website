import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { siteTeam } from "@/lib/server/site-team";

export const runtime = "nodejs";
function reply(body: object, status: number) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return reply({ message: "Sign in to join your school." }, 401);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.host !== request.headers.get("host")
      )
        return reply({ message: "This request is not allowed." }, 403);
    } catch {
      return reply({ message: "This request is not allowed." }, 403);
    }
  }
  try {
    const team = siteTeam();
    const { auth, db } = getFirebaseAdmin();
    let account;
    try {
      account = await auth.verifyIdToken(token, true);
    } catch (error) {
      const code = (error as { code?: string }).code || "unknown";
      console.error("School token verification failed:", code);
      const invalidSession = [
        "auth/id-token-expired",
        "auth/id-token-revoked",
        "auth/invalid-id-token",
        "auth/argument-error",
        "auth/user-disabled",
        "auth/user-not-found",
      ].includes(code);
      return reply(
        {
          message: invalidSession
            ? "Your session expired. Sign in again."
            : "School authentication is unavailable. Check the server's Firebase credentials.",
        },
        invalidSession ? 401 : 503,
      );
    }
    const member = db.doc(`teams/${team.id}/members/${account.uid}`);
    const school = db.doc(`teams/${team.id}`);
    const teamId = await db.runTransaction(async (transaction) => {
      const [membership, metadata, profile, staff, deletion] =
        await transaction.getAll(
          member,
          school,
          db.doc(`users/${account.uid}`),
          db.doc(`staff/${account.uid}`),
          db.doc(`privacyJobs/${account.uid}`),
        );
      if (deletion.exists) return null;
      const role = staff.data();
      const provisionedStaff =
        role?.teamId === team.id && ["admin", "teacher"].includes(role.role);
      const email = account.email?.toLowerCase();
      const approvedEmails = (process.env.SITE_TEAM_ENROLLMENT_EMAILS || "")
        .toLowerCase()
        .split(",")
        .map((address) => address.trim());
      // getFirebaseAdmin permits this flag only in the local demo emulator.
      const demo = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";
      const approvedStudent =
        email && account.email_verified && approvedEmails.includes(email);
      if (!membership.exists && !provisionedStaff && !approvedStudent && !demo)
        return null;
      const displayName =
        profile.data()?.displayName || account.name || "QuizBowl student";
      if (!metadata.exists || metadata.data()?.displayName !== team.name)
        transaction.set(
          school,
          { displayName: team.name, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      if (!membership.exists)
        transaction.create(member, {
          displayName,
          joinedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      else if (membership.data()?.displayName !== displayName)
        transaction.update(member, {
          displayName,
          updatedAt: FieldValue.serverTimestamp(),
        });
      return team.id;
    });
    return reply({ teamId }, 200);
  } catch {
    return reply(
      { message: "Your school workspace could not be loaded. Please retry." },
      503,
    );
  }
}
