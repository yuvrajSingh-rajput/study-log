import Link from "next/link";
import { cn } from "@/lib/cn";

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn("group inline-flex items-center gap-3 rounded-md", className)}
      aria-label="Study Log, timer"
    >
      <span className="relative grid size-8 place-items-center rounded-full border border-line-strong transition-colors duration-200 group-hover:border-accent/60">
        <span className="absolute inset-[5px] rounded-full border border-accent/70 border-r-transparent transition-transform duration-500 group-hover:rotate-45" />
        <span className="size-1.5 rounded-full bg-accent" />
      </span>
      <span className="font-display text-[19px] tracking-[-0.025em] text-ink">Study Log</span>
    </Link>
  );
}
