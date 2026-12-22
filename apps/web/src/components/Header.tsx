import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { useScheme } from "../app/use-scheme.ts";
import { toggleScheme } from "../shared/theme.ts";
import { AppLink } from "./AppLink.tsx";
import { BrandMark, MoonIcon, SunIcon } from "./Icons.tsx";

const NAV_LINKS = [
  { to: paths.editor, label: "Editor" },
  { to: paths.templates, label: "Templates" },
  { to: paths.docs, label: "Docs" },
  { to: paths.agents, label: "MCP" },
] as const;

export function Header() {
  const scheme = useScheme();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const location = useLocation();
  const onEditor = (location.pathname.replace(/\/+$/, "") || "/") === paths.editor;
  const themeLabel = scheme === "dark" ? "Switch to light theme" : "Switch to dark theme";

  useEffect(() => {
    setOpen(false);
  }, [location.key]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 900px)");
    const changed = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", changed);
    return () => desktop.removeEventListener("change", changed);
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        (nav.current?.contains(event.target) || toggle.current?.contains(event.target))
      ) {
        return;
      }
      setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const linkClass =
    "text-[var(--text-muted)] no-underline font-medium text-[14.5px] px-3 py-1.5 rounded-[var(--radius)] max-[899px]:flex max-[899px]:items-center max-[899px]:min-h-11 max-[899px]:px-3 max-[899px]:py-2.5 max-[899px]:text-[15px] aria-[current=page]:text-[var(--text)] max-[899px]:aria-[current=page]:bg-[var(--surface-2)] aria-[current=page]:relative aria-[current=page]:after:content-[''] aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3 aria-[current=page]:after:bottom-[-13px] aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-[var(--accent)] max-[899px]:aria-[current=page]:after:hidden hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors";

  return (
    <header
      className="site-header view-transition-name-[site-header] sticky top-0 z-20 h-[var(--header-height)] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 bg-[color-mix(in_srgb,var(--bg)_86%,transparent)] border-b border-[var(--border)] backdrop-blur-[8px] backdrop-saturate-[1.05] min-[900px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] min-[900px]:gap-6 min-[900px]:px-6"
      data-nav-open={open}
    >
      <AppLink
        className="mk-brand inline-flex items-center gap-2.5 text-[var(--text)] no-underline font-bold text-lg tracking-[-0.03em] w-fit min-[900px]:justify-self-start min-[900px]:[grid-area:1/1]"
        href={paths.home}
        translate="no"
      >
        <BrandMark className="mk-brand-mark w-[26px] h-[26px] flex-none" />
        <span className="mk-brand-name font-bold">dg</span>
      </AppLink>

      <div className="header-end flex-none flex items-center gap-2 min-[900px]:justify-self-end min-[900px]:[grid-area:1/3]">
        {!onEditor ? (
          <AppLink
            href={paths.editor}
            className="btn btn-primary px-4 text-[13.5px] max-[899px]:hidden"
          >
            Open editor
          </AppLink>
        ) : null}
        <button
          type="button"
          className="icon-btn theme-toggle w-11 h-11 min-w-11 min-h-11 rounded-[var(--radius)]"
          onClick={toggleScheme}
          aria-label={themeLabel}
          title={themeLabel}
        >
          <span className="inline-flex items-center" aria-hidden="true">
            {scheme === "dark" ? <SunIcon className="w-[18px] h-[18px]" /> : <MoonIcon className="w-[18px] h-[18px]" />}
          </span>
        </button>
        <button
          ref={toggle}
          className="icon-btn nav-toggle hidden max-[899px]:inline-grid max-[899px]:w-11 max-[899px]:h-11 rounded-[var(--radius)]"
          type="button"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="primary-navigation"
          onClick={() => setOpen((value) => !value)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>
      </div>

      <nav
        ref={nav}
        id="primary-navigation"
        className={`site-nav flex flex-1 min-w-0 justify-center items-center gap-1 max-[899px]:absolute max-[899px]:inset-x-0 max-[899px]:top-full max-[899px]:grid max-[899px]:grid-cols-[minmax(0,1fr)] max-[899px]:justify-stretch max-[899px]:p-3 max-[899px]:px-4 max-[899px]:max-h-[calc(100dvh-var(--header-height))] max-[899px]:overflow-y-auto max-[899px]:overscroll-contain max-[899px]:gap-1 max-[899px]:bg-[var(--bg)] max-[899px]:border-b max-[899px]:border-[var(--border-strong)] max-[899px]:shadow-[0_12px_20px_-16px_var(--shadow-color)] min-[900px]:[grid-area:1/2] ${
          open ? "max-[899px]:grid" : "max-[899px]:hidden"
        }`}
        aria-label="Main"
      >
        {NAV_LINKS.map((item) => (
          <NavLink
            key={item.to}
            className={linkClass}
            to={item.to}
            end
            onClick={() => setOpen(false)}
          >
            {item.label}
          </NavLink>
        ))}
        <NavLink
          className={`${linkClass} min-[900px]:hidden`}
          to={paths.privacy}
          end
          onClick={() => setOpen(false)}
        >
          Privacy
        </NavLink>
      </nav>
    </header>
  );
}
