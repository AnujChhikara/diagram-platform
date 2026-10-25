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
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-lead">
          <AppLink className="footer-wordmark" href="/" translate="no">
            DG
          </AppLink>
          <p className="footer-tagline">Diagrams you write as text. The editor runs in your browser; signed-in diagrams are saved to the cloud so you can come back to them.</p>
        </div>

        <nav className="footer-nav" aria-label="Footer">
          <h2 className="footer-label">Product</h2>
          <ul>
            {productLinks.map((link) => (
              <li key={link.href}>
                <AppLink href={link.href}>{link.label}</AppLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="footer-social">
          <h2 className="footer-label">Social</h2>
          <ul>
            {SOCIALS.map(({ href, label, Icon }) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <Icon />
                  <span>{label}</span>
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="container footer-base">
        <p className="footer-copy">
          <a href="https://anujchhikara.com" target="_blank" rel="noopener noreferrer">
            Anuj Chhikara
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </p>
        <p className="footer-license">Inter and IBM Plex Mono are used under the SIL Open Font License.</p>
      </div>
    </footer>
  );
}