import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";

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

const INTEGRATION_ICONS: Record<string, string> = {
  GitHub: "/images/integrations/github-icon.svg",
  Notion: "/images/integrations/notion-icon.svg",
  Slack: "/images/integrations/slack-icon.svg",
  Figma: "/images/integrations/figma.svg",
  Linear: "/images/integrations/linear-icon.svg",
  Jira: "/images/integrations/jira.svg",
  Confluence: "/images/integrations/confluence.svg",
  "Google Drive": "/images/integrations/google-drive.svg",
  Drive: "/images/integrations/google-drive.svg",
  "Google Docs": "/images/integrations/google-docs.svg",
  "Microsoft Teams": "/images/integrations/microsoft-teams.svg",
  "VS Code": "/images/integrations/visual-studio-code.svg",
  ClickUp: "/images/integrations/clickup-icon.svg",
};

function AppMark({ name, className = "app-mark" }: { name: string; className?: string }) {
  const small = className.includes("app-mark-small");
  const src = INTEGRATION_ICONS[name];
  return (
    <svg className={`${className} ${small ? "w-[30px] h-[30px]" : "w-9 h-9"} flex-none`} viewBox="0 0 40 40" role="img" aria-label={`${name} app mark`}>
      <rect x="2" y="2" width="36" height="36" rx="11" className="app-mark-bg fill-white stroke-[var(--border-strong)] stroke-1" />
      {src ? (
        <image href={src} x="8" y="8" width="24" height="24" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${name} logo`} />
      ) : null}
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

const CONTAINER = "mx-auto w-[min(1200px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)]";

const badgeColor = (availability: Integration["availability"]): string => {
  if (availability === "Guide") return "text-[#1f6b3a] border-[rgba(31,107,58,0.3)] bg-[rgba(31,107,58,0.08)]";
  if (availability === "MCP") return "text-[#1f4f8a] border-[rgba(31,79,138,0.3)] bg-[rgba(31,79,138,0.08)]";
  return "text-[var(--text-faint)]";
};

export function IntegrationsPage() {
  usePageMeta("Integrations · dg", "Connect dg to your stack.");

  return (
    <main id="main" className="integrations-page pb-16">
      <section className="integrations-hero relative overflow-hidden pt-[88px] max-[720px]:pt-[88px] min-[721px]:pt-[104px] pb-20">
        <div className={`integrations-hero-grid ${CONTAINER} relative grid grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-10 items-center max-[900px]:grid-cols-1`}>
          <div className="integrations-hero-copy">
            <p className="eyebrow">Integrations</p>
            <h1 className="text-[clamp(34px,5vw,56px)] tracking-[-0.04em] leading-[1.05] mt-[10px] mb-4">Connect dg to your stack.</h1>
            <p className="lead">
              Export, share and automate diagrams across docs, wikis and AI workflows. Guides show what works today; planned connectors are marked clearly.
            </p>
            <div className="integrations-actions flex flex-wrap gap-3 mt-5">
              <a className="btn btn-primary" href="#integrations">
                Browse all integrations
              </a>
              <AppLink className="btn" href="/docs">
                View docs
              </AppLink>
            </div>
          </div>
          <div className="integrations-hub" aria-hidden="true">
            <svg viewBox="0 0 320 320" className="integrations-hub-svg w-full h-auto block" role="img" aria-label="dg connected to your tools">
              <defs>
                <radialGradient id="hub-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.9)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0)" />
                </radialGradient>
              </defs>
              <g className="hub-lines [&>line]:stroke-[var(--border-strong)] [&>line]:stroke-1 [&>line]:opacity-70">
                {HUB_TOOLS.map((_, index) => {
                  const angle = (index / HUB_TOOLS.length) * Math.PI * 2 - Math.PI / 2;
                  const x = 160 + Math.cos(angle) * 124;
                  const y = 160 + Math.sin(angle) * 124;
                  return <line key={index} x1="160" y1="160" x2={x} y2={y} />;
                })}
              </g>
              <circle cx="160" cy="160" r="44" className="hub-center fill-[var(--surface)] stroke-[var(--border-strong)] stroke-[1.5]" />
              <text x="160" y="168" textAnchor="middle" className="hub-center-text text-[20px] font-bold fill-[var(--text)]">
                dg
              </text>
              {HUB_TOOLS.map((tool, index) => {
                const angle = (index / HUB_TOOLS.length) * Math.PI * 2 - Math.PI / 2;
                const x = 160 + Math.cos(angle) * 124;
                const y = 160 + Math.sin(angle) * 124;
                return (
                  <g key={tool} transform={`translate(${x}, ${y})`}>
                    <rect x="-28" y="-28" width="56" height="56" rx="16" className="hub-tile fill-white stroke-[var(--border-strong)] stroke-[1.2]" />
                    {INTEGRATION_ICONS[tool] ? <image href={INTEGRATION_ICONS[tool]} x="-14" y="-24" width="28" height="28" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${tool} logo`} /> : null}
                    <text y="16" textAnchor="middle" className="hub-tile-text text-[9px] fill-black">
                      {tool}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </section>

      <section className={`integrations-capabilities ${CONTAINER} py-12`} aria-labelledby="capabilities-title">
        <h2 id="capabilities-title" className="visually-hidden">
          Capabilities
        </h2>
        <div className="capability-grid grid grid-cols-3 gap-4 max-[900px]:grid-cols-1">
          <article className="capability-card p-[22px] border border-[var(--border)] rounded-[14px] bg-[var(--surface)] grid gap-2.5">
            <span className="capability-icon w-10 h-10 grid place-items-center rounded-xl bg-[var(--surface-2)] text-[var(--text)] [&>svg]:w-[22px] [&>svg]:h-[22px]" aria-hidden="true">
              <ImportExportIcon />
            </span>
            <h3 className="text-lg m-0">Import and export</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Bring in Mermaid, PlantUML, draw.io and D2; export SVG, PNG, PDF and Mermaid.</p>
            <AppLink className="capability-link text-sm font-semibold" href="/docs#export">
              Read the export guide →
            </AppLink>
          </article>
          <article className="capability-card p-[22px] border border-[var(--border)] rounded-[14px] bg-[var(--surface)] grid gap-2.5">
            <span className="capability-icon w-10 h-10 grid place-items-center rounded-xl bg-[var(--surface-2)] text-[var(--text)] [&>svg]:w-[22px] [&>svg]:h-[22px]" aria-hidden="true">
              <EmbedIcon />
            </span>
            <h3 className="text-lg m-0">Embed diagrams anywhere</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Commit SVGs, paste PNGs, or share view-only links.</p>
            <AppLink className="capability-link text-sm font-semibold" href="/docs#export">
              Read the sharing guide →
            </AppLink>
          </article>
          <article className="capability-card p-[22px] border border-[var(--border)] rounded-[14px] bg-[var(--surface)] grid gap-2.5">
            <span className="capability-icon w-10 h-10 grid place-items-center rounded-xl bg-[var(--surface-2)] text-[var(--text)] [&>svg]:w-[22px] [&>svg]:h-[22px]" aria-hidden="true">
              <SyncIcon />
            </span>
            <h3 className="text-lg m-0">Keep docs in sync</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Source travels with exports; agents update diagrams through MCP.</p>
            <AppLink className="capability-link text-sm font-semibold" href="/agents">
              Read the agent guide →
            </AppLink>
          </article>
        </div>
      </section>

      <section className={`integrations-list ${CONTAINER} pt-16 pb-0`} id="integrations" aria-labelledby="integrations-title">
        <h2 id="integrations-title" className="text-[clamp(22px,3vw,28px)] m-0 mb-4">Popular integrations</h2>
        <ul className="integration-grid grid grid-cols-4 gap-4 list-none m-0 mb-2 p-0 max-[900px]:grid-cols-2 max-[640px]:grid-cols-1" role="list">
          {POPULAR.map((item) => (
            <li className="integration-card p-[18px] border border-[var(--border)] rounded-xl bg-[var(--surface)] grid gap-2.5" key={item.name}>
              <div className="integration-head flex items-center justify-between gap-2">
                <AppMark name={item.name} />
                <h3 className="flex-1 text-base m-0">{item.name}</h3>
                <span className={`integration-badge text-[11px] px-2 py-[3px] rounded-full border border-[var(--border)] text-[var(--text-muted)] bg-[var(--surface-2)] whitespace-nowrap ${badgeColor(item.availability)}`}>
                  {item.availability}
                </span>
              </div>
              <p className="text-[var(--text-muted)] text-[13.5px] m-0 leading-[1.45]">{item.detail}</p>
              <AppLink className="integration-link text-[13.5px] font-semibold" href={item.href}>
                Open guide →
              </AppLink>
            </li>
          ))}
        </ul>

        <h2 className="integrations-more-title mt-16 text-[clamp(22px,3vw,28px)] m-0 mb-4">More integrations</h2>
        <ul className="integration-rows list-none m-0 p-0 grid gap-3" role="list">
          {MORE.map((item) => (
            <li className="integration-row grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 items-center p-4 border border-[var(--border)] rounded-xl bg-[var(--surface)] max-[640px]:grid-cols-1" key={item.name}>
              <div className="integration-row-main flex items-center gap-3 min-w-0">
                <AppMark name={item.name} className="app-mark app-mark-small" />
                <div>
                  <h3 className="text-base m-0 mb-1">{item.name}</h3>
                  <p className="text-[var(--text-muted)] text-[13.5px] m-0">{item.detail}</p>
                </div>
              </div>
              <span className={`integration-badge text-[11px] px-2 py-[3px] rounded-full border border-[var(--border)] text-[var(--text-muted)] bg-[var(--surface-2)] whitespace-nowrap ${badgeColor(item.availability)}`}>
                {item.availability}
              </span>
              <AppLink className="integration-link text-[13.5px] font-semibold" href={item.href}>
                {item.availability === "Planned" ? "Learn more →" : "Open guide →"}
              </AppLink>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}