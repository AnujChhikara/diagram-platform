import { AppLink } from "./AppLink.tsx";
import { GithubIcon, GlobeIcon, LinkedinIcon, XIcon } from "./Icons.tsx";
import { useSessionState } from "../app/session.ts";

const PRODUCT_LINKS = [
  { href: "/editor", label: "Editor" },
  { href: "/agents", label: "Agents" },
  { href: "/diagrams", label: "Workspace" },
  { href: "/templates", label: "Templates" },
  { href: "/integrations", label: "Integrations" },
  { href: "/pricing", label: "Pricing" },
  { href: "/docs", label: "Docs" },
];

const SOCIALS = [
  { href: "https://anujchhikara.com", label: "Anuj Chhikara", Icon: GlobeIcon },
  { href: "https://github.com/anujchhikara", label: "GitHub", Icon: GithubIcon },
  { href: "https://www.linkedin.com/in/anujchhikara20/", label: "LinkedIn", Icon: LinkedinIcon },
  { href: "https://twitter.com/anujchhikara07", label: "X", Icon: XIcon },
];

export function Footer() {
  const session = useSessionState();
  const showWorkspace = session.status === "signed-in";
  const productLinks = PRODUCT_LINKS.filter(
    (link) => link.href !== "/diagrams" || showWorkspace,
  );
  return (
    <footer className="site-footer relative isolate border-t border-[var(--border)] py-18 pb-9 text-[var(--text-muted)] text-sm before:content-[''] before:absolute before:inset-0 before:-z-10 before:pointer-events-none before:opacity-[var(--footer-mountain-opacity)] before:[filter:var(--footer-mountain-filter)] before:bg-[linear-gradient(180deg,var(--bg)_0%,color-mix(in_srgb,var(--bg)_62%,transparent)_42%,transparent_72%),url(/images/home-mountains.png)] before:bg-bottom before:bg-cover before:bg-no-repeat max-[720px]:py-10 max-[720px]:pb-6">
      <div className="footer-grid mx-auto w-[min(1200px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)] grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] gap-10 gap-x-12 items-start max-[720px]:grid-cols-[minmax(0,1fr)] max-[720px]:gap-8">
        <div className="footer-lead grid gap-3 items-start min-w-0 max-[720px]:gap-2.5">
          <AppLink className="footer-wordmark text-[var(--text)] no-underline text-[clamp(72px,8vw,96px)] font-bold leading-[0.88] tracking-[-0.05em] max-[720px]:text-[clamp(56px,18vw,72px)]" href="/" translate="no">
            dg
          </AppLink>
          <p className="footer-tagline m-0 max-w-[40ch] text-[var(--text-muted)] leading-[1.55]">Diagrams you write as text. The editor runs in your browser; signed-in diagrams are saved to the cloud so you can come back to them.</p>
        </div>

        <nav className="footer-nav" aria-label="Footer">
          <h2 className="footer-label m-0 mb-3.5 font-[var(--font-mono)] text-xs font-medium tracking-[0.04em] text-[var(--text-muted)]">Product</h2>
          <ul className="m-0 p-0 list-none grid gap-2.5">
            {productLinks.map((link) => (
              <li key={link.href}>
                <AppLink className="text-[var(--text)] no-underline hover:underline focus-visible:underline" href={link.href}>{link.label}</AppLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="footer-social">
          <h2 className="footer-label m-0 mb-3.5 font-[var(--font-mono)] text-xs font-medium tracking-[0.04em] text-[var(--text-muted)]">Social</h2>
          <ul className="m-0 p-0 list-none grid gap-2.5">
            {SOCIALS.map(({ href, label, Icon }) => (
              <li key={href}>
                <a className="inline-flex items-center gap-2.5 text-[var(--text)] no-underline hover:underline focus-visible:underline" href={href} target="_blank" rel="noopener noreferrer">
                  <Icon className="social-icon w-[18px] h-[18px] flex-none text-[var(--text-muted)]" />
                  <span>{label}</span>
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="footer-base mx-auto w-[min(1200px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)] flex justify-between items-center gap-2 gap-x-6 flex-wrap mt-8 pt-5 border-t border-[var(--border)] text-[12.5px] text-[var(--text-muted)] max-[720px]:flex-col max-[720px]:items-start max-[720px]:gap-1.5">
        <p className="footer-copy m-0">
          <a className="text-inherit underline decoration-[color-mix(in_oklch,var(--text)_30%,transparent)] underline-offset-3 hover:text-[var(--text)] hover:decoration-[var(--text)] focus-visible:text-[var(--text)] focus-visible:decoration-[var(--text)]" href="https://anujchhikara.com" target="_blank" rel="noopener noreferrer">
            Anuj Chhikara
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </p>
        <p className="footer-license m-0">Inter and IBM Plex Mono are used under the SIL Open Font License.</p>
      </div>
    </footer>
  );
}