import { AppLink } from "../../components/AppLink.tsx";
import { GithubIcon } from "../../components/Icons.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { LiveExample } from "./LiveExample.tsx";
import {
  AgentPreviewArt,
  AiWorkflowsArt,
  CrispExportsArt,
  ReusableModelsArt,
  TeamCollaborationArt,
} from "../../components/MockupArt.tsx";
import "../../styles/marketing.css";

const FEATURES = [
  {
    title: "Reusable models",
    description:
      "Name the parts of a system once. Sequences, architecture, and schema views stay consistent as the source changes.",
    Art: ReusableModelsArt,
  },
  {
    title: "AI workflows",
    description:
      "Agents read the source, propose edits, and validate before anything is saved.",
    Art: AiWorkflowsArt,
  },
  {
    title: "Crisp exports",
    description:
      "Copy a high-resolution PNG for Google Docs, commit SVG beside Markdown, or download for slides.",
    Art: CrispExportsArt,
  },
  {
    title: "Team collaboration",
    description:
      "Shared workspaces and history are available today. Live comments and presence are planned.",
    Art: TeamCollaborationArt,
  },
];

const WORKFLOWS = [
  {
    label: "Markdown",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 13h8M8 17h5" />
      </svg>
    ),
  },
  {
    label: "GitHub",
    icon: <GithubIcon />,
  },
  {
    label: "Google Docs",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 12h8M8 16h8M8 20h5" />
      </svg>
    ),
  },
  {
    label: "MCP",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2v4M8 6h8v4a4 4 0 0 1-8 0V6zM12 14v8" />
      </svg>
    ),
  },
  {
    label: "AI agents",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="8" width="16" height="12" rx="3" />
        <path d="M12 8V4M8 4h8" />
        <circle cx="9" cy="14" r="1.2" fill="currentColor" />
        <circle cx="15" cy="14" r="1.2" fill="currentColor" />
      </svg>
    ),
  },
  {
    label: "CLI",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 9l3 3-3 3M13 15h4" />
      </svg>
    ),
  },
];

export function HomePage() {
  usePageMeta("dg: diagrams you write as text");
  return (
    <main id="main">
      <section className="mk-hero" aria-labelledby="hero-title">
        <div className="container mk-hero-grid">
          <div className="mk-hero-copy">
            <p className="mk-eyebrow">Diagrams for a clearer world.</p>
            <h1 id="hero-title">
              Give your AI agent
              <br />
              a tool to draw any diagram.
            </h1>
            <p className="mk-lead">
              One language for every kind of diagram. Create, edit, validate, and export diagrams with your favourite AI agent—from architecture and sequences to mind maps and schemas.
            </p>
            <div className="mk-hero-actions">
              <AppLink className="btn btn-primary btn-lg" href="/agents">
                Set up your AI agent
              </AppLink>
              <AppLink className="btn btn-outline btn-lg" href="/editor">
                Open editor
              </AppLink>
            </div>
          </div>
          <div className="mk-hero-demo" id="demo">
            <LiveExample />
          </div>
        </div>
      </section>

      <section className="mk-strip" aria-label="Works with your workflow">
        <div className="container mk-strip-inner">
          <p className="mk-strip-label">Works with your workflow</p>
          <ul className="mk-strip-items">
            {WORKFLOWS.map(({ label, icon }) => (
              <li key={label} className="mk-strip-item">
                {icon}
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mk-features" aria-labelledby="features-title">
        <div className="container">
          <div className="mk-section-head">
            <h2 id="features-title">Everything you need to keep diagrams in sync</h2>
            <p>One source of truth, rendered everywhere you work.</p>
          </div>
          <div className="mk-feature-grid">
            {FEATURES.map(({ title, description, Art }) => (
              <article key={title} className="mk-feature-card">
                <div className="mk-feature-art">
                  <Art />
                </div>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className="mk-feature-arrow" aria-hidden="true">→</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-agents" aria-labelledby="agents-title">
        <div className="container mk-agents-grid">
          <div className="mk-agents-copy">
            <p className="mk-eyebrow">AI that diagrams with you</p>
            <h2 id="agents-title">Turn ideas into diagrams</h2>
            <p className="mk-lead">
              Describe a change in natural language. Agents propose edits against the same source of truth, with validation before anything is saved.
            </p>
            <div className="mk-hero-actions">
              <AppLink className="btn btn-primary btn-lg" href="/editor">
                Get started
              </AppLink>
              <AppLink className="btn btn-outline btn-lg" href="/agents">
                See how it works
              </AppLink>
            </div>
          </div>
          <div className="mk-agents-visual">
            <AgentPreviewArt />
          </div>
        </div>
      </section>
    </main>
  );
}