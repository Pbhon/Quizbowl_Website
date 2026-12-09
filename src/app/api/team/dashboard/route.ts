import {
  authenticatePractice,
  PracticeError,
} from "@/lib/server/practice-persistence";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  loadTeamDashboard,
  loadTeamDailyPractice,
  requireTeamStaff,
} from "@/lib/server/team-dashboard";
import { teamStatisticsCSV } from "@/lib/team-dashboard";
import { dateKey } from "@/lib/statistics";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const headers = {
    "Cache-Control": "private, no-store",
    Vary: "Authorization",
  };
  try {
    const account = (await authenticatePractice(request))!;
    const user = await getFirebaseAdmin().auth.getUser(account.uid);
    const teamId = await requireTeamStaff(
      account.db,
      account.uid,
      user.emailVerified,
    );
    const params = new URL(request.url).searchParams;
    const timeZone = params.get("timeZone") || "UTC";
    try {
      new Intl.DateTimeFormat("en-US", { timeZone });
    } catch {
      throw new PracticeError("Invalid time zone.", 400);
    }
    const before = params.get("dailyBefore");
    if (before !== null) {
      const now = new Date();
      const date = new Date(`${before}T12:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(before) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== before ||
        before < "0001-02-01" ||
        before > dateKey(now, timeZone)
      )
        throw new PracticeError("Invalid daily practice date.", 400);
      const rows = await loadTeamDailyPractice(
        account.db,
        teamId,
        timeZone,
        before,
        params.get("student"),
        now,
      );
      await requireTeamStaff(account.db, account.uid, user.emailVerified);
      return Response.json({ rows }, { headers });
    }
    const data = await loadTeamDashboard(account.db, teamId, timeZone);
    await requireTeamStaff(account.db, account.uid, user.emailVerified);
    if (params.get("format") === "csv") {
      const studentUid = params.get("student") || undefined;
      if (studentUid && !data.students.some((s) => s.uid === studentUid))
        throw new PracticeError("Student not found in your school.", 404);
      return new Response(teamStatisticsCSV(data, studentUid), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="quizbowl-${studentUid ? "student" : "team"}-statistics.csv"`,
        },
      });
    }
    return Response.json(data, { headers });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof PracticeError
            ? error.message
            : "Team statistics could not be loaded. Please retry.",
      },
      { status: error instanceof PracticeError ? error.status : 503, headers },
    );
  }
}
