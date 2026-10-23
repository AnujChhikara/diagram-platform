import type { CSSProperties } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

type SkeletonProps = { width?: CSSProperties["width"]; height?: CSSProperties["height"]; className?: string };
/** Decorative only; the containing status announces the load once. */
export function Skeleton({ width, height, className = "" }: SkeletonProps) {
  return <span aria-hidden="true" className={`skeleton ${className}`} style={{ width, height }} />;
}

export function LoadingRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return <div className="loading-rows" role="status" aria-busy="true">
    <span className="visually-hidden">{label}</span>
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} width={i % 2 ? "65%" : "85%"} />)}
  </div>;
}

function EditorSkeletonColumns() {
  return <>
    <aside aria-hidden="true"><Skeleton width="65%" height={28} />{[0, 1, 2, 3].map(i => <Skeleton key={i} width="80%" />)}</aside>
    <div aria-hidden="true"><Skeleton width="40%" height={28} />{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} width={`${80 - i * 7}%`} />)}</div>
    <div className="loading-preview" aria-hidden="true"><Skeleton width="70%" height={220} /></div>
  </>;
}
export function EditorLoading() {
  return <div className="loading-editor editor-loading-overlay" role="status" aria-busy="true">
    <span className="visually-hidden">Loading workspace…</span>
    <EditorSkeletonColumns />
  </div>;
}

type PageKind = "page" | "home" | "docs" | "editor" | "account" | "diagrams" | "teams" | "share";
export function PageSkeleton({ kind = "page", label = "Loading page…" }: { kind?: PageKind; label?: string }) {
  if (kind === "editor") return <main id="main" className="loading-editor" aria-busy="true">
    <span className="visually-hidden" role="status">{label}</span>
    <EditorSkeletonColumns />
  </main>;
  return <main id="main" className={`container loading-page loading-${kind} ${kind === "account" ? "account-page" : kind === "diagrams" ? "dashboard" : ""}`} aria-busy="true">
    <span className="visually-hidden" role="status">{label}</span>
    <div className="loading-heading"><Skeleton width={kind === "home" ? "70%" : "min(280px, 70%)"} height={kind === "home" ? 72 : 36} /><Skeleton width="min(380px, 85%)" /></div>
    {kind === "account" ? <>
      <section className="account-panel account-profile" aria-hidden="true"><Skeleton width={56} height={56} className="skeleton-circle" /><div className="loading-profile"><Skeleton width="60%" height={24} /><Skeleton width="80%" /><Skeleton width="45%" /></div></section>
      <section className="account-panel loading-allowance" aria-hidden="true"><Skeleton width="40%" height={24} /><div className="account-allowances">{[0, 1].map(i => <div className="loading-rows" key={i}><Skeleton width="60%" /><Skeleton width="70%" height={32} /><Skeleton height={6} /><Skeleton width="75%" /></div>)}</div><Skeleton width="85%" /></section>
      <section className="account-panel loading-rows" aria-hidden="true"><Skeleton width="40%" height={24} /><Skeleton width="80%" height={64} /><Skeleton width="60%" /></section>
    </> : kind === "diagrams" ? <>
      <Skeleton width="min(420px, 100%)" height={34} />
      <div className="diagram-grid" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <div className="diagram-card" key={i}><Skeleton className="loading-thumbnail" /><div className="card-body"><Skeleton width="75%" /><Skeleton width="50%" /></div></div>)}</div>
    </> : kind === "docs" ? <div className="loading-docs-layout" aria-hidden="true"><div className="loading-rows">{[0, 1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} width="75%" />)}</div><div className="loading-rows"><Skeleton width="85%" /><Skeleton width="65%" /><Skeleton height={320} /></div></div>
    : kind === "teams" ? <div className="loading-teams-layout" aria-hidden="true">{[0, 1].map(i => <div className="loading-panel loading-rows" key={i}><Skeleton width="60%" height={28} /><Skeleton width="90%" /><Skeleton width="70%" /><Skeleton height={180} /></div>)}</div>
    : <div className="loading-rows" aria-hidden="true"><Skeleton width="75%" /><Skeleton width="55%" /><Skeleton height={kind === "home" ? 460 : 360} /></div>}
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
