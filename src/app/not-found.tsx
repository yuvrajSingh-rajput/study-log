import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-md border-t border-line pt-6">
        <p className="text-[10px] uppercase tracking-[0.24em] text-faint">404</p>
        <h1 className="mt-3 font-display text-3xl tracking-[-0.03em]">
          This page is not on the desk.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          The timer is still where you left it.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-ink"
        >
          Back to the timer
        </Link>
      </div>
    </main>
  );
}
