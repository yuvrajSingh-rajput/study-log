"use client";

import { Check, Download, Smartphone } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

type InstallOutcome = "accepted" | "dismissed";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: InstallOutcome; platform: string }>;
  prompt(): Promise<void>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

function notifyPrompt() {
  for (const listener of promptListeners) listener();
}

function subscribePrompt(listener: () => void) {
  promptListeners.add(listener);
  return () => promptListeners.delete(listener);
}

function getPromptSnapshot() {
  return deferredPrompt;
}

function subscribeStandalone(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", listener);
  window.addEventListener("appinstalled", listener);
  return () => {
    media.removeEventListener("change", listener);
    window.removeEventListener("appinstalled", listener);
  };
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true
  );
}

function subscribeNoop() {
  return () => {};
}

function getIosSnapshot(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

const getFalse = () => false;
const getNull = () => null;

/**
 * Registers the service worker and captures `beforeinstallprompt` at the root
 * so Settings (or any page) can trigger the native install dialog later.
 */
export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      notifyPrompt();
    };

    const onAppInstalled = () => {
      deferredPrompt = null;
      notifyPrompt();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}

export function InstallAppSection() {
  const promptEvent = useSyncExternalStore(subscribePrompt, getPromptSnapshot, getNull);
  const standalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    getFalse,
  );
  const isIos = useSyncExternalStore(subscribeNoop, getIosSnapshot, getFalse);
  const [installing, setInstalling] = useState(false);
  const [installedNow, setInstalledNow] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const isInstalled = standalone || installedNow;

  async function handleInstall() {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    setStatusNote(null);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        deferredPrompt = null;
        notifyPrompt();
        setInstalledNow(true);
        setStatusNote("Study Log has been added to your device.");
      } else {
        setStatusNote("Install cancelled. You can install anytime from here or your browser menu.");
      }
    } catch {
      setStatusNote("Use your browser menu to add Study Log to your home screen.");
    } finally {
      setInstalling(false);
    }
  }

  return (
    <section className="mt-10 border-t border-line pt-6" aria-labelledby="install-heading">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="install-heading" className="text-sm text-ink">
          Install app
        </h2>
        <span className="text-[10px] uppercase tracking-[0.18em] text-faint">
          {isInstalled ? "Installed" : "Phone & desktop"}
        </span>
      </div>

      {isInstalled ? (
        <p className="mt-2 flex items-center gap-2 text-xs leading-5 text-muted">
          <Check size={14} strokeWidth={2} className="shrink-0 text-success" aria-hidden="true" />
          <span>Running as an installed app on this device.</span>
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-xl text-xs leading-5 text-muted">
            Add Study Log to your home screen so it opens full-screen without browser bars
            and stays one tap away.
          </p>

          {promptEvent ? (
            <button
              type="button"
              onClick={() => void handleInstall()}
              disabled={installing}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-xs font-medium text-accent-ink transition-[filter] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
            >
              <Download size={14} strokeWidth={1.9} aria-hidden="true" />
              {installing ? "Opening prompt…" : "Install Study Log"}
            </button>
          ) : (
            <div className="mt-4 rounded-2xl border border-line bg-panel px-4 py-3.5 text-xs leading-5 text-muted">
              <p className="flex items-center gap-2 text-ink">
                <Smartphone size={14} strokeWidth={1.8} className="text-accent-text" aria-hidden="true" />
                <span>{isIos ? "On iPhone & iPad (Safari)" : "From your mobile browser"}</span>
              </p>
              {isIos ? (
                <p className="mt-1.5 text-muted">
                  Tap the <span className="text-ink">Share</span> button at the bottom of
                  Safari, then choose <span className="text-ink">Add to Home Screen</span>.
                </p>
              ) : (
                <p className="mt-1.5 text-muted">
                  Open Chrome&apos;s menu (<span className="text-ink">⋮</span>) and tap{" "}
                  <span className="text-ink">Install app</span> or{" "}
                  <span className="text-ink">Add to Home screen</span>.
                </p>
              )}
            </div>
          )}

          {statusNote && (
            <p role="status" className="mt-3 text-xs leading-5 text-muted">
              {statusNote}
            </p>
          )}
        </>
      )}
    </section>
  );
}
