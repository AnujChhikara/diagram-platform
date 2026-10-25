import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { LiveExample } from "./LiveExample.tsx";
import { PricingSection } from "../pricing/PricingPage.tsx";
import { DIAGRAM_TEMPLATES } from "../templates/catalog.ts";
import { TemplatePreview } from "../templates/TemplatesPage.tsx";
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

const INTEGRATIONS_ROW = [
  { name: "GitHub", file: "/images/integrations/github-icon.svg" },
  { name: "Notion", file: "/images/integrations/notion-icon.svg" },
  { name: "Google Docs", file: "/images/integrations/google-docs.svg" },
  { name: "VS Code", file: "/images/integrations/visual-studio-code.svg" },
];

export function HomePage() {
  usePageMeta("dg: diagrams you write as text");

  const previewTemplates = DIAGRAM_TEMPLATES.slice(0, 4);

  return (
    <main id="main">
      <section
        className="mk-hero relative isolate overflow-clip py-24 pb-[110px] border-b border-[var(--border)] max-[640px]:py-16 max-[640px]:pb-24"
        aria-labelledby="hero-title"
      >
        <div
          className="absolute inset-0 -z-20 pointer-events-none bg-[url('/images/home-mountains.png')] bg-no-repeat bg-[position:center_bottom] bg-[size:100%_auto] max-[768px]:bg-cover max-[768px]:bg-[position:center_bottom] [mask-image:linear-gradient(to_bottom,black_0%,black_88%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_0%,black_88%,transparent_100%)]"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 -z-10 pointer-events-none bg-[linear-gradient(180deg,var(--bg)_0%,color-mix(in_srgb,var(--bg)_85%,transparent)_28%,color-mix(in_srgb,var(--bg)_40%,transparent)_60%,transparent_82%,var(--bg)_100%)]"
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

      <section className="mk-strip border-b border-[var(--border)] py-14 bg-[var(--surface)]" aria-label="Integrations workflow strip">
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] flex flex-col items-center text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-8">
            Integrates with your workflow
          </p>
          <div className="w-full grid grid-cols-4 max-[899px]:grid-cols-2 gap-8 items-center justify-items-center mb-6">
            {INTEGRATIONS_ROW.map(({ name, file }) => (
              <AppLink
                key={name}
                href="/integrations"
                className="group flex items-center justify-center gap-3.5 no-underline text-[var(--text)] hover:opacity-85 transition-opacity py-2"
              >
                <span className="flex items-center justify-center w-10 h-10 rounded-lg bg-white shadow-sm p-1.5 flex-none">
                  <img src={file} alt="" className="w-7 h-7 object-contain block" />
                </span>
                <span className="text-[21px] font-semibold tracking-[-0.02em] text-[var(--text)]">
                  {name}
                </span>
              </AppLink>
            ))}
          </div>
          <p className="text-xs text-[var(--text-faint)] m-0 max-w-md">
            Exports, embeds, and agent workflows. Availability varies by tool.
          </p>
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

      <section className="mk-templates py-24 border-b border-[var(--border)]" aria-labelledby="templates-preview-title">
        <div className="mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)]">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2">
                Get started quickly
              </p>
              <h2 id="templates-preview-title" className="text-[clamp(26px,3vw,38px)] font-semibold tracking-[-0.035em] m-0">
                Ready-to-use diagram templates
              </h2>
            </div>
            <AppLink href="/templates" className="btn btn-outline font-medium text-sm">
              Browse all templates →
            </AppLink>
          </div>

          <div className="grid grid-cols-4 gap-5 max-[960px]:grid-cols-2 max-[640px]:grid-cols-1">
            {previewTemplates.map((template) => (
              <AppLink
                key={template.id}
                href="/templates"
                className="group border border-[var(--border)] rounded-xl bg-[var(--surface)] p-4 flex flex-col justify-between no-underline text-[var(--text)] hover:border-[var(--border-strong)] hover:shadow-md transition-all"
              >
                <div>
                  <TemplatePreview template={template} />
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-[var(--accent)] uppercase tracking-wider">
                      {template.category}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[var(--text)] mb-1 group-hover:text-[var(--accent)] transition-colors">
                    {template.title}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed m-0 line-clamp-2">
                    {template.description}
                  </p>
                </div>
              </AppLink>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="scroll-mt-[var(--header-height)]">
        <PricingSection />
      </section>
    </main>
  );
}
