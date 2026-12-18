export default function AppLoading() {
  return (
    <div className="grid animate-pulse gap-10 lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-12">
      <div className="flex min-h-[600px] flex-col lg:min-h-[calc(100dvh-5rem)] lg:pr-10">
        <div className="flex items-start justify-between">
          <div>
            <div className="h-2.5 w-16 rounded-full bg-line" />
            <div className="mt-3 h-4 w-44 rounded-full bg-line" />
          </div>
          <div className="h-2.5 w-24 rounded-full bg-line" />
        </div>

        <div className="timer-stage flex flex-1 flex-col items-center justify-center">
          <div className="h-7 w-56 rounded-full bg-line" />
          <div className="timer-ring aspect-square rounded-full border border-line" />
          <div className="h-4 w-40 rounded-full bg-line" />
          <div className="h-12 w-44 rounded-full bg-line" />
        </div>
      </div>

      <div className="rounded-[26px] border border-line bg-panel p-5 sm:p-6">
        <div className="h-2.5 w-14 rounded-full bg-line" />
        <div className="mt-4 h-9 w-32 rounded-full bg-line" />
        <div className="mt-3 h-3 w-40 rounded-full bg-line" />
        <div className="mt-8 space-y-4 border-t border-line pt-6">
          <div className="h-3 w-24 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
          <div className="h-8 rounded-full bg-line" />
        </div>
        <div className="mt-8 border-t border-line pt-6">
          <div className="h-24 rounded-lg bg-line" />
        </div>
      </div>
    </div>
  );
}
