import { T, msg, useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Toggle, ToggleGroup } from "../ui/toggle-group";

const ARX_URL = import.meta.env.VITE_ARX_URL || "http://127.0.0.1:38773";

// Ids match lib/modules.ts in the ARX repository.
const MODULES = [
  { id: "anatomy", label: msg("Anatomy") },
  { id: "globe", label: msg("Globe") },
  { id: "board", label: msg("Board") },
  { id: "camera", label: msg("Camera") },
  { id: "engineering", label: msg("Engineering") },
  { id: "science", label: msg("Science") },
  { id: "mindlab", label: msg("MindLab") },
];

export function ArxPage() {
  const gt = useGT();
  const m = useMessages();
  const [module, setModule] = useState("anatomy");
  const [attempt, setAttempt] = useState(0);

  return (
    <AppRouteModal label="ARX">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-2">
          <div className="min-w-0 flex-1 overflow-x-auto py-1">
            <ToggleGroup
              aria-label={gt`ARX module`}
              value={[module]}
              onValueChange={(next) => {
                if (next[0]) setModule(next[0]);
              }}
            >
              {MODULES.map((entry) => (
                <Toggle key={entry.id} value={entry.id}>
                  {m(entry.label)}
                </Toggle>
              ))}
            </ToggleGroup>
          </div>
          <AppRouteModalClose />
        </header>
        <ArxFrame key={attempt} module={module} onRetry={() => setAttempt(attempt + 1)} />
      </div>
    </AppRouteModal>
  );
}

function ArxFrame({ module, onRetry }: { readonly module: string; readonly onRetry: () => void }) {
  const [reachable, setReachable] = useState<boolean | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a frame reports no error when the ARX server is down, so ask the server first
  useEffect(() => {
    const abort = new AbortController();
    fetch(ARX_URL, { mode: "no-cors", signal: abort.signal }).then(
      () => setReachable(true),
      () => {
        if (!abort.signal.aborted) setReachable(false);
      },
    );
    return () => abort.abort();
  }, []);

  return reachable ? (
    <iframe
      key={module}
      title="ARX"
      // oxlint-disable-next-line react/iframe-missing-sandbox -- ARX is served from another origin, so it cannot reach this page or lift its own sandbox.
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
      src={`${ARX_URL}/?module=${module}&embed=1`}
      allow="camera; microphone; fullscreen"
      className="min-h-0 w-full flex-1"
    />
  ) : reachable === false ? (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          <T>ARX is not running</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>
            The ARX screens come with the desktop app and take a moment to start the first time.
          </T>
        </EmptyDescription>
      </EmptyHeader>
      <Button onClick={onRetry}>
        <T>Try again</T>
      </Button>
    </Empty>
  ) : null;
}
