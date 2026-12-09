import "server-only";
import { loadStudyActivity } from "./study-activity";
import {
  subjectDifficulty,
  participation,
  assignmentCompletion,
} from "@/lib/team-dashboard";
import type { Firestore } from "firebase-admin/firestore";
import { siteTeam } from "./site-team";
import { PracticeError } from "./practice-persistence";

export async function requireTeamStaff(
  db: Firestore,
  uid: string,
  verified: boolean,
) {
  const teamId = siteTeam().id;
  const staff = (await db.doc(`staff/${uid}`).get()).data();
  if (
    !verified ||
    !staff ||
    !["teacher", "admin"].includes(staff.role) ||
    staff.teamId !== teamId
  )
    throw new PracticeError("Verified school staff access is required.", 403);
  return teamId;
}
export async function loadTeamRoster(db: Firestore, teamId: string) {
  const members = await db.collection(`teams/${teamId}/members`).get();
  return Promise.all(
    members.docs.map(async (doc) => {
      const staff = (await db.doc(`staff/${doc.id}`).get()).data();
      return {
        uid: doc.id,
        displayName: String(doc.data().displayName || "Team member"),
        role:
          staff?.teamId === teamId && ["teacher", "admin"].includes(staff.role)
            ? (staff.role as "teacher" | "admin")
            : ("student" as const),
      };
    }),
  ).then((rows) =>
    rows.sort(
      (a, b) =>
        a.displayName.localeCompare(b.displayName) ||
        a.uid.localeCompare(b.uid),
    ),
  );
}
import {
  buildStatistics,
  dailyPracticePage,
  dailyPracticePageDays,
  type StatisticAttempt,
} from "@/lib/statistics";
import { timestampISO } from "./dashboard";

async function loadPracticeHistory(
  db: Firestore,
  uid: string,
  bounds?: { start: Date; end: Date },
) {
  const attempts = db.collection(`users/${uid}/attempts`);
  const batches = bounds
    ? await Promise.all([
        attempts
          .where("completedAt", ">=", bounds.start)
          .where("completedAt", "<", bounds.end)
          .get(),
        // Older records may store dates as strings, including time zone offsets.
        attempts
          .where("completedAt", ">=", "")
          .where("completedAt", "<=", "\uffff")
          .get(),
      ])
    : [await attempts.get()];
  return batches
    .flatMap((batch) => batch.docs)
    .map((doc) => {
      const data = doc.data();
      return {
        ...data,
        completedAt: timestampISO(data.completedAt),
      } as StatisticAttempt;
    });
}

async function checkRoster(
  db: Firestore,
  teamId: string,
  members: Awaited<ReturnType<typeof loadTeamRoster>>,
) {
  const current = await db.collection(`teams/${teamId}/members`).get();
  if (
    members.some((member) => !current.docs.some((doc) => doc.id === member.uid))
  )
    throw new PracticeError(
      "The roster changed. Refresh team statistics.",
      409,
    );
}

export async function loadTeamDailyPractice(
  db: Firestore,
  teamId: string,
  timeZone: string,
  before: string,
  studentUid: string | null,
  now: Date,
) {
  const members = (await loadTeamRoster(db, teamId)).filter(
    ({ uid, role }) =>
      role === "student" && (!studentUid || uid === studentUid),
  );
  if (studentUid && !members.length)
    throw new PracticeError("Student not found in your school.", 404);
  const start = new Date(`${before}T00:00:00Z`);
  const end = new Date(start);
  // Pad the query for time zone offsets. The page groups by exact local dates.
  start.setUTCDate(start.getUTCDate() - dailyPracticePageDays - 1);
  end.setUTCDate(end.getUTCDate() + 1);
  const histories = await Promise.all(
    members.map(async ({ uid }) =>
      (await loadPracticeHistory(db, uid, { start, end })).map((attempt) => ({
        ...attempt,
        sessionId: `${uid}:${attempt.sessionId}`,
      })),
    ),
  );
  await checkRoster(db, teamId, members);
  return dailyPracticePage(histories.flat(), before, timeZone, now);
}

export async function loadTeamDashboard(
  db: Firestore,
  teamId: string,
  timeZone: string,
  now = new Date(),
) {
  const members = await loadTeamRoster(db, teamId);
  const assignments = await db.collection(`teams/${teamId}/assignments`).get();
  const histories = await Promise.all(
    members
      .filter((m) => m.role === "student")
      .map(async (member) => {
        const history = await loadPracticeHistory(db, member.uid);
        const completion = await Promise.all(
          assignments.docs.map(async (doc) => {
            const data = doc.data();
            const normalized = { ...data, dueAt: timestampISO(data.dueAt) };
            if (
              !assignmentCompletion(
                doc.id,
                normalized,
                undefined,
                member.uid,
                now,
              )
            )
              return null;
            const progress = await doc.ref
              .collection("progress")
              .doc(member.uid)
              .get();
            return assignmentCompletion(
              doc.id,
              normalized,
              progress.data(),
              member.uid,
              now,
            );
          }),
        );
        return {
          member,
          history,
          assignments: completion.filter((row) => row !== null),
          study: await loadStudyActivity(db, member.uid, timeZone, now),
        };
      }),
  );
  const students = histories.map(({ member, history, assignments, study }) => ({
    ...member,
    assignments,
    study,
    statistics: buildStatistics(history, now, timeZone),
    heatmap: subjectDifficulty(history, now, timeZone),
    participation: participation(history, now, timeZone),
  }));
  const allAttempts = histories.flatMap(({ member, history }) =>
    history.map((attempt) => ({
      ...attempt,
      sessionId: `${member.uid}:${attempt.sessionId}`,
    })),
  );
  const team = buildStatistics(allAttempts, now, timeZone);
  // Recheck membership before releasing student data if a student was removed during loading.
  await checkRoster(db, teamId, members);
  return {
    members,
    students,
    team,
    heatmap: subjectDifficulty(allAttempts, now, timeZone),
    generatedAt: now.toISOString(),
  };
}
