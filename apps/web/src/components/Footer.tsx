import { AppLink } from "./AppLink.tsx";
import { BrandMark, GithubIcon, LinkedinIcon, XIcon } from "./Icons.tsx";

const PRODUCT_LINKS = [
  { href: "/editor", label: "Editor" },
  { href: "/docs", label: "Docs" },
  { href: "/agents", label: "Agents" },
  { href: "/diagrams", label: "Diagrams" },
  { href: "/teams", label: "Teams" },
];

const SOCIALS = [
  { href: "https://github.com/anujchhikara", label: "GitHub", Icon: GithubIcon },
  { href: "https://www.linkedin.com/in/anujchhikara20/", label: "LinkedIn", Icon: LinkedinIcon },
  { href: "https://twitter.com/anujchhikara07", label: "X", Icon: XIcon },
];

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-lead">
          <AppLink className="footer-brand" href="/" translate="no">
            <BrandMark />
            dg
          </AppLink>
          <p className="footer-tagline">Diagrams you write as text. The editor runs in your browser; signed-in diagrams are saved to the cloud so you can come back to them.</p>
        </div>

        <nav className="footer-nav" aria-label="Footer">
          <h2 className="footer-label">Product</h2>
          <ul>
            {PRODUCT_LINKS.map((link) => (
              <li key={link.href}>
                <AppLink href={link.href}>{link.label}</AppLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="footer-social">
          <h2 className="footer-label">Maker</h2>
          <p className="footer-by">Built by Anuj Chhikara.</p>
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

      <div className="container footer-mark">
        <span className="footer-wordmark" aria-hidden="true">
          dg
        </span>
        <span className="footer-mark-note">text in, diagrams out</span>
      </div>

      <div className="container footer-base">
        <p className="footer-copy">Anuj Chhikara</p>
        <p className="footer-license">Inter and IBM Plex Mono are used under the SIL Open Font License.</p>
      </div>
    </footer>
  );
}
