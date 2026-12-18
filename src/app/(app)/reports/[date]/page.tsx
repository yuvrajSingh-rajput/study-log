import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportDetailClient } from "./report-detail-client";

export const metadata: Metadata = {
  title: "Daily report",
};

async function ReportDateContent({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  return <ReportDetailClient reportDate={date} />;
}

export default function ReportDatePage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl animate-pulse pb-8 pt-2 lg:pt-4">
          <div className="h-3 w-24 rounded-full bg-line" />
          <div className="mt-6 h-10 w-64 rounded-full bg-line" />
          <div className="mt-8 h-40 rounded-2xl bg-panel" />
        </div>
      }
    >
      <ReportDateContent params={params} />
    </Suspense>
  );
}
