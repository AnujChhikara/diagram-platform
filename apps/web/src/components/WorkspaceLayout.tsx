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
import "../styles/workspace.css";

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

  const sidebar = (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <AppLink className="workspace-brand" href={paths.home} translate="no">
        <svg className="workspace-brand-mark" viewBox="0 0 26 26" aria-hidden="true">
          <rect x="1" y="1" width="24" height="24" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="5" y="6" width="7" height="5" rx="1" fill="currentColor" />
          <rect x="14" y="15" width="7" height="5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8.5 11v4.5h5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span>
          <strong>dg</strong>
          <small>by Tranquil Flow</small>
        </span>
      </AppLink>

      {session.status === "signed-in" && teams.data && teams.data.length > 0 ? (
        <label className="workspace-switcher">
          <span className="visually-hidden">Workspace</span>
          <select
            aria-label="Workspace"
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

      <nav className="workspace-nav" aria-label="Workspace">
        <NavLink to={diagramsHref} className={({ isActive }) => (isActive ? "is-active" : "")} onClick={() => setDrawerOpen(false)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
          Diagrams
        </NavLink>
        <NavLink to={paths.templates} className={({ isActive }) => (isActive ? "is-active" : "")} onClick={() => setDrawerOpen(false)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 3v18" /></svg>
          Templates
        </NavLink>
        <NavLink to={teamsHref} className={({ isActive }) => (isActive ? "is-active" : "")} onClick={() => setDrawerOpen(false)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
          Team
        </NavLink>
        <NavLink to={paths.integrations} className={({ isActive }) => (isActive ? "is-active" : "")} onClick={() => setDrawerOpen(false)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" /></svg>
          Integrations
        </NavLink>
        <NavLink to={accountHref} className={({ isActive }) => (isActive ? "is-active" : "")} onClick={() => setDrawerOpen(false)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          Settings
        </NavLink>
      </nav>

      <div className="workspace-promo">
        <div className="workspace-promo-art" aria-hidden="true" />
        <p className="workspace-promo-eyebrow">Workspace</p>
        <h3>Invite your team</h3>
        <p>Share diagrams, review together, and keep one source of truth.</p>
        <AppLink className="btn btn-primary" href={paths.teams}>Create a team</AppLink>
      </div>
    </aside>
  );

  return (
    <div className="workspace-shell">
      <button
        ref={toggleRef}
        type="button"
        className="workspace-drawer-toggle"
        aria-label={drawerOpen ? "Close workspace navigation" : "Open workspace navigation"}
        aria-expanded={drawerOpen}
        aria-controls="workspace-sidebar"
        onClick={() => setDrawerOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          {drawerOpen ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
        </svg>
      </button>

      <div className={drawerOpen ? "workspace-sidebar-host is-open" : "workspace-sidebar-host"} inert={isMobile && !drawerOpen ? true : undefined} aria-hidden={isMobile && !drawerOpen ? true : undefined}>
        <div id="workspace-sidebar" ref={navRef} className="workspace-sidebar-wrap" inert={isMobile && !drawerOpen ? true : undefined} aria-hidden={isMobile && !drawerOpen ? true : undefined}>
          {sidebar}
        </div>
      </div>

      {drawerOpen ? <button type="button" className="workspace-drawer-backdrop" aria-label="Close navigation" onClick={() => setDrawerOpen(false)} /> : null}

      <div className="workspace-content">
        <header className="workspace-topbar">
          <form className="workspace-search" onSubmit={submitSearch} role="search">
            <span className="visually-hidden">Search diagrams</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              className="workspace-search-input"
              placeholder="Search diagrams"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
          <div className="workspace-topbar-actions">
            <ThemeToggle />
            <AppLink className="icon-btn workspace-help" href={paths.docs} aria-label="Help and docs">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M9.5 9a2.5 2.5 0 0 1 4.3 1.7c0 1.3-1.3 2-2.3 2.6M12 17h.01" />
              </svg>
            </AppLink>
            <AccountSlot />
          </div>
        </header>

        {location.pathname === paths.diagrams ? (
          <section className="workspace-banner" aria-label="Workspace welcome">
            <div className="workspace-banner-copy">
              <p className="eyebrow">Workspace</p>
              <h1>Work together, from idea to impact.</h1>
              <p className="workspace-banner-lead">Design, publish, and maintain beautiful diagrams together — across docs, wikis, AI agents, and your workflows.</p>
            </div>
            <div className="workspace-banner-art" aria-hidden="true" />
          </section>
        ) : null}

        <nav className="workspace-tabs" aria-label="Workspace sections">
          <NavLink to={diagramsHref} end>Diagrams</NavLink>
          <NavLink to={teamsHref}>Members</NavLink>
          <NavLink to={accountHref}>Settings</NavLink>
        </nav>

        <main className="workspace-main">
          <Suspense fallback={<RouteSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav className="workspace-bottom-nav" aria-label="Workspace mobile navigation">
        <NavLink to={diagramsHref} end>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h16" /></svg>
          <span>Home</span>
        </NavLink>
        <NavLink to={paths.templates}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /></svg>
          <span>Templates</span>
        </NavLink>
        {isViewer ? (
          <button type="button" className="workspace-bottom-new" aria-label="New diagram" disabled>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        ) : (
          <AppLink className="workspace-bottom-new" href={newHref} aria-label="New diagram">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </AppLink>
        )}
        <NavLink to={teamsHref}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
          <span>Team</span>
        </NavLink>
        <NavLink to={accountHref}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          <span>Settings</span>
        </NavLink>
      </nav>
    </div>
  );
}