import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { AccountSlot, ThemeToggle } from "./AccountSlot.tsx";
import { AppLink } from "./AppLink.tsx";
import { BrandMark } from "./Icons.tsx";

const NAV = [
  { to: paths.editor, label: "Editor" },
  { to: paths.docs, label: "Docs" },
  { to: paths.agents, label: "Agents" },
  { to: paths.diagrams, label: "Diagrams" },
];

export function Header() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 721px)");
    const changed = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", changed);
    return () => desktop.removeEventListener("change", changed);
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !nav.current?.contains(event.target) && !toggle.current?.contains(event.target)) setOpen(false);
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

  return (
    <header className="site-header" data-nav-open={open}>
      <AppLink className="brand" href={paths.home} translate="no">
        <BrandMark />
        dg
      </AppLink>
      <div className="header-end">
        <ThemeToggle />
        <AccountSlot />
        <button ref={toggle} className="icon-btn nav-toggle" type="button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="primary-navigation" onClick={() => setOpen(value => !value)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>
      </div>
      <nav ref={nav} id="primary-navigation" className="site-nav" aria-label="Main">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end onClick={() => setOpen(false)}>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
