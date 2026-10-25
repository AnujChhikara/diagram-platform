import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { AccountSlot, ThemeToggle } from "./AccountSlot.tsx";
import { AppLink } from "./AppLink.tsx";
import { BrandMark } from "./Icons.tsx";
import "../styles/marketing.css";

const NAV = [
  {
    to: "/#product",
    label: "Product",
    menu: [
      { to: paths.editor, label: "Editor" },
      { to: paths.agents, label: "Agents" },
      { to: paths.diagrams, label: "Workspace" },
    ],
  },
  { to: "/#workflows", label: "Solutions" },
  { to: "/templates", label: "Templates" },
  { to: "/integrations", label: "Integrations" },
  { to: "/pricing", label: "Pricing" },
  { to: paths.docs, label: "Docs" },
];

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const handler = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }, [query]);
  return matches;
}

export function Header() {
  const [open, setOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const productToggle = useRef<HTMLButtonElement>(null);
  const productItem = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const isMobile = useMediaQuery("(max-width: 899px)");

  useEffect(() => { setOpen(false); setProductOpen(false); }, [location.key]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 900px)");
    const changed = () => { if (desktop.matches) { setOpen(false); setProductOpen(false); } };
    desktop.addEventListener("change", changed);
    return () => desktop.removeEventListener("change", changed);
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (nav.current?.contains(event.target) || toggle.current?.contains(event.target))) return;
      setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (productOpen) return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, productOpen]);

  useEffect(() => {
    if (!productOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && productItem.current?.contains(event.target)) return;
      setProductOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setProductOpen(false);
      productToggle.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [productOpen]);

  return (
    <header className="site-header" data-nav-open={open}>
      <AppLink className="mk-brand" href={paths.home} translate="no">
        <BrandMark className="mk-brand-mark" />
        <span className="mk-brand-name">dg</span>
        <span className="mk-brand-byline">by Tranquil Flow</span>
      </AppLink>
      <div className="header-end">
        {!isMobile && (
          <>
            <ThemeToggle />
            <AccountSlot />
          </>
        )}
        <button ref={toggle} className="icon-btn nav-toggle" type="button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="primary-navigation" onClick={() => setOpen(value => !value)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>
      </div>
      <nav ref={nav} id="primary-navigation" className="site-nav" aria-label="Main">
        {NAV.map((item) => (
          item.menu ? (
            <div key={item.label} ref={productItem} className={`mk-nav-item${productOpen ? " is-open" : ""}`}>
              <button
                ref={productToggle}
                type="button"
                className="mk-nav-trigger"
                aria-expanded={productOpen}
                aria-haspopup="menu"
                aria-controls="product-submenu"
                onClick={() => setProductOpen(value => !value)}
              >
                {item.label}
              </button>
              <ul id="product-submenu" className="mk-submenu" aria-label={`${item.label} menu`}>
                {item.menu.map((sub) => (
                  <li key={sub.to}>
                    <NavLink to={sub.to} end onClick={() => { setProductOpen(false); setOpen(false); }}>
                      {sub.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <NavLink key={item.to} to={item.to} end onClick={() => setOpen(false)}>
              {item.label}
            </NavLink>
          )
        ))}
        {isMobile && (
          <div className="header-nav-actions">
            <ThemeToggle />
            <AccountSlot />
          </div>
        )}
      </nav>
    </header>
  );
}