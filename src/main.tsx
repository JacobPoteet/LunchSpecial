import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initDiscord } from "./discord/bootstrap";
import { reportFault, watchForFaults } from "./faults";
import { Boundary } from "./game/Boundary";
import { applyHandoffHarness } from "./game/devHarness";
import { applyShowcase } from "./game/showcase";
import { primeLocale } from "./i18n/store";
import { primeOccasion } from "./occasions/store";
import "./styles/base.css";
import "./styles/game.css";
import "./styles/admin.css";

watchForFaults();

function mount() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Boundary>
        <App />
      </Boundary>
    </StrictMode>,
  );
}

// Complete the Discord Activity handshake before mounting when embedded. On the
// open web this resolves to null synchronously and mounts immediately — the
// Embedded App SDK is never downloaded. See src/discord/bootstrap.ts.
//
// The two seeds alongside it are no-ops on every URL carrying neither
// `?handoff=1` nor `?s=…` (and the harness is a no-op in production
// besides). Both have to run BEFORE the mount, because GamePage reads its round
// in a useState initialiser and a board that is already finished at first
// render opens its check instantly instead of replaying a win nobody watched.
// See src/game/devHarness.ts and src/game/showcase.ts.
//
// The occasion is primed alongside them so the first frame is already in
// costume, and caps its own wait (src/occasions/store.ts): a decoration never
// holds the board up for long. The language is primed the same way, so the
// first frame speaks it (src/i18n/store.ts).
void Promise.all([initDiscord(), applyHandoffHarness(), applyShowcase(), primeOccasion(), primeLocale()])
  // None of these should fail, and none is worth a blank page if one does.
  .catch((error: unknown) => reportFault("boot", error))
  .then(mount);
