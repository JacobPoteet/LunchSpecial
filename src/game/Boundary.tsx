import { Component, type ReactNode } from "react";
import { reportFault } from "../faults";
import { useT } from "../i18n/store";
import { Icon } from "./Icon";

/** The sign over a page that stopped working. React has already taken the board down. */
function CrashSign() {
  const t = useT();
  return (
    <main className="crash">
      <div className="menu-card">
        <div className="closed" role="alert">
          <h1 className="closed__sign">{t.crash.sign}</h1>
          <p className="closed__body">{t.crash.body}</p>
          <button className="replay-btn" onClick={() => window.location.reload()}>
            <Icon name="bell" /> {t.crash.reload}
          </button>
        </div>
      </div>
    </main>
  );
}

/** Without one of these, a single component that throws leaves a blank page. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    reportFault("crash", error);
  }

  override render(): ReactNode {
    return this.state.failed ? <CrashSign /> : this.props.children;
  }
}
