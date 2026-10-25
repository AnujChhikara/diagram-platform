import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";
import "./integrations.css";

type Integration = {
  name: string;
  availability: "Guide" | "MCP" | "Planned";
  detail: string;
  href: string;
};

const POPULAR: Integration[] = [
  { name: "GitHub", availability: "Guide", detail: "Commit SVGs and Markdown snippets.", href: "/docs#export" },
  { name: "Notion", availability: "Guide", detail: "Paste PNGs or Mermaid blocks.", href: "/docs#mermaid" },
  { name: "Slack", availability: "Guide", detail: "Share PNG exports in channels.", href: "/docs#export" },
  { name: "Figma", availability: "Planned", detail: "Native connector planned.", href: "/docs" },
  { name: "Linear", availability: "Planned", detail: "Issue and project linking planned.", href: "/docs" },
  { name: "Jira", availability: "Planned", detail: "Ticket attachment planned.", href: "/docs" },
  { name: "Confluence", availability: "Guide", detail: "Export PNG or PDF for pages.", href: "/docs#export" },
  { name: "Google Drive", availability: "Planned", detail: "File sync planned.", href: "/docs" },
];

const MORE: Integration[] = [
  { name: "Google Docs", availability: "Guide", detail: "Copy for Docs at page width.", href: "/docs#export" },
  { name: "Microsoft Teams", availability: "Planned", detail: "Channel sharing planned.", href: "/docs" },
  { name: "VS Code", availability: "MCP", detail: "Agent setup and snippets.", href: "/agents" },
  { name: "ClickUp", availability: "Planned", detail: "Task attachment planned.", href: "/docs" },
];

const HUB_TOOLS = ["GitHub", "Notion", "Slack", "Figma", "Linear", "Jira", "Confluence", "Drive"];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function AppMark({ name, className = "app-mark" }: { name: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" role="img" aria-label={`${name} app mark`}>
      <rect x="2" y="2" width="36" height="36" rx="11" className="app-mark-bg" />
      <text x="20" y="26" textAnchor="middle" className="app-mark-text">
        {initials(name)}
      </text>
    </svg>
  );
}

function ImportExportIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 24h32" />
      <path d="m32 16 8 8-8 8" />
      <path d="m16 32-8-8 8-8" />
    </svg>
  );
}

function EmbedIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="10" width="32" height="22" rx="4" />
      <path d="M16 38h16" />
      <path d="M24 32v6" />
    </svg>
  );
}

function SyncIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M34 12a14 14 0 0 0-20 0" />
      <path d="m34 6v6h-6" />
      <path d="M14 36a14 14 0 0 0 20 0" />
      <path d="m14 42v-6h6" />
    </svg>
  );
}

export function IntegrationsPage() {
  usePageMeta("Integrations · dg", "Connect dg to your stack.");

  return (
    <main id="main" className="integrations-page">
      <section className="integrations-hero">
        <img className="integrations-backdrop" src="/images/alpine-panorama.webp" alt="" aria-hidden="true" />
        <div className="container integrations-hero-grid">
          <div className="integrations-hero-copy">
            <p className="eyebrow">Integrations</p>
            <h1>Connect dg to your stack.</h1>
            <p className="lead">
              Export, share and automate diagrams across docs, wikis and AI workflows. Guides show what works today; planned connectors are marked clearly.
            </p>
            <div className="integrations-actions">
              <a className="btn btn-primary" href="#integrations">
                Browse all integrations
              </a>
              <AppLink className="btn" href="/docs">
                View docs
              </AppLink>
            </div>
          </div>
          <div className="integrations-hub" aria-hidden="true">
            <svg viewBox="0 0 320 320" className="integrations-hub-svg" role="img" aria-label="dg connected to your tools">
              <defs>
                <radialGradient id="hub-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.9)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0)" />
                </radialGradient>
              </defs>
              <g className="hub-lines">
                {HUB_TOOLS.map((_, index) => {
                  const angle = (index / HUB_TOOLS.length) * Math.PI * 2 - Math.PI / 2;
                  const x = 160 + Math.cos(angle) * 124;
                  const y = 160 + Math.sin(angle) * 124;
                  return <line key={index} x1="160" y1="160" x2={x} y2={y} />;
                })}
              </g>
              <circle cx="160" cy="160" r="44" className="hub-center" />
              <text x="160" y="168" textAnchor="middle" className="hub-center-text">
                dg
              </text>
              {HUB_TOOLS.map((tool, index) => {
                const angle = (index / HUB_TOOLS.length) * Math.PI * 2 - Math.PI / 2;
                const x = 160 + Math.cos(angle) * 124;
                const y = 160 + Math.sin(angle) * 124;
                return (
                  <g key={tool} transform={`translate(${x}, ${y})`}>
                    <rect x="-28" y="-28" width="56" height="56" rx="16" className="hub-tile" />
                    <text y="-2" textAnchor="middle" className="hub-tile-mark">
                      {initials(tool)}
                    </text>
                    <text y="16" textAnchor="middle" className="hub-tile-text">
                      {tool}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </section>

      <section className="container integrations-capabilities" aria-labelledby="capabilities-title">
        <h2 id="capabilities-title" className="visually-hidden">
          Capabilities
        </h2>
        <div className="capability-grid">
          <article className="capability-card">
            <span className="capability-icon" aria-hidden="true">
              <ImportExportIcon />
            </span>
            <h3>Import and export</h3>
            <p>Bring in Mermaid, PlantUML, draw.io and D2; export SVG, PNG, PDF and Mermaid.</p>
            <AppLink className="capability-link" href="/docs#export">
              Read the export guide →
            </AppLink>
          </article>
          <article className="capability-card">
            <span className="capability-icon" aria-hidden="true">
              <EmbedIcon />
            </span>
            <h3>Embed diagrams anywhere</h3>
            <p>Commit SVGs, paste PNGs, or share view-only links.</p>
            <AppLink className="capability-link" href="/docs#export">
              Read the sharing guide →
            </AppLink>
          </article>
          <article className="capability-card">
            <span className="capability-icon" aria-hidden="true">
              <SyncIcon />
            </span>
            <h3>Keep docs in sync</h3>
            <p>Source travels with exports; agents update diagrams through MCP.</p>
            <AppLink className="capability-link" href="/agents">
              Read the agent guide →
            </AppLink>
          </article>
        </div>
      </section>

      <section className="container integrations-list" id="integrations" aria-labelledby="integrations-title">
        <h2 id="integrations-title">Popular integrations</h2>
        <ul className="integration-grid" role="list">
          {POPULAR.map((item) => (
            <li className="integration-card" key={item.name}>
              <div className="integration-head">
                <AppMark name={item.name} />
                <h3>{item.name}</h3>
                <span className={`integration-badge integration-badge-${item.availability.toLowerCase()}`}>
                  {item.availability}
                </span>
              </div>
              <p>{item.detail}</p>
              <AppLink className="integration-link" href={item.href}>
                Open guide →
              </AppLink>
            </li>
          ))}
        </ul>

        <h2 className="integrations-more-title">More integrations</h2>
        <ul className="integration-rows" role="list">
          {MORE.map((item) => (
            <li className="integration-row" key={item.name}>
              <div className="integration-row-main">
                <AppMark name={item.name} className="app-mark app-mark-small" />
                <div>
                  <h3>{item.name}</h3>
                  <p>{item.detail}</p>
                </div>
              </div>
              <span className={`integration-badge integration-badge-${item.availability.toLowerCase()}`}>
                {item.availability}
              </span>
              <AppLink className="integration-link" href={item.href}>
                {item.availability === "Planned" ? "Learn more →" : "Open guide →"}
              </AppLink>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}