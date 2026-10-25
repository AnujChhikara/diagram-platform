import type { CSSProperties } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

type SkeletonProps = { width?: CSSProperties["width"]; height?: CSSProperties["height"]; className?: string };
/** Decorative only; the containing status announces the load once. */
export function Skeleton({ width, height, className = "" }: SkeletonProps) {
  return <span aria-hidden="true" className={`skeleton ${className}`} style={{ width, height }} />;
}

export function LoadingRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return <div className="loading-rows grid content-start gap-4 min-w-0" role="status" aria-busy="true">
    <span className="visually-hidden">{label}</span>
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} width={i % 2 ? "65%" : "85%"} />)}
  </div>;
}

function EditorSkeletonColumns() {
  return <>
    <aside className="grid content-start gap-5 min-w-0 p-5 border-r border-[var(--border)] max-[760px]:hidden" aria-hidden="true"><Skeleton width="65%" height={28} />{[0, 1, 2, 3].map(i => <Skeleton key={i} width="80%" />)}</aside>
    <div className="grid content-start gap-5 min-w-0 p-5 border-r border-[var(--border)]" aria-hidden="true"><Skeleton width="40%" height={28} />{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} width={`${80 - i * 7}%`} />)}</div>
    <div className="loading-preview grid content-center justify-items-center gap-5 min-w-0 p-5 border-r border-[var(--border)]" aria-hidden="true"><Skeleton width="70%" height={220} /></div>
  </>;
}
export function EditorLoading() {
  return <div className="loading-editor editor-loading-overlay absolute inset-0 h-full z-1 grid grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)] bg-[var(--bg)] max-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" role="status" aria-busy="true">
    <span className="visually-hidden">Loading workspace…</span>
    <EditorSkeletonColumns />
  </div>;
}

type PageKind = "page" | "home" | "docs" | "editor" | "account" | "diagrams" | "teams" | "share";
export function PageSkeleton({ kind = "page", label = "Loading page…" }: { kind?: PageKind; label?: string }) {
  if (kind === "editor") return <main id="main" className="loading-editor h-[calc(100dvh-var(--header-height))] grid grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)] max-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-[760px]:[&>aside]:hidden" aria-busy="true">
    <span className="visually-hidden" role="status">{label}</span>
    <EditorSkeletonColumns />
  </main>;
  const isDiagrams = kind === "diagrams";
  const mainClass = isDiagrams
    ? "w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] mx-auto min-h-[calc(100svh-var(--header-height))] pt-10 md:pt-16 pb-16 loading-page loading-diagrams dashboard"
    : `w-[min(1200px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)] mx-auto min-h-[calc(100svh-var(--header-height))] py-12 pb-24 max-[760px]:py-7 max-[760px]:pb-16 loading-page loading-${kind} ${kind === "account" ? "account-page" : ""} ${kind === "home" ? "pt-[100px]" : ""}`;

  return <main id="main" className={mainClass} aria-busy="true">
    <span className="visually-hidden" role="status">{label}</span>
    <div className={`loading-heading grid gap-3.5 mb-7 ${kind === "home" ? "justify-items-center gap-7" : ""}`}><Skeleton width={kind === "home" ? "70%" : "min(280px, 70%)"} height={kind === "home" ? 72 : 36} /><Skeleton width="min(380px, 85%)" /></div>
    {kind === "account" ? <>
      <section className="account-panel account-profile" aria-hidden="true"><Skeleton width={56} height={56} className="skeleton-circle" /><div className="loading-profile flex-1 grid gap-3 min-w-0"><Skeleton width="60%" height={24} /><Skeleton width="80%" /><Skeleton width="45%" /></div></section>
      <section className="account-panel loading-allowance grid gap-[26px]" aria-hidden="true"><Skeleton width="40%" height={24} /><div className="account-allowances">{[0, 1].map(i => <div className="loading-rows grid content-start gap-4 min-w-0" key={i}><Skeleton width="60%" /><Skeleton width="70%" height={32} /><Skeleton height={6} /><Skeleton width="75%" /></div>)}</div><Skeleton width="85%" /></section>
      <section className="account-panel loading-rows grid content-start gap-4 min-w-0" aria-hidden="true"><Skeleton width="40%" height={24} /><Skeleton width="80%" height={64} /><Skeleton width="60%" /></section>
    </> : kind === "diagrams" ? <div className="grid gap-8" aria-hidden="true">
      <Skeleton height={44} className="w-full rounded-lg" />
      <div className="grid grid-cols-1 min-[900px]:grid-cols-[minmax(0,1fr)_300px] gap-8 items-start">
        <div className="grid gap-4">
          {[0, 1, 2].map(i => <Skeleton key={i} height={100} className="w-full rounded-xl" />)}
        </div>
        <aside className="max-[899px]:hidden">
          <Skeleton height={240} className="w-full rounded-xl" />
        </aside>
      </div>
    </div> : kind === "docs" ? <div className="loading-docs-layout grid grid-cols-[220px_minmax(0,1fr)] gap-12 max-[760px]:grid-cols-[minmax(0,1fr)]" aria-hidden="true"><div className="loading-rows grid content-start gap-4 min-w-0 max-[760px]:hidden">{[0, 1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} width="75%" />)}</div><div className="loading-rows grid content-start gap-4 min-w-0"><Skeleton width="85%" /><Skeleton width="65%" /><Skeleton height={320} /></div></div>
    : kind === "teams" ? <div className="loading-teams-layout grid grid-cols-[280px_minmax(0,1fr)] gap-6 max-[760px]:grid-cols-[minmax(0,1fr)]" aria-hidden="true">{[0, 1].map(i => <div className="loading-panel loading-rows border border-[var(--border)] rounded-[var(--radius-lg)] p-6 grid content-start gap-4 min-w-0" key={i}><Skeleton width="60%" height={28} /><Skeleton width="90%" /><Skeleton width="70%" /><Skeleton height={180} /></div>)}</div>
    : <div className="loading-rows grid content-start gap-4 min-w-0" aria-hidden="true"><Skeleton width="75%" /><Skeleton width="55%" /><Skeleton height={kind === "home" ? 460 : 360} /></div>}
  </main>;
}
function RoutedSkeleton() {
  const { pathname } = useLocation();
  const kind: PageKind = pathname === "/" ? "home" : pathname.startsWith("/s/") ? "share" : ({ "/account": "account", "/diagrams": "diagrams", "/editor": "editor", "/teams": "teams", "/docs": "docs" } as const)[pathname] ?? "page";
  return <PageSkeleton kind={kind} />;
}
export function RouteSkeleton() {
  return useInRouterContext() ? <RoutedSkeleton /> : <PageSkeleton />;
}
