import type { Metadata } from "next";
import { TimerStudio } from "@/components/timer/timer-studio";

export const metadata: Metadata = {
  title: "Timer",
};

export default function TimerPage() {
  return <TimerStudio />;
}
