import Link from "next/link";
import { PageHeading } from "@/components/page-heading";
import { Practice } from "@/components/practice";
import { Button } from "@/components/ui/button";
export default function PracticePage() {
  return (
    <div className="space-y-8">
      <PageHeading
        title="Practice"
        description="Build a session of QBReader tossups or bonuses, buzz in, and check your answers."
      />
      <Button asChild variant="outline">
        <Link href="/practice/history">Question History</Link>
      </Button>
      <Practice />
    </div>
  );
}
