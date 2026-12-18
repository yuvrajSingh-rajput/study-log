"use client";

import { FlaskConical, LoaderCircle } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { formatClock } from "@/lib/format";

const subscribeNoop = () => () => {};

function videoPipSupported(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  return (
    document.pictureInPictureEnabled === true &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function" &&
    typeof HTMLVideoElement !== "undefined" &&
    typeof HTMLVideoElement.prototype.requestPictureInPicture === "function"
  );
}

type MobilePipButtonProps = {
  /** Show the experimental button (active session on a phone-sized viewport). */
  enabled: boolean;
  subjectName: string;
  subjectColor: string;
  status: "running" | "paused";
  elapsedMs: number;
};

/**
 * EXPERIMENT: draws the timer onto a canvas and floats it as a video PiP.
 * Kept isolated so it can be removed cleanly if phones freeze it in the
 * background. Only rendered when Document PiP is unavailable.
 */
export function MobilePipButton({
  enabled,
  subjectName,
  subjectColor,
  status,
  elapsedMs,
}: MobilePipButtonProps) {
  const supported = useSyncExternalStore(subscribeNoop, videoPipSupported, () => false);
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);
  const latestRef = useRef({ subjectName, subjectColor, status, elapsedMs });
  const activeRef = useRef(false);

  useEffect(() => {
    latestRef.current = { subjectName, subjectColor, status, elapsedMs };
  }, [subjectName, subjectColor, status, elapsedMs]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const styles = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback;

    const bg = read("--bg", "#0F1626");
    const ink = read("--ink", "#E8EDF7");
    const muted = read("--muted", "#94A1B8");
    const faint = read("--faint", "#6D7A91");
    const accent = read("--accent", "#F5C451");
    const data = latestRef.current;
    const width = canvas.width;
    const height = canvas.height;

    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);

    context.fillStyle = data.subjectColor;
    context.beginPath();
    context.arc(28, 34, 5, 0, Math.PI * 2);
    context.fill();

    context.textBaseline = "middle";
    context.textAlign = "left";
    context.fillStyle = ink;
    context.font = "500 15px Inter, system-ui, sans-serif";
    const shortName =
      data.subjectName.length > 20
        ? `${data.subjectName.slice(0, 19)}…`
        : data.subjectName;
    context.fillText(shortName, 42, 35);

    context.textAlign = "right";
    context.fillStyle = data.status === "running" ? accent : muted;
    context.font = "600 11px Inter, system-ui, sans-serif";
    context.fillText(data.status === "running" ? "STUDYING" : "PAUSED", width - 24, 35);

    context.textAlign = "left";
    context.fillStyle = ink;
    context.font = '600 56px "Bricolage Grotesque", Georgia, serif';
    context.fillText(formatClock(data.elapsedMs), 22, 108);

    context.fillStyle = faint;
    context.font = "500 11px Inter, system-ui, sans-serif";
    context.fillText("Study Log", 24, 162);

    context.fillStyle = accent;
    context.fillRect(width - 66, 160, 42, 2);
  }, []);

  const stopLoop = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    stopLoop();
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
      if (document.pictureInPictureElement === video) {
        void document.exitPictureInPicture().catch(() => {});
      }
    }
  }, [stopLoop]);

  // Clean up if the session ends or the page goes away.
  useEffect(() => {
    if (activeRef.current) activeRef.current = active;
    if (!enabled && active) {
      const video = videoRef.current;
      if (video && document.pictureInPictureElement === video) {
        void document.exitPictureInPicture().catch(() => {});
      }
    }
  }, [enabled, active]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    function handleLeave() {
      activeRef.current = false;
      setActive(false);
      stopLoop();
      const stream = streamRef.current;
      streamRef.current = null;
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
      video!.pause();
      video!.srcObject = null;
    }

    video.addEventListener("leavepictureinpicture", handleLeave);
    return () => {
      video.removeEventListener("leavepictureinpicture", handleLeave);
      stopStream();
    };
  }, [stopLoop, stopStream]);

  async function enterPip() {
    if (pending || active || !supported) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    setPending(true);
    setError(null);

    try {
      drawFrame();
      const stream = canvas.captureStream(8);
      streamRef.current = stream;
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await video.requestPictureInPicture();
      activeRef.current = true;
      setActive(true);
      intervalRef.current = window.setInterval(drawFrame, 500);
    } catch (err) {
      console.warn("Video PiP experiment could not start.", err);
      stopStream();
      setActive(false);
      activeRef.current = false;
      setError("Video float was blocked here. Timer keeps running above.");
    } finally {
      setPending(false);
    }
  }

  if (!enabled || !supported) return null;

  return (
    <div className="relative inline-flex flex-col items-center">
      <button
        type="button"
        onClick={() => void enterPip()}
        disabled={pending || active}
        title="Experimental: float the timer as a small video"
        className="inline-flex h-12 items-center justify-center gap-1.5 rounded-full border border-dashed border-line-strong px-4 text-xs text-muted transition-colors duration-200 hover:border-accent/60 hover:text-ink disabled:opacity-60"
      >
        {pending ? (
          <LoaderCircle size={13} className="animate-spin" />
        ) : (
          <FlaskConical size={13} strokeWidth={1.9} />
        )}
        {active ? "Floating" : "Float video"}
      </button>
      {error && (
        <p
          role="alert"
          className="absolute top-full z-20 mt-2 w-56 rounded-lg border border-danger/30 bg-panel px-2.5 py-1.5 text-center text-[10px] leading-4 text-danger shadow-[var(--shadow)]"
        >
          {error}
        </p>
      )}
      <canvas ref={canvasRef} width={320} height={180} className="hidden" aria-hidden="true" />
      <video
        ref={videoRef}
        muted
        playsInline
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 size-px opacity-0"
      />
    </div>
  );
}
