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
      <section
        className="mk-hero relative isolate overflow-clip py-24 pb-[88px] border-b border-[var(--border)] max-[640px]:py-16 max-[640px]:pb-18"
        aria-labelledby="hero-title"
      >
        <div
          className="absolute inset-0 -z-20 pointer-events-none bg-[url('/images/home-mountains.png')] bg-center bg-cover opacity-100 [mask-image:linear-gradient(to_bottom,black_0%,black_94%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_0%,black_94%,transparent_100%)]"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 -z-10 pointer-events-none bg-[linear-gradient(90deg,color-mix(in_srgb,var(--bg)_88%,transparent)_0%,color-mix(in_srgb,var(--bg)_76%,transparent)_20%,color-mix(in_srgb,var(--bg)_52%,transparent)_34%,color-mix(in_srgb,var(--bg)_24%,transparent)_48%,transparent_64%),linear-gradient(180deg,transparent_0%,color-mix(in_srgb,var(--bg)_6%,transparent)_72%,color-mix(in_srgb,var(--bg)_22%,transparent)_100%)] max-[1050px]:bg-[linear-gradient(180deg,color-mix(in_srgb,var(--bg)_88%,transparent)_0%,color-mix(in_srgb,var(--bg)_76%,transparent)_18%,color-mix(in_srgb,var(--bg)_48%,transparent)_35%,color-mix(in_srgb,var(--bg)_22%,transparent)_500px,transparent_720px)]"
          aria-hidden="true"
        />
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1520px] max-[640px]:w-[calc(100%_-_32px)] mk-hero-grid grid grid-cols-[minmax(0,0.34fr)_minmax(0,0.66fr)] gap-10 items-center max-[1050px]:grid-cols-1">
          <div className="mk-hero-copy grid gap-5 min-w-0">
            <p className="mk-eyebrow inline-flex items-center gap-2 py-[5px] px-[13px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-[12.5px] font-[520] tracking-[0.01em] w-fit">
              Diagrams for a clearer world.
            </p>
            <h1
              id="hero-title"
              className="text-[clamp(34px,5vw,56px)] font-bold tracking-[-0.045em] leading-[1.02]"
            >
              Give your AI agent
              <br />
              a tool to draw any diagram.
            </h1>
            <p className="mk-lead text-[clamp(15px,1.3vw,18px)] leading-[1.6] text-[var(--text)] max-w-[34em]">
              One language for every kind of diagram. Create, edit, validate, and export diagrams with your favourite AI agent - from architecture and sequences to mind maps and schemas.
            </p>
            <div className="mk-hero-actions flex flex-wrap gap-3 mt-1">
              <AppLink className="btn btn-primary btn-lg min-w-[168px] w-auto" href="/agents">
                Set up your AI agent
              </AppLink>
              <AppLink className="btn btn-outline btn-lg min-w-[168px] w-auto bg-[var(--surface)]" href="/editor">
                Open editor
              </AppLink>
            </div>
          </div>
          <div className="mk-hero-demo min-w-0 [&_.sheet]:w-full">
            <LiveExample />
          </div>
        </div>
      </section>

      <section className="mk-strip border-y border-[var(--border)] py-6 bg-[color-mix(in_srgb,var(--surface)_72%,transparent)]" aria-label="Works with your workflow">
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] mk-strip-inner flex items-center gap-6 flex-wrap justify-between">
          <p className="mk-strip-label font-mono text-[11.5px] font-[520] tracking-[0.08em] uppercase text-[var(--text-faint)]">
            Works with your workflow
          </p>
          <ul className="mk-strip-items list-none m-0 p-0 flex flex-wrap gap-[10px]">
            {WORKFLOWS.map(({ label, icon }) => (
              <li
                key={label}
                className="mk-strip-item inline-flex items-center gap-2 py-2 px-[14px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-[13px] font-[550] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] [&>svg]:w-4 [&>svg]:h-4 [&>svg]:flex-none [&>svg]:text-[var(--accent)]"
              >
                {icon}
                <span className="leading-none">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mk-features py-24 border-b border-[var(--border)] max-[640px]:py-18" aria-labelledby="features-title">
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)]">
          <div className="mk-section-head grid gap-[14px] max-w-[44em] mb-10">
            <h2 id="features-title" className="text-[clamp(26px,3vw,40px)] font-semibold tracking-[-0.035em]">
              Everything you need to keep diagrams in sync
            </h2>
            <p className="text-[var(--text-muted)] text-[17px] leading-[1.6]">One source of truth, rendered everywhere you work.</p>
          </div>
          <div className="mk-feature-grid grid grid-cols-4 gap-5 max-[760px]:grid-cols-2 max-[640px]:grid-cols-1 max-[640px]:gap-[10px]">
            {FEATURES.map(({ title, description, Art }) => (
              <article
                key={title}
                className="mk-feature-card grid gap-[14px] content-start p-[18px] border border-[var(--border)] rounded-xl bg-[var(--surface)] shadow-[var(--shadow)] min-w-0 max-[640px]:grid-cols-[52px_minmax(0,1fr)_20px] max-[640px]:grid-rows-[auto_auto] max-[640px]:items-center max-[640px]:gap-x-3 max-[640px]:gap-y-1 max-[640px]:p-3 max-[640px]:py-[12px] max-[640px]:px-[14px]"
              >
                <div className="mk-feature-art rounded-[10px] overflow-hidden border border-[var(--border)] bg-[var(--surface-2)] max-[640px]:col-start-1 max-[640px]:row-span-2 max-[640px]:self-center max-[640px]:w-[52px] max-[640px]:h-[52px] max-[640px]:border-0 max-[640px]:bg-transparent [&>svg]:w-full [&>svg]:h-auto [&>svg]:block max-[640px]:[&>svg]:w-[52px] max-[640px]:[&>svg]:h-[52px]">
                  <Art />
                </div>
                <h3 className="text-[17px] font-[620] tracking-[-0.01em] max-[640px]:col-start-2 max-[640px]:row-start-1 max-[640px]:min-w-0 max-[640px]:text-[15px]">{title}</h3>
                <p className="text-[var(--text-muted)] text-[14px] leading-[1.55] max-[640px]:col-start-2 max-[640px]:row-start-2 max-[640px]:min-w-0 max-[640px]:text-[13px] max-[640px]:leading-[1.4]">{description}</p>
                <span className="mk-feature-arrow hidden max-[640px]:block max-[640px]:col-start-3 max-[640px]:row-span-2 max-[640px]:self-center text-[var(--text-faint)] text-[16px] leading-none" aria-hidden="true">
                  →
                </span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-agents py-24 border-b border-[var(--border)] bg-[var(--surface)] max-[640px]:py-18" aria-labelledby="agents-title">
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] mk-agents-grid grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-12 items-center max-[900px]:grid-cols-1">
          <div className="mk-agents-copy grid gap-[18px] min-w-0">
            <p className="mk-eyebrow inline-flex items-center gap-2 py-[5px] px-[13px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-[12.5px] font-[520] tracking-[0.01em] w-fit">
              AI that diagrams with you
            </p>
            <h2 id="agents-title" className="text-[clamp(30px,3.6vw,46px)] font-bold tracking-[-0.04em] leading-[1.05]">
              Turn ideas into diagrams
            </h2>
            <p className="mk-lead text-[17px] leading-[1.6] text-[var(--text-muted)] max-w-[34em]">
              Describe a change in natural language. Agents propose edits against the same source of truth, with validation before anything is saved.
            </p>
            <div className="mk-hero-actions flex flex-wrap gap-3 mt-1">
              <AppLink className="btn btn-primary btn-lg min-w-[168px] w-auto" href="/editor">
                Get started
              </AppLink>
              <AppLink className="btn btn-outline btn-lg min-w-[168px] w-auto" href="/agents">
                See how it works
              </AppLink>
            </div>
          </div>
          <div className="mk-agents-visual min-w-0 [&>svg]:w-full [&>svg]:h-auto [&>svg]:rounded-xl [&>svg]:shadow-[var(--shadow)]">
            <AgentPreviewArt />
          </div>
        </div>
      </section>
    </main>
  );
}