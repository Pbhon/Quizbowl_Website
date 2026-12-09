import Link from "next/link";
import { ArrowRight, CalendarDays, Layers, Timer } from "lucide-react";
import { WorkspaceAction } from "@/components/workspace-action";

const teamLinks = [
  {
    href: "/decks",
    title: "Study decks",
    description: "Build and review flashcard decks.",
    icon: Layers,
  },
  {
    href: "/calendar",
    title: "Team calendar",
    description: "See practices and tournaments.",
    icon: CalendarDays,
  },
];

export default function Home() {
  return (
    <section
      aria-labelledby="home-heading"
      className="home-workspace grid gap-4 border border-rule p-4 sm:p-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"
    >
      <div className="self-center px-2 py-6 sm:px-6 lg:py-12">
        <p className="badge bg-highlight-soft">Team workspace</p>
        <h1
          id="home-heading"
          className="mt-5 max-w-[12ch] text-[clamp(2.75rem,6vw,4.25rem)] leading-[0.97] font-extrabold tracking-[-0.055em]"
        >
          Curiosity is a team sport.
        </h1>
        <p className="mt-5 max-w-sm leading-7 text-muted-foreground">
          Practice tossups and bonuses, study your flashcards, and prepare for
          the next tournament with your quizbowl team.
        </p>
        <WorkspaceAction />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Link
          href="/practice"
          aria-labelledby="home-practice-link"
          className="home-grid grid min-h-60 grid-rows-[auto_1fr_auto] gap-5 border border-rule p-4 transition-colors hover:bg-highlight-soft sm:min-h-88 lg:min-h-104"
        >
          <span className="badge justify-self-start bg-background">
            Tossups &amp; bonuses
          </span>
          <span className="flex flex-col items-center justify-center gap-3">
            <span className="grid size-18 place-items-center border border-rule bg-background">
              <Timer size={38} strokeWidth={1.6} aria-hidden />
            </span>
            <span className="text-3xl font-extrabold tracking-tight">
              Practice
            </span>
          </span>
          <span className="flex items-center justify-between gap-3 border-t border-rule pt-3 text-sm font-semibold">
            <span id="home-practice-link">Explore practice</span>
            <ArrowRight size={17} aria-hidden />
          </span>
        </Link>
        <div className="grid gap-3">
          {teamLinks.map(({ href, title, description, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex flex-col gap-3 border border-rule px-4 py-4 transition-colors hover:bg-highlight-soft sm:p-5"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="grid size-9 place-items-center border border-rule bg-background">
                  <Icon size={18} aria-hidden />
                </span>
                <ArrowRight size={17} aria-hidden />
              </span>
              <span className="mt-auto">
                <span className="block text-xl leading-tight font-bold tracking-tight">
                  {title}
                </span>
                <span className="mt-1 block text-sm leading-5 text-muted-foreground">
                  {description}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
