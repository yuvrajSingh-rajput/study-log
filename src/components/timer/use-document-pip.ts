"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

function documentPipSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.documentPictureInPicture?.requestWindow === "function"
  );
}

function copyDocumentStyles(target: Window) {
  const targetDocument = target.document;

  targetDocument.documentElement.className = document.documentElement.className;
  targetDocument.title = "Study Log timer";

  for (const node of Array.from(
    document.querySelectorAll('link[rel="stylesheet"], style'),
  )) {
    if (node instanceof HTMLLinkElement) {
      const link = targetDocument.createElement("link");
      link.rel = "stylesheet";
      link.href = node.href;
      targetDocument.head.appendChild(link);
    } else {
      targetDocument.head.appendChild(node.cloneNode(true));
    }
  }

  const base = targetDocument.createElement("style");
  base.textContent = `
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font-inter), ui-sans-serif, system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    body > div {
      width: 100%;
      height: 100%;
    }
    *, *::before, *::after { box-sizing: border-box; }
  `;
  targetDocument.head.appendChild(base);
}

/**
 * Document Picture-in-Picture for the floating desktop timer.
 * `openPip` must be called synchronously from a click/keydown handler because
 * browsers only allow `requestWindow()` during a user gesture.
 */
export function useDocumentPip() {
  const supported = useSyncExternalStore(
    subscribeNoop,
    documentPipSupported,
    () => false,
  );
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const pipRef = useRef<Window | null>(null);
  const pendingRef = useRef<Promise<Window | null> | null>(null);
  const observerRef = useRef<MutationObserver | null>(null);

  const openPip = useCallback((): Promise<Window | null> => {
    if (typeof window === "undefined" || !documentPipSupported()) {
      return Promise.resolve(null);
    }

    const existing = pipRef.current;
    if (existing && !existing.closed) {
      existing.focus();
      return Promise.resolve(existing);
    }

    if (pendingRef.current) return pendingRef.current;

    // This call happens synchronously inside the user gesture.
    const request = window.documentPictureInPicture!.requestWindow({
      width: 280,
      height: 120,
    });

    const pending = request
      .then((opened) => {
        observerRef.current?.disconnect();
        copyDocumentStyles(opened);

        const observer = new MutationObserver(() => {
          opened.document.documentElement.className =
            document.documentElement.className;
        });
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
        observerRef.current = observer;

        pipRef.current = opened;
        setPipWindow(opened);

        opened.addEventListener(
          "pagehide",
          () => {
            observer.disconnect();
            if (observerRef.current === observer) observerRef.current = null;
            if (pipRef.current === opened) {
              pipRef.current = null;
              setPipWindow(null);
            }
          },
          { once: true },
        );

        return opened;
      })
      .catch((error: unknown) => {
        console.warn("Floating timer window could not open.", error);
        return null;
      })
      .finally(() => {
        pendingRef.current = null;
      });

    pendingRef.current = pending;
    return pending;
  }, []);

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      const opened = pipRef.current;
      pipRef.current = null;
      if (opened && !opened.closed) opened.close();
    };
  }, []);

  return { supported, pipWindow, openPip };
}
