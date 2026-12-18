import type { Metadata } from "next";
import { SessionsClient } from "@/app/(app)/sessions/sessions-client";

export const metadata: Metadata = {
  title: "Sessions",
};

export default function SessionsPage() {
  return <SessionsClient />;
}
