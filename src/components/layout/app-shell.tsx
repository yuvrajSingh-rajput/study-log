"use client";

import {
  LayoutDashboard,
  ListChecks,
  Mail,
  Settings,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Wordmark } from "@/components/layout/wordmark";

const navigation = [
  { href: "/", label: "Timer", shortLabel: "Timer", icon: Timer },
  { href: "/dashboard", label: "Dashboard", shortLabel: "Stats", icon: LayoutDashboard },
  { href: "/sessions", label: "Sessions", shortLabel: "Log", icon: ListChecks },
  { href: "/reports", label: "Reports", shortLabel: "Reports", icon: Mail },
  { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({
  mobile = false,
  pathname,
}: {
  mobile?: boolean;
  pathname: string | null;
}) {
  return (
    <>
      {navigation.map((item) => {
        const active = pathname !== null && isActive(pathname, item.href);
        const Icon = item.icon;

        if (mobile) {
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1 py-2 text-[10px] transition-colors",
                  active ? "text-accent-text" : "text-faint hover:text-ink",
                )}
              >
                <Icon size={18} strokeWidth={active ? 2.1 : 1.7} />
                <span>{item.shortLabel}</span>
              </Link>
            </li>
          );
        }

        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-200",
                active
                  ? "bg-accent-soft text-accent-text"
                  : "text-muted hover:bg-panel hover:text-ink",
              )}
            >
              <Icon
                size={17}
                strokeWidth={active ? 2.1 : 1.7}
                className={active ? "text-accent-text" : "text-faint group-hover:text-muted"}
              />
              <span>{item.label}</span>
              <span
                className={cn(
                  "ml-auto size-1 rounded-full bg-accent transition-opacity duration-200",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
            </Link>
          </li>
        );
      })}
    </>
  );
}

function NavItems({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  return <NavLinks mobile={mobile} pathname={pathname} />;
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:text-accent-ink"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[232px] flex-col border-r border-line bg-bg-raised lg:flex">
        <div className="px-6 pb-10 pt-7">
          <Wordmark />
          <p className="mt-2 pl-11 text-[11px] leading-4 text-faint">
            A quiet place to
            <br />
            count the hours.
          </p>
        </div>

        <nav aria-label="Primary" className="flex-1 px-3">
          <ul className="space-y-1">
            <Suspense fallback={<NavLinks pathname={null} />}>
              <NavItems />
            </Suspense>
          </ul>
        </nav>

        <div className="border-t border-line px-6 py-5">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-faint">
            <span className="size-1.5 rounded-full bg-accent" />
            Daily report
          </div>
          <p className="mt-1.5 text-sm text-muted">21:30 IST · inbox</p>
          <div className="mt-5">
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <div className="lg:pl-[232px]">
        <header className="safe-top sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg px-4 py-3 lg:hidden">
          <Wordmark />
          <ThemeToggle compact />
        </header>

        <main id="main" className="mx-auto w-full max-w-[1180px] px-4 pb-32 pt-6 sm:px-6 lg:px-10 lg:pb-16 lg:pt-10">
          {children}
        </main>
      </div>

      <nav
        aria-label="Primary"
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel lg:hidden"
      >
        <ul className="grid h-[60px] grid-cols-5">
          <Suspense fallback={<NavLinks mobile pathname={null} />}>
            <NavItems mobile />
          </Suspense>
        </ul>
      </nav>
    </div>
  );
}
