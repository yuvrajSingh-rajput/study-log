"use client";

import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useState, type FormEvent } from "react";

function safeNextPath(): string {
  try {
    const next = new URLSearchParams(window.location.search).get("next");
    if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login")) {
      return next;
    }
  } catch {
    // Fall through to the timer.
  }
  return "/";
}

export function LoginForm() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || password.length === 0) return;

    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; ok?: boolean }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? "Could not sign in. Try again.");
        setPending(false);
        return;
      }

      window.location.assign(safeNextPath());
    } catch {
      setError("Could not reach the desk. Check your connection and try again.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8" noValidate>
      <label htmlFor="desk-password" className="text-xs text-muted">
        Desk password
      </label>
      <div className="relative mt-2">
        <input
          id="desk-password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (error) setError(null);
          }}
          disabled={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
          className="h-12 w-full rounded-xl border border-line bg-panel pl-4 pr-12 text-[15px] text-ink outline-none transition-colors placeholder:text-faint focus:border-accent/60 disabled:opacity-60"
          placeholder="Enter your password"
        />
        <button
          type="button"
          onClick={() => setShowPassword((visible) => !visible)}
          aria-label={showPassword ? "Hide password" : "Show password"}
          aria-pressed={showPassword}
          className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-faint transition-colors hover:text-ink"
        >
          {showPassword ? (
            <EyeOff size={16} strokeWidth={1.8} />
          ) : (
            <Eye size={16} strokeWidth={1.8} />
          )}
        </button>
      </div>

      <div aria-live="polite" className="min-h-[44px] pt-2.5">
        {error && (
          <p
            id="login-error"
            role="alert"
            className="animate-fade-in rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger"
          >
            {error}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={pending || password.length === 0}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink transition-[filter,opacity] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {pending ? (
          <LoaderCircle size={16} strokeWidth={2} className="animate-spin" />
        ) : (
          <ArrowRight size={16} strokeWidth={2} />
        )}
        {pending ? "Opening the desk…" : "Unlock the desk"}
      </button>
    </form>
  );
}
