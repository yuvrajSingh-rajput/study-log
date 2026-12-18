import type { Metadata } from "next";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { LoginForm } from "@/app/login/login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden px-5 py-12">
      <div className="absolute right-4 top-4">
        <ThemeToggle compact />
      </div>

      <div className="animate-rise w-full max-w-[390px]">
        <div className="flex flex-col items-center text-center">
          <div className="relative grid size-14 place-items-center rounded-full border border-line-strong">
            <span className="absolute inset-[7px] rounded-full border border-accent/70 border-r-transparent" />
            <span className="size-2 rounded-full bg-accent" />
          </div>
          <p className="mt-6 text-[10px] uppercase tracking-[0.26em] text-faint">
            Study Log · private desk
          </p>
          <h1 className="mt-3 font-display text-[clamp(2.2rem,7vw,3rem)] leading-[1.04] tracking-[-0.045em] text-balance">
            Back to the quiet.
          </h1>
          <p className="mt-3 max-w-[300px] text-sm leading-6 text-muted">
            One password opens your timer, sessions and reports.
          </p>
        </div>

        <LoginForm />

        <p className="mt-8 text-center text-[11px] leading-5 text-faint">
          Your hours stay on this desk.
          <br />
          One report each evening at 21:30 IST.
        </p>
      </div>
    </div>
  );
}
