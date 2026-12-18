"use client";

import { RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-md border-t border-line pt-6">
        <p className="text-[10px] uppercase tracking-[0.24em] text-faint">Something broke</p>
        <h1 className="mt-3 font-display text-3xl tracking-[-0.03em]">
          The desk lamp flickered.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Your sessions are safe. Try loading the page again.
          {error.digest ? ` Reference: ${error.digest}` : ""}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter] hover:brightness-105"
        >
          <RotateCcw size={15} strokeWidth={2} />
          Try again
        </button>
      </div>
    </main>
  );
}
