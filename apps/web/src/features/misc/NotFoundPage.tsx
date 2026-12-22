import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";

export function NotFoundPage() {
  usePageMeta("Page not found · dg");
  return (
    <main id="main" className="w-[min(1200px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] mx-auto min-h-[calc(100svh-var(--header-height))] block">
      <div className="gate-panel w-[min(560px,calc(100%-32px))] mx-auto my-16 p-6 grid gap-3 justify-items-start border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" data-state="not-found">
        <h1 className="gate-title m-0 text-[21px] tracking-[-0.02em]">There is no page here</h1>
        <p className="gate-lead m-0 text-[var(--text-muted)] leading-[1.55]">The address may be mistyped, or the page may have moved.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <AppLink className="btn btn-primary" href="/">
            Go to dg
          </AppLink>
          <AppLink className="btn" href="/editor">
            Open editor
          </AppLink>
        </div>
      </div>
    </main>
  );
}
