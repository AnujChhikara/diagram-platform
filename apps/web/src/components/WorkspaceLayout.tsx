import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSessionState } from "../app/session.ts";
import { keys } from "../app/keys.ts";
import { paths } from "../app/paths.ts";
import { listTeams } from "../shared/cloud.ts";
import { readStorage, writeStorage } from "../shared/ui.ts";
import { AccountSlot, ThemeToggle } from "./AccountSlot.tsx";
import { AppLink } from "./AppLink.tsx";
import { RouteSkeleton } from "./Loading.tsx";

const SPACE_KEY = "dg:space";

function useWorkspaceTeams() {
  const session = useSessionState();
  const userId = session.status === "signed-in" ? session.user.id : undefined;
  return useQuery({
    queryKey: userId ? keys.private.teams(userId) : (["private", "anonymous", "teams"] as const),
    queryFn: ({ signal }) => listTeams(signal),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => {
    if (typeof window.matchMedia === "function") return window.matchMedia("(max-width: 768px)").matches;
    return window.innerWidth <= 768;
  });
  useEffect(() => {
    if (typeof window.matchMedia === "function") {
      const media = window.matchMedia("(max-width: 768px)");
      const changed = (event: MediaQueryListEvent) => setMobile(event.matches);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    }
    const onResize = () => setMobile(window.innerWidth <= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return mobile;
}

export function WorkspaceLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const session = useSessionState();
  const teams = useWorkspaceTeams();
  const isMobile = useIsMobile();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const requestedSpace = params.get("space") ?? readStorage<string>(SPACE_KEY, "");
  const currentTeam = teams.data?.find((team) => team.space === requestedSpace);
  const space = currentTeam?.space ?? "";
  const isViewer = teams.isSuccess && currentTeam?.role === "viewer";

  useEffect(() => { setDrawerOpen(false); }, [location.key]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 769px)");
    const changed = () => { if (desktop.matches) setDrawerOpen(false); };
    desktop.addEventListener("change", changed);
    return () => desktop.removeEventListener("change", changed);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (navRef.current?.contains(event.target) || toggleRef.current?.contains(event.target))) return;
      setDrawerOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [drawerOpen]);

  // Keep persisted space honest: validate stored/URL values against actual
  // team membership and clear stale personal/invalid selections.
  useEffect(() => {
    if (!teams.isSuccess) return;
    if (requestedSpace && !currentTeam) {
      writeStorage(SPACE_KEY, "");
      const next = new URLSearchParams(params);
      next.delete("space");
      navigate({ pathname: location.pathname, search: next.toString() }, { replace: true });
      return;
    }
    if (currentTeam) writeStorage(SPACE_KEY, currentTeam.space);
    else writeStorage(SPACE_KEY, "");
  }, [teams.isSuccess, requestedSpace, currentTeam, params, navigate, location.pathname]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = query.trim();
    const next = new URLSearchParams();
    if (term) next.set("q", term);
    if (space) next.set("space", space);
    navigate({ pathname: paths.diagrams, search: next.toString() });
    setQuery("");
  };

  const newHref = space ? `/editor?new=1&space=${encodeURIComponent(space)}` : "/editor?new=1";
  const diagramsHref = space ? `${paths.diagrams}?space=${encodeURIComponent(space)}` : paths.diagrams;
  const teamsHref = space ? `${paths.teams}?space=${encodeURIComponent(space)}` : paths.teams;
  const accountHref = space ? `${paths.account}?space=${encodeURIComponent(space)}` : paths.account;

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    "flex items-center gap-[10px] min-h-10 px-[10px] py-2 rounded-[var(--radius)] no-underline text-[14px] font-medium text-[color:var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[color:var(--text)] focus-visible:bg-[var(--surface-2)] focus-visible:text-[color:var(--text)]" +
    (isActive ? " is-active bg-[var(--surface-2)] text-[color:var(--text)]" : "");

  const sidebar = (
    <aside className="workspace-sidebar h-full flex flex-col gap-[14px] py-4 px-3 bg-[var(--surface)] border-r border-[var(--border)] overflow-y-auto" aria-label="Workspace navigation">
      <AppLink className="workspace-brand flex items-center gap-[10px] text-[color:var(--text)] no-underline font-bold" href={paths.home} translate="no">
        <svg className="workspace-brand-mark w-7 h-7 flex-none" viewBox="0 0 26 26" aria-hidden="true">
          <rect x="1" y="1" width="24" height="24" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="5" y="6" width="7" height="5" rx="1" fill="currentColor" />
          <rect x="14" y="15" width="7" height="5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8.5 11v4.5h5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span className="grid leading-[1.1]">
          <strong className="text-[18px] tracking-[-0.03em]">dg</strong>
          <small className="text-[11.5px] text-[color:var(--text-faint)] font-medium">by Tranquil Flow</small>
        </span>
      </AppLink>

      {session.status === "signed-in" && teams.data && teams.data.length > 0 ? (
        <label className="workspace-switcher block">
          <span className="visually-hidden">Workspace</span>
          <select
            aria-label="Workspace"
            className="w-full h-9 pl-[10px] pr-[30px] border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[color:var(--text)] font-[inherit] text-[13.5px] appearance-none bg-[linear-gradient(45deg,transparent_50%,currentColor_50%),linear-gradient(135deg,currentColor_50%,transparent_50%)] bg-[position:right_12px_center,right_7px_center] bg-[size:5px_5px] bg-no-repeat"
            value={space}
            onChange={(event) => {
              const value = event.target.value;
              writeStorage(SPACE_KEY, value);
              const next = new URLSearchParams(params);
              if (value) next.set("space", value);
              else next.delete("space");
              navigate({ pathname: location.pathname, search: next.toString() });
            }}
          >
            <option value="">Personal</option>
            {teams.data.map((team) => (
              <option key={team.space} value={team.space}>
                {team.name}{team.role === "viewer" ? " (view only)" : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <nav className="workspace-nav grid gap-1" aria-label="Workspace">
        <NavLink to={diagramsHref} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
          <svg className="w-[18px] h-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
          Diagrams
        </NavLink>
        <NavLink to={paths.templates} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
          <svg className="w-[18px] h-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 3v18" /></svg>
          Templates
        </NavLink>
        <NavLink to={teamsHref} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
          <svg className="w-[18px] h-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
          Team
        </NavLink>
        <NavLink to={paths.integrations} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
          <svg className="w-[18px] h-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" /></svg>
          Integrations
        </NavLink>
        <NavLink to={accountHref} className={navLinkClass} onClick={() => setDrawerOpen(false)}>
          <svg className="w-[18px] h-[18px] flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          Settings
        </NavLink>
      </nav>

      <div className="workspace-promo mt-auto relative overflow-hidden border border-[var(--border)] rounded-[var(--radius-lg)] p-[14px] grid gap-2 bg-[var(--surface-2)] [&>*]:relative [&>*]:z-10">
        <div className="workspace-promo-art absolute inset-0 opacity-[0.16] bg-[url(/images/alpine-panorama.webp)] bg-center bg-cover bg-no-repeat pointer-events-none [filter:var(--intro-mountain-filter)]" aria-hidden="true" />
        <p className="workspace-promo-eyebrow text-[11.5px] font-[family-name:var(--font-mono)] tracking-[0.06em] uppercase text-[color:var(--text-faint)]">Workspace</p>
        <h3 className="text-[15px]">Invite your team</h3>
        <p className="text-[13px] text-[color:var(--text-muted)]">Share diagrams, review together, and keep one source of truth.</p>
        <AppLink className="btn btn-primary" href={paths.teams}>Create a team</AppLink>
      </div>
    </aside>
  );

  return (
    <div className="workspace-shell grid grid-cols-[220px_minmax(0,1fr)] min-h-[100dvh] overflow-x-hidden max-[768px]:grid-cols-[minmax(0,1fr)]">
      <button
        ref={toggleRef}
        type="button"
        className="workspace-drawer-toggle hidden max-[768px]:inline-grid max-[768px]:place-items-center max-[768px]:fixed max-[768px]:top-3 max-[768px]:left-3 max-[768px]:z-[25] max-[768px]:w-11 max-[768px]:h-11 max-[768px]:border max-[768px]:border-[var(--border-strong)] max-[768px]:rounded-[var(--radius)] max-[768px]:bg-[var(--surface)] max-[768px]:text-[color:var(--text)] max-[768px]:cursor-pointer"
        aria-label={drawerOpen ? "Close workspace navigation" : "Open workspace navigation"}
        aria-expanded={drawerOpen}
        aria-controls="workspace-sidebar"
        onClick={() => setDrawerOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          {drawerOpen ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
        </svg>
      </button>

      <div className={"workspace-sidebar-host sticky top-0 h-[100dvh] z-[15] max-[768px]:fixed max-[768px]:inset-y-0 max-[768px]:left-0 max-[768px]:w-[260px] max-[768px]:max-w-[82vw] max-[768px]:h-[100dvh] max-[768px]:transition-transform max-[768px]:duration-200 max-[768px]:[transition-timing-function:var(--ease-out)] motion-reduce:max-[768px]:transition-none " + (drawerOpen ? "max-[768px]:translate-x-0" : "max-[768px]:-translate-x-full")} inert={isMobile && !drawerOpen ? true : undefined} aria-hidden={isMobile && !drawerOpen ? true : undefined}>
        <div id="workspace-sidebar" ref={navRef} className="workspace-sidebar-wrap h-full" inert={isMobile && !drawerOpen ? true : undefined} aria-hidden={isMobile && !drawerOpen ? true : undefined}>
          {sidebar}
        </div>
      </div>

      {drawerOpen ? <button type="button" className="workspace-drawer-backdrop hidden max-[768px]:block max-[768px]:fixed max-[768px]:inset-0 max-[768px]:bg-[rgb(0_0_0/0.35)] max-[768px]:z-[14] max-[768px]:border-0 max-[768px]:p-0" aria-label="Close navigation" onClick={() => setDrawerOpen(false)} /> : null}

      <div className="workspace-content min-w-0 grid gap-5 p-6 max-[768px]:p-4 max-[768px]:pt-16 max-[768px]:pb-[calc(96px+env(safe-area-inset-bottom))]">
        <header className="workspace-topbar sticky top-0 z-10 flex items-center gap-3 h-14 -mx-6 px-6 bg-[color-mix(in_srgb,var(--bg)_84%,transparent)] [backdrop-filter:blur(8px)_saturate(1.05)] border-b border-[var(--border)] max-[768px]:-mx-4 max-[768px]:px-4 max-[768px]:h-[52px]">
          <form className="workspace-search relative flex-1 max-w-[420px]" onSubmit={submitSearch} role="search">
            <span className="visually-hidden">Search diagrams</span>
            <svg className="absolute top-1/2 left-[10px] w-4 h-4 -translate-y-1/2 text-[color:var(--text-faint)] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              className="workspace-search-input w-full h-9 pl-[34px] pr-3 border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[color:var(--text)] text-sm font-[inherit]"
              placeholder="Search diagrams"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
          <div className="workspace-topbar-actions flex items-center gap-2 flex-none">
            <ThemeToggle />
            <AppLink className="icon-btn workspace-help w-9 h-9" href={paths.docs} aria-label="Help and docs">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M9.5 9a2.5 2.5 0 0 1 4.3 1.7c0 1.3-1.3 2-2.3 2.6M12 17h.01" />
              </svg>
            </AppLink>
            <AccountSlot />
          </div>
        </header>

        {location.pathname === paths.diagrams ? (
          <section className="workspace-banner grid grid-cols-[minmax(0,1fr)_200px] gap-5 p-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] overflow-hidden relative max-[768px]:grid-cols-[minmax(0,1fr)] [&::after]:content-[''] [&::after]:absolute [&::after]:inset-0 [&::after]:opacity-0 [&::after]:bg-[url(/images/alpine-panorama.webp)] [&::after]:bg-center [&::after]:bg-cover [&::after]:pointer-events-none [&::after]:[filter:var(--intro-mountain-filter)]" aria-label="Workspace welcome">
            <div className="workspace-banner-copy relative z-10">
              <p className="eyebrow">Workspace</p>
              <h1 className="text-[clamp(28px,3vw,40px)] tracking-[-0.03em] my-2">Work together, from idea to impact.</h1>
              <p className="workspace-banner-lead text-[color:var(--text-muted)] max-w-[52ch]">Design, publish, and maintain beautiful diagrams together — across docs, wikis, AI agents, and your workflows.</p>
            </div>
            <div className="workspace-banner-art relative z-10 rounded-[var(--radius)] bg-[url(/images/alpine-panorama.webp)] bg-right bg-cover min-h-[120px] max-[768px]:min-h-[80px]" aria-hidden="true" />
          </section>
        ) : null}

        <nav className="workspace-tabs flex gap-1.5 border-b border-[var(--border)] pb-0.5" aria-label="Workspace sections">
          <NavLink to={diagramsHref} end className="inline-flex items-center min-h-10 px-3 py-2 rounded-t-[var(--radius)] text-[color:var(--text-muted)] no-underline text-sm font-[550] border-b-2 border-transparent hover:text-[color:var(--text)] hover:bg-[var(--surface-2)] focus-visible:text-[color:var(--text)] focus-visible:bg-[var(--surface-2)] aria-[current=page]:text-[color:var(--text)] aria-[current=page]:border-b-[color:var(--accent)]">Diagrams</NavLink>
          <NavLink to={teamsHref} className="inline-flex items-center min-h-10 px-3 py-2 rounded-t-[var(--radius)] text-[color:var(--text-muted)] no-underline text-sm font-[550] border-b-2 border-transparent hover:text-[color:var(--text)] hover:bg-[var(--surface-2)] focus-visible:text-[color:var(--text)] focus-visible:bg-[var(--surface-2)] aria-[current=page]:text-[color:var(--text)] aria-[current=page]:border-b-[color:var(--accent)]">Members</NavLink>
          <NavLink to={accountHref} className="inline-flex items-center min-h-10 px-3 py-2 rounded-t-[var(--radius)] text-[color:var(--text-muted)] no-underline text-sm font-[550] border-b-2 border-transparent hover:text-[color:var(--text)] hover:bg-[var(--surface-2)] focus-visible:text-[color:var(--text)] focus-visible:bg-[var(--surface-2)] aria-[current=page]:text-[color:var(--text)] aria-[current=page]:border-b-[color:var(--accent)]">Settings</NavLink>
        </nav>

        <main className="workspace-main min-w-0">
          <Suspense fallback={<RouteSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav className="workspace-bottom-nav hidden max-[768px]:fixed max-[768px]:inset-x-0 max-[768px]:bottom-0 max-[768px]:z-20 max-[768px]:grid max-[768px]:grid-cols-[1fr_1fr_auto_1fr_1fr] max-[768px]:items-end max-[768px]:gap-1 max-[768px]:px-3 max-[768px]:py-2 max-[768px]:pb-[calc(8px+env(safe-area-inset-bottom))] max-[768px]:bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] max-[768px]:backdrop-blur-[10px] max-[768px]:border-t max-[768px]:border-[var(--border)]" aria-label="Workspace mobile navigation">
        <NavLink to={diagramsHref} end className="max-[768px]:grid max-[768px]:justify-items-center max-[768px]:gap-0.5 max-[768px]:min-h-11 max-[768px]:text-[color:var(--text-muted)] max-[768px]:no-underline max-[768px]:text-[11px] max-[768px]:font-[550]">
          <svg className="max-[768px]:w-5 max-[768px]:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h16" /></svg>
          <span>Home</span>
        </NavLink>
        <NavLink to={paths.templates} className="max-[768px]:grid max-[768px]:justify-items-center max-[768px]:gap-0.5 max-[768px]:min-h-11 max-[768px]:text-[color:var(--text-muted)] max-[768px]:no-underline max-[768px]:text-[11px] max-[768px]:font-[550]">
          <svg className="max-[768px]:w-5 max-[768px]:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /></svg>
          <span>Templates</span>
        </NavLink>
        {isViewer ? (
          <button type="button" className="workspace-bottom-new max-[768px]:w-[52px] max-[768px]:h-[52px] max-[768px]:rounded-full max-[768px]:bg-[var(--text)] max-[768px]:text-[color:var(--bg)] max-[768px]:grid max-[768px]:place-items-center max-[768px]:mb-1 max-[768px]:shadow-[var(--shadow)]" aria-label="New diagram" disabled>
            <svg className="max-[768px]:w-[22px] max-[768px]:h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        ) : (
          <AppLink className="workspace-bottom-new max-[768px]:w-[52px] max-[768px]:h-[52px] max-[768px]:rounded-full max-[768px]:bg-[var(--text)] max-[768px]:text-[color:var(--bg)] max-[768px]:grid max-[768px]:place-items-center max-[768px]:mb-1 max-[768px]:shadow-[var(--shadow)]" href={newHref} aria-label="New diagram">
            <svg className="max-[768px]:w-[22px] max-[768px]:h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </AppLink>
        )}
        <NavLink to={teamsHref} className="max-[768px]:grid max-[768px]:justify-items-center max-[768px]:gap-0.5 max-[768px]:min-h-11 max-[768px]:text-[color:var(--text-muted)] max-[768px]:no-underline max-[768px]:text-[11px] max-[768px]:font-[550]">
          <svg className="max-[768px]:w-5 max-[768px]:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
          <span>Team</span>
        </NavLink>
        <NavLink to={accountHref} className="max-[768px]:grid max-[768px]:justify-items-center max-[768px]:gap-0.5 max-[768px]:min-h-11 max-[768px]:text-[color:var(--text-muted)] max-[768px]:no-underline max-[768px]:text-[11px] max-[768px]:font-[550]">
          <svg className="max-[768px]:w-5 max-[768px]:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          <span>Settings</span>
        </NavLink>
      </nav>
    </div>
  );
}