"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  CalendarDays,
  ConciergeBell,
  History,
  LayoutDashboard,
  Layers,
  Menu,
  Settings,
  Users,
  UserRound,
  X,
} from "lucide-react";
import { useState } from "react";
import { useAuth } from "./auth-provider";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";

import { teamName } from "@/lib/team";

const workspaceLinks = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/practice", label: "Practice", icon: BookOpen },
  { href: "/decks", label: "Study decks", icon: Layers },
  { href: "/calendar", label: "Team calendar", icon: CalendarDays },
];
export function Navigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const { user, profile, access, loading, logout } = useAuth();
  const links = [
    ...workspaceLinks,
    ...(user
      ? [
          { href: "/dashboard", label: "My dashboard", icon: LayoutDashboard },
          { href: "/history", label: "Question history", icon: History },
          { href: "/assignments", label: "Assignments", icon: BookOpen },
          { href: "/profile", label: "Profile", icon: UserRound },
          { href: "/settings", label: "Settings", icon: Settings },
          ...(access.role !== "student"
            ? [
                { href: "/team", label: "Team dashboard", icon: Users },
                {
                  href: "/teacher-decks",
                  label: "Teacher decks",
                  icon: Layers,
                },
              ]
            : []),
        ]
      : []),
  ];
  return (
    <header className="border-b border-rule bg-background">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center border border-rule bg-action text-action-foreground shadow-[2px_2px_0_var(--rule)]">
            <ConciergeBell aria-hidden size={22} strokeWidth={2.25} />
          </span>
          <span className="text-xl font-black tracking-[-0.04em]">
            QuizBowl
          </span>
          {teamName && (
            <span className="ml-1 hidden border-l pl-3 text-sm text-muted-foreground lg:inline">
              {teamName}
            </span>
          )}
        </Link>
        <div className="flex items-center gap-2">
          {loading ? (
            <span role="status" className="text-xs text-muted-foreground">
              Checking session…
            </span>
          ) : user ? (
            <>
              <Link
                href="/profile"
                className="hidden max-w-48 truncate text-sm text-muted-foreground sm:block"
                title={user.email || undefined}
              >
                {profile?.displayName || user.displayName || user.email}
              </Link>
              <Button
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(false);
                  try {
                    await logout();
                    setOpen(false);
                  } catch {
                    setError(true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Signing out…" : "Sign out"}
              </Button>
            </>
          ) : (
            <Button asChild variant="outline">
              <Link href="/login">Sign in</Link>
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            className="md:hidden"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="primary-navigation"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="mx-auto max-w-7xl px-5 pb-3 text-sm text-destructive"
        >
          Sign out failed. Please try again.
        </p>
      )}
      <div className={cn("border-t md:block", !open && "hidden")}>
        <nav
          id="primary-navigation"
          aria-label="Main navigation"
          className="mx-auto flex max-w-7xl flex-col gap-x-3 px-5 sm:px-8 md:flex-row md:overflow-x-auto"
        >
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              aria-current={pathname === href ? "page" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 border-transparent py-2.5 text-sm whitespace-nowrap transition-colors hover:text-highlight focus-visible:-outline-offset-2 md:py-2",
                pathname === href
                  ? "border-highlight font-bold text-highlight"
                  : "font-medium text-muted-foreground",
              )}
            >
              <Icon size={15} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
