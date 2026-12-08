import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { calendarWorkspace } from "@/lib/server/calendar";
import { calendarICS } from "@/lib/server/calendar-export";
import { subscribedCalendarAccount } from "@/lib/server/calendar-subscription";
import { PracticeError } from "@/lib/server/practice-persistence";
import { siteTeam } from "@/lib/server/site-team";

export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(request: Request) {
  try {
    const { db, auth } = getFirebaseAdmin();
    const uid = await subscribedCalendarAccount(db, new URL(request.url));
    if (!uid || (await auth.getUser(uid)).disabled)
      return new Response(null, { status: 404, headers });
    const data = await calendarWorkspace(db, uid, false, true);
    return new Response(calendarICS(data.events, siteTeam().id), {
      headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8" },
    });
  } catch (error) {
    const inaccessible =
      (error instanceof PracticeError && error.status === 403) ||
      (error as { code?: string })?.code === "auth/user-not-found";
    return new Response(null, { status: inaccessible ? 404 : 503, headers });
  }
}
