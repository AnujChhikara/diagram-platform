import { Component, type ErrorInfo, type ReactNode } from "react";

/** Keep a failed lazy chunk or page from taking down the shared navigation. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, _info: ErrorInfo) { console.error("Page could not load", error); }
  render() {
    if (this.state.failed) return (
      <main id="main" className="gate-panel w-[min(560px,calc(100%-32px))] mx-auto my-16 p-7 grid gap-3 justify-items-start border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" role="alert">
        <h1>This page could not load</h1>
        <p>Reload to get the latest version, or use the navigation to open another page.</p>
        <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>Reload page</button>
      </main>
    );
    return this.props.children;
  }
}
