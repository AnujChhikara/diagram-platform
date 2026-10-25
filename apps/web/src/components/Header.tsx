import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { useSessionState } from "../app/session.ts";
import { AccountSlot, ThemeToggle } from "./AccountSlot.tsx";
import { AppLink } from "./AppLink.tsx";
import { BrandMark } from "./Icons.tsx";

const PUBLIC_NAV = [
  { to: paths.agents, label: "AI agents" },
  { to: paths.editor, label: "Editor" },
  { to: paths.templates, label: "Templates" },
  { to: paths.integrations, label: "Integrations" },
  { to: paths.pricing, label: "Pricing" },
  { to: paths.docs, label: "Docs" },
];

const PRODUCT_MENU = [
  { to: paths.editor, label: "Editor" },
  { to: paths.agents, label: "Agents" },
  { to: paths.diagrams, label: "Workspace" },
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
  const session = useSessionState();
  const showProduct = session.status === "signed-in";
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
    <header className="site-header view-transition-name-[site-header] sticky top-0 z-20 h-[var(--header-height)] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 bg-[color-mix(in_srgb,var(--bg)_82%,transparent)] border-b border-[var(--border)] backdrop-blur-[8px] backdrop-saturate-[1.05] min-[900px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] min-[900px]:gap-6 min-[900px]:px-7" data-nav-open={open}>
      <AppLink className="mk-brand inline-flex items-center gap-2.5 text-[var(--text)] no-underline font-bold text-lg tracking-[-0.03em] min-[900px]:justify-self-start min-[900px]:[grid-area:1/1]" href={paths.home} translate="no">
        <BrandMark className="mk-brand-mark w-[26px] h-[26px] flex-none" />
        <span className="mk-brand-name font-bold">dg</span>
      </AppLink>
      <div className="header-end flex-none flex items-center gap-2.5 max-[899px]:gap-2 min-[900px]:justify-self-end min-[900px]:[grid-area:1/3]">
        {!isMobile && (
          <>
            <ThemeToggle />
            <AccountSlot />
          </>
        )}
        <button ref={toggle} className="icon-btn nav-toggle hidden max-[899px]:inline-grid max-[899px]:w-11 max-[899px]:h-11" type="button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="primary-navigation" onClick={() => setOpen(value => !value)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>
      </div>
      <nav ref={nav} id="primary-navigation" className={`site-nav flex flex-1 min-w-0 justify-center gap-1 max-[899px]:absolute max-[899px]:inset-x-0 max-[899px]:top-full max-[899px]:grid max-[899px]:grid-cols-[minmax(0,1fr)] max-[899px]:justify-stretch max-[899px]:p-2 max-[899px]:px-4 max-[899px]:max-h-[calc(100dvh-var(--header-height))] max-[899px]:overflow-y-auto max-[899px]:overscroll-contain max-[899px]:gap-1 max-[899px]:bg-[var(--bg)] max-[899px]:border-b max-[899px]:border-[var(--border-strong)] max-[899px]:shadow-[0_12px_20px_-16px_var(--shadow-color)] min-[900px]:[grid-area:1/2] ${open ? "max-[899px]:grid" : "max-[899px]:hidden"}`} aria-label="Main">
        {showProduct && (
          <div ref={productItem} className={`mk-nav-item relative inline-flex items-center gap-0.5 group${productOpen ? " is-open" : ""}`}>
            <button
              ref={productToggle}
              type="button"
              className="mk-nav-trigger text-[var(--text-muted)] bg-transparent border-0 font-inherit font-medium text-[14.5px] px-2.5 py-1.5 rounded-[var(--radius)] cursor-pointer inline-flex items-center"
              aria-expanded={productOpen}
              aria-haspopup="menu"
              aria-controls="product-submenu"
              onClick={() => setProductOpen(value => !value)}
            >
              Product
            </button>
            <ul id="product-submenu" className="mk-submenu hidden grid-cols-[minmax(0,1fr)] gap-0.5 min-w-[180px] p-1.5 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] shadow-[var(--shadow)] z-30 list-none m-0 min-[900px]:absolute min-[900px]:top-[calc(100%+6px)] min-[900px]:left-0 max-[899px]:grid max-[899px]:border-0 max-[899px]:shadow-none max-[899px]:bg-transparent max-[899px]:p-0 max-[899px]:pl-3 group-hover:min-[900px]:grid group-focus-within:min-[900px]:grid group-[.is-open]:grid" aria-label="Product menu">
              {PRODUCT_MENU.map((sub) => (
                <li key={sub.to}>
                  <NavLink className="block px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[var(--text)] no-underline text-[13.5px] font-medium hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]" to={sub.to} end onClick={() => { setProductOpen(false); setOpen(false); }}>
                    {sub.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )}
        {PUBLIC_NAV.map((item) => (
          <NavLink className="text-[var(--text-muted)] no-underline font-medium text-[14.5px] px-2.5 py-1.5 rounded-[var(--radius)] max-[899px]:flex max-[899px]:items-center max-[899px]:min-h-11 max-[899px]:px-3 max-[899px]:py-2.5 max-[899px]:text-[15px] aria-[current=page]:text-[var(--text)] max-[899px]:aria-[current=page]:bg-[var(--surface-2)] aria-[current=page]:relative aria-[current=page]:after:content-[''] aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2.5 aria-[current=page]:after:bottom-[-13px] aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-[var(--accent)] max-[899px]:aria-[current=page]:after:hidden hover:text-[var(--text)]" key={item.to} to={item.to} end onClick={() => setOpen(false)}>
            {item.label}
          </NavLink>
        ))}
        {isMobile && (
          <div className="header-nav-actions flex items-center gap-2.5 pt-3 pb-1">
            <ThemeToggle />
            <AccountSlot />
          </div>
        )}
      </nav>
    </header>
  );
}