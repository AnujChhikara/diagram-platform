import { AppLink } from "../../components/AppLink.tsx";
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

export function HomePage() {
  usePageMeta("dg: diagrams you write as text");
  return (
    <main id="main">
      <section className="mk-hero" aria-labelledby="hero-title">
        <div className="container mk-hero-grid">
          <div className="mk-hero-copy">
            <p className="mk-eyebrow">Diagrams for a clearer world.</p>
            <h1 id="hero-title">
              Create once.
              <br />
              Keep every diagram
              <br />
              in sync.
            </h1>
            <p className="mk-lead">
              Design, publish, and maintain beautiful diagrams from a single source of truth — across docs, wikis, AI agents, and your workflows.
            </p>
            <div className="mk-hero-actions">
              <AppLink className="btn btn-primary btn-lg" href="/editor">
                Get started →
              </AppLink>
              <AppLink className="btn btn-outline btn-lg" href="#demo">
                See how it works
              </AppLink>
            </div>
            <p className="mk-hero-note">
              Shared workspaces and history are available; live comments and presence are planned.
            </p>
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
            <li>Markdown</li>
            <li>GitHub</li>
            <li>Google Docs</li>
            <li>MCP</li>
            <li>AI agents</li>
            <li>CLI</li>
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