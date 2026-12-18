"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/cn";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  function toggleTheme() {
    const isLight = document.documentElement.classList.toggle("light");

    try {
      localStorage.setItem("studylog-theme", isLight ? "light" : "dark");
    } catch {
      // Private browsing can reject storage. The class still changes for this visit.
    }
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle light or night theme"
      title="Toggle light or night theme"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-line text-xs text-muted transition-colors duration-200 hover:border-line-strong hover:text-ink",
        compact ? "size-9 justify-center p-0" : "px-3 py-1.5",
      )}
    >
      <Sun size={15} strokeWidth={1.8} className="theme-dark-only" />
      <Moon size={15} strokeWidth={1.8} className="theme-light-only" />
      {!compact && (
        <>
          <span className="theme-dark-only">Light desk</span>
          <span className="theme-light-only">Night desk</span>
        </>
      )}
    </button>
  );
}
