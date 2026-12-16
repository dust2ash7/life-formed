import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [App, setApp] = useState<ComponentType | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    import("@/components/creek-app")
      .then((m) => {
        if (on) setApp(() => m.CreekApp);
      })
      .catch((e: unknown) => {
        if (on) setErr(e instanceof Error ? e.message : "Could not open the draft.");
      });
    return () => {
      on = false;
    };
  }, []);

  if (err) {
    return (
      <main className="grid h-dvh place-items-center bg-paper px-6 text-center text-ink">
        <p>{err}</p>
      </main>
    );
  }
  if (!App) {
    return (
      <main className="grid h-dvh place-items-center bg-paper px-6 text-center text-ink">
        <div>
          <p className="font-display text-3xl">Creek Trail</p>
          <p className="mt-2 text-moss">Opening the ravine draft</p>
        </div>
      </main>
    );
  }
  return <App />;
}
