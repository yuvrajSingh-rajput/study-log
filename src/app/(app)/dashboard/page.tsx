import type { Metadata } from "next";
import { DashboardClient } from "@/app/(app)/dashboard/dashboard-client";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return <DashboardClient />;
}
