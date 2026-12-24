import { paths } from "../app/paths.ts";
import { AppLink } from "./AppLink.tsx";
import { GithubIcon, GlobeIcon, LinkedinIcon, XIcon } from "./Icons.tsx";

const PRODUCT_LINKS = [
  { href: paths.editor, label: "Editor" },
  { href: paths.templates, label: "Templates" },
  { href: paths.docs, label: "Docs" },
  { href: paths.agents, label: "Local MCP" },
  { href: paths.privacy, label: "Privacy" },
];

const REPO_URL = "https://github.com/AnujChhikara/diagram-platform";
const HOSTED_URL = "https://diagrams.madebetter.dev";

const SOCIALS = [
  { href: "https://anujchhikara.com", label: "Anuj Chhikara", Icon: GlobeIcon },
  { href: "https://github.com/anujchhikara", label: "GitHub", Icon: GithubIcon },
  { href: "https://www.linkedin.com/in/anujchhikara20/", label: "LinkedIn", Icon: LinkedinIcon },
  { href: "https://twitter.com/anujchhikara07", label: "X", Icon: XIcon },
];

export function Footer() {
  return (
    <footer className="site-footer relative isolate py-18 pb-9 text-[var(--text-muted)] text-sm max-[720px]:py-10 max-[720px]:pb-6 overflow-hidden border-t border-[var(--border)]">
      <div
        aria-hidden="true"
        className="footer-mountains pointer-events-none absolute inset-x-0 bottom-0 h-full -z-10 bg-[url(/images/home-mountains.png)] bg-bottom bg-no-repeat bg-cover min-[1101px]:bg-[length:100%_auto] opacity-[var(--footer-mountain-opacity)] [filter:var(--footer-mountain-filter)] [mask-image:linear-gradient(to_bottom,transparent_0%,black_38%)] [-webkit-mask-image:linear-gradient(to_bottom,transparent_0%,black_38%)]"
      />
      <div className="footer-grid mx-auto w-[min(1520px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] grid grid-cols-[minmax(0,2.2fr)_minmax(0,0.7fr)_minmax(0,0.7fr)] max-[1100px]:grid-cols-2 gap-10 gap-x-12 items-start max-[720px]:gap-8">
        <div className="footer-lead grid grid-cols-[auto_minmax(0,1fr)] items-end gap-6 max-[720px]:gap-4 min-w-0 max-[1100px]:col-span-2 max-[520px]:grid-cols-1 max-[520px]:items-start">
          <AppLink
            className="footer-wordmark text-[var(--text)] no-underline text-[clamp(128px,12vw,180px)] max-[720px]:text-[clamp(88px,24vw,112px)] font-bold leading-none tracking-[-0.05em] select-none"
            href={paths.home}
            translate="no"
          >
            dg
          </AppLink>
          <div className="grid gap-2 pb-1 max-w-[38ch]">
            <p className="footer-tagline m-0 text-[14px] max-[720px]:text-[13px] text-[var(--text-muted)] leading-[1.5]">
              Diagrams you write as text. Runs locally in your browser with no account, backend, or tracking.
            </p>
            <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] leading-[1.5]">
              <a
                className="text-[var(--text)] no-underline hover:underline focus-visible:underline"
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Source on GitHub
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
              <a
                className="text-[var(--text)] no-underline hover:underline focus-visible:underline"
                href={HOSTED_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                diagrams.madebetter.dev
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
            <p className="m-0 text-[12.5px] text-[var(--text-faint)] leading-[1.5]">
              Files are stored only in this browser&apos;s local storage. Export SVG, PNG, PDF, or <code>.dg</code> files to back up your work.
            </p>
          </div>
        </div>

        <nav className="footer-nav min-w-0 max-[720px]:col-span-2" aria-label="Footer">
          <h2 className="footer-label m-0 mb-3.5 font-[var(--font-mono)] text-xs font-medium tracking-[0.04em] text-[var(--text-muted)]">
            Pages
          </h2>
          <ul className="m-0 p-0 list-none grid gap-2.5">
            {PRODUCT_LINKS.map((link) => (
              <li key={link.href}>
                <AppLink className="text-[var(--text)] no-underline hover:underline focus-visible:underline" href={link.href}>
                  {link.label}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="footer-social min-w-0 max-[720px]:col-span-2">
          <h2 className="footer-label m-0 mb-3.5 font-[var(--font-mono)] text-xs font-medium tracking-[0.04em] text-[var(--text-muted)]">
            Social
          </h2>
          <ul className="m-0 p-0 list-none grid gap-2.5">
            {SOCIALS.map(({ href, label, Icon }) => (
              <li key={href}>
                <a
                  className="inline-flex items-center gap-2.5 text-[var(--text)] no-underline hover:underline focus-visible:underline"
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon className="social-icon w-[18px] h-[18px] flex-none text-[var(--text-muted)]" />
                  <span>{label}</span>
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="footer-base mx-auto w-[min(1520px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] flex justify-between items-center gap-2 gap-x-6 flex-wrap mt-8 pt-5 border-t border-[var(--border)] text-[12.5px] text-[var(--text-muted)] max-[720px]:flex-col max-[720px]:items-start max-[720px]:gap-1.5">
        <p className="footer-license m-0">Inter and IBM Plex Mono are used under the SIL Open Font License.</p>
        <p className="m-0 text-[var(--text-faint)]">Local static build · Optional self-hosted stdio MCP</p>
      </div>
    </footer>
  );
}
