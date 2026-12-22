import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Download, HardDrive, ShieldCheck, Terminal } from "lucide-react";
import { AppLink } from "../../components/AppLink.tsx";
import { Skeleton } from "../../components/Loading.tsx";
import {
  AgentPreviewArt,
  AiWorkflowsArt,
  CrispExportsArt,
  ReusableModelsArt,
} from "../../components/MockupArt.tsx";
import { paths } from "../../app/paths.ts";
import { usePageMeta } from "../../app/meta.ts";
import { useScheme } from "../../app/use-scheme.ts";
import { renderDiagram, svgUrl, type Files } from "../../shared/api.ts";
import { dependencies } from "../../shared/deps.ts";
import { stageEditorHandoff } from "../../shared/ui.ts";
import { DIAGRAM_TEMPLATES, type DiagramTemplate } from "../templates/catalog.ts";
import { LiveExample } from "./LiveExample.tsx";

const FEATURES = [
  {
    title: "Reusable models",
    description:
      "Name the parts of a system once. Sequences, architecture, and schema views stay consistent as your plain-text source changes.",
    Art: ReusableModelsArt,
  },
  {
    title: "Crisp portable exports",
    description:
      "Export sharp SVG, high-resolution PNG, PDF, Mermaid, or raw .dg files straight from the browser — ready for docs, slides, and Git.",
    Art: CrispExportsArt,
  },
  {
    title: "Optional local MCP",
    description:
      "Run the self-hosted stdio MCP server on your machine so desktop AI agents can draft, validate, and render diagrams locally.",
    Art: AiWorkflowsArt,
  },
];

const LOCAL_PILLARS = [
  {
    Icon: ShieldCheck,
    title: "Private by default",
    description: "Your browser renders each diagram on this device. No uploads or tracking.",
    tone: "default" as const,
  },
  {
    Icon: Download,
    title: "Portable by default",
    description: "Download .dg source files or export SVG, PNG, PDF, and Mermaid anytime with no lock-in.",
    tone: "default" as const,
  },
  {
    Icon: AlertTriangle,
    title: "Keep a backup",
    description: "Clearing site data deletes local diagrams. Download your .dg files before switching browsers or devices.",
    tone: "warning" as const,
  },
];

const CONTAINER = "mx-auto w-[calc(100%-48px)] max-w-[1520px] max-[640px]:w-[calc(100%-32px)]";

function LocalTemplatePreview({ template }: { template: DiagramTemplate }) {
  const scheme = useScheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const render = useQuery({
    queryKey: ["public", "home-template", template.id, scheme],
    queryFn: ({ signal }) => renderDiagram(template.files as Files, template.entry, scheme, signal),
    enabled: visible,
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => {
    const svg = render.data?.svg;
    if (!svg) {
      setUrl(undefined);
      return;
    }
    const next = svgUrl(svg);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [render.data]);

  const loading = !render.data && render.status !== "error";
  const failed = render.status === "error" || (render.isSuccess && !render.data?.svg);

  return (
    <div
      ref={containerRef}
      aria-busy={loading ? "true" : "false"}
      className="relative aspect-[16/10] w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] overflow-hidden grid place-items-center p-3"
    >
      {url ? (
        <img
          src={url}
          alt={`${template.title} diagram preview`}
          loading="lazy"
          decoding="async"
          className="absolute inset-3 w-[calc(100%-24px)] h-[calc(100%-24px)] object-contain block"
        />
      ) : null}
      {loading ? (
        <div className="absolute inset-0 p-3" role="status">
          <Skeleton className="w-full h-full rounded-[var(--radius-sm)]" />
          <span className="visually-hidden">Loading preview…</span>
        </div>
      ) : null}
      {failed ? (
        <div className="absolute inset-0 grid place-items-center p-3 text-center text-[13px] text-[var(--text-muted)]" role="alert">
          Preview unavailable
        </div>
      ) : null}
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  usePageMeta(
    "dg: local diagrams you write as text",
    "Write sequence, flow, architecture, and schema diagrams as plain text in your browser. No account or backend required — export SVG, PNG, PDF, and .dg files, with optional local stdio MCP.",
  );

  const previewTemplates = DIAGRAM_TEMPLATES.slice(0, 4);

  const openTemplate = (template: DiagramTemplate): void => {
    stageEditorHandoff(
      template.entry,
      template.files[template.entry] ?? "",
      dependencies(template.files as Files, template.entry),
    );
    navigate(paths.editor);
  };

  return (
    <main id="main">
      <section
        className="mk-hero relative isolate overflow-clip py-20 pb-32 max-[640px]:py-12 max-[640px]:pb-24"
        aria-labelledby="hero-title"
      >
        <div
          className="absolute inset-0 -z-20 pointer-events-none opacity-25 bg-[url('/images/home-mountains.png')] [filter:var(--footer-mountain-filter)] bg-[length:100%_auto] bg-[position:center_bottom] bg-no-repeat max-[768px]:bg-[size:auto_65%] max-[768px]:bg-[position:center_bottom]"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 -z-10 pointer-events-none bg-[linear-gradient(180deg,var(--bg)_0%,color-mix(in_srgb,var(--bg)_78%,transparent)_28%,transparent_72%,var(--surface)_100%)]"
          aria-hidden="true"
        />
        <div className={`${CONTAINER} mk-hero-grid grid grid-cols-[minmax(0,0.36fr)_minmax(0,0.64fr)] gap-10 items-center max-[1050px]:grid-cols-1`}>
          <div className="mk-hero-copy grid gap-5 min-w-0">
            <p className="eyebrow w-fit">
              <span className="w-2 h-2 rounded-full bg-[var(--teal)] flex-none" aria-hidden="true" />
              No account needed
            </p>
            <h1
              id="hero-title"
              className="text-[clamp(34px,4.8vw,56px)] font-bold tracking-[-0.045em] leading-[1.03]"
            >
              Write diagrams as text.
              <br />
              Keep them local.
            </h1>
            <p className="mk-lead text-[clamp(15px,1.25vw,18px)] leading-[1.6] text-[var(--text)] max-w-[36em]">
              Type a few lines and watch your diagram take shape. Your work stays in this browser. Download a copy whenever you like.
            </p>
            <div className="mk-hero-actions flex flex-wrap gap-3 mt-1">
              <AppLink className="btn btn-primary btn-lg min-w-[168px]" href={paths.editor}>
                Open editor
                <ArrowRight aria-hidden="true" />
              </AppLink>
              <AppLink className="btn btn-outline btn-lg min-w-[168px] bg-[var(--surface)]" href={paths.templates}>
                Browse templates
              </AppLink>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-[var(--text-muted)] pt-1">
              <AppLink href={paths.agents} className="inline-flex items-center gap-1.5 text-[var(--text)] no-underline hover:underline font-medium">
                <Terminal className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                Set up local MCP
              </AppLink>
              <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
              <AppLink href={paths.docs} className="text-[var(--text-muted)] no-underline hover:text-[var(--text)] hover:underline">
                Language docs
              </AppLink>
            </div>
          </div>
          <div className="mk-hero-demo min-w-0 pt-2 sm:pt-4 [&_.sheet]:w-full">
            <LiveExample />
          </div>
        </div>
      </section>

      <section className="py-12 bg-[var(--surface)] border-y border-[var(--border)]" aria-label="Local storage and portability">
        <div className={`${CONTAINER} grid grid-cols-3 gap-6 max-[900px]:grid-cols-1`}>
          {LOCAL_PILLARS.map(({ Icon, title, description, tone }) => (
            <div
              key={title}
              className={`flex items-start gap-4 p-5 rounded-[var(--radius-lg)] border ${
                tone === "warning"
                  ? "border-[color-mix(in_srgb,var(--amber)_35%,var(--border))] bg-[var(--amber-soft)]"
                  : "border-[var(--border)] bg-[var(--bg)]"
              }`}
            >
              <span
                className={`inline-grid place-items-center w-10 h-10 rounded-[var(--radius-sm)] flex-none ${
                  tone === "warning"
                    ? "bg-[color-mix(in_srgb,var(--amber)_16%,transparent)] text-[var(--amber)]"
                    : "bg-[var(--surface)] border border-[var(--border)] text-[var(--text)]"
                }`}
                aria-hidden="true"
              >
                <Icon className="w-5 h-5" />
              </span>
              <div className="grid gap-1 min-w-0">
                <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                  {title}
                </h2>
                <p className="text-[13.5px] leading-[1.55] text-[var(--text-muted)]">
                  {description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mk-features py-24 max-[640px]:py-16" aria-labelledby="features-title">
        <div className={CONTAINER}>
          <div className="mk-section-head grid gap-3 max-w-[44em] mb-10">
            <h2 id="features-title" className="text-[clamp(26px,3vw,40px)] font-semibold tracking-[-0.035em]">
              One plain-text source, ready wherever you write
            </h2>
            <p className="text-[var(--text-muted)] text-[17px] leading-[1.6]">
              Everything needed to author, validate, and export diagrams — without leaving your browser or creating an account.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-6 max-[960px]:grid-cols-1">
            {FEATURES.map(({ title, description, Art }) => (
              <article
                key={title}
                className="grid gap-4 content-start p-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] shadow-[var(--shadow)] min-w-0"
              >
                <div className="rounded-[var(--radius)] overflow-hidden border border-[var(--border)] bg-[var(--surface-2)] [&>svg]:w-full [&>svg]:h-auto [&>svg]:block">
                  <Art />
                </div>
                <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                  {title}
                </h3>
                <p className="text-[var(--text-muted)] text-[14.5px] leading-[1.6]">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-templates py-24 bg-[var(--surface)] border-y border-[var(--border)] max-[640px]:py-16" aria-labelledby="templates-preview-title">
        <div className={CONTAINER}>
          <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
            <div className="grid gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] m-0">
                Start fast
              </p>
              <h2 id="templates-preview-title" className="text-[clamp(26px,3vw,38px)] font-semibold tracking-[-0.035em] m-0">
                Ready-to-use diagram templates
              </h2>
            </div>
            <AppLink href={paths.templates} className="btn btn-outline">
              Browse all templates
              <ArrowRight aria-hidden="true" />
            </AppLink>
          </div>

          <div className="grid grid-cols-4 gap-6 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1">
            {previewTemplates.map((template) => (
              <article
                key={template.id}
                className="group border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--bg)] p-4 flex flex-col gap-3.5 min-w-0 hover:border-[var(--border-strong)] transition-colors"
              >
                <LocalTemplatePreview template={template} />
                <div className="grid gap-1.5 grow content-start">
                  <span className="text-xs font-medium text-[var(--text-faint)] uppercase tracking-[0.06em]">
                    {template.category}
                  </span>
                  <h3 className="text-[16.5px] font-semibold text-[var(--text)] leading-snug m-0">
                    {template.title}
                  </h3>
                  <p className="text-[13.5px] text-[var(--text-muted)] leading-[1.5] m-0 line-clamp-2">
                    {template.description}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline w-full mt-auto"
                  onClick={() => openTemplate(template)}
                  aria-label={`Open ${template.title} in editor`}
                >
                  Open in editor
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-agents py-24 max-[640px]:py-16" aria-labelledby="agents-title">
        <div className={`${CONTAINER} grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-12 items-center max-[960px]:grid-cols-1`}>
          <div className="grid gap-5 min-w-0">
            <p className="eyebrow w-fit">
              <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
              Optional · Self-hosted stdio MCP
            </p>
            <h2 id="agents-title" className="text-[clamp(28px,3.6vw,44px)] font-bold tracking-[-0.04em] leading-[1.06]">
              Connect your AI agent locally
            </h2>
            <p className="text-[16.5px] leading-[1.6] text-[var(--text-muted)] max-w-[38em]">
              The browser editor works completely standalone. If you want AI agents to generate, validate, and render diagrams alongside your code, run the optional local stdio MCP server on your own machine.
            </p>
            <ul className="grid gap-2.5 m-0 p-0 list-none text-[14.5px] text-[var(--text-muted)]">
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--teal)] mt-2 flex-none" aria-hidden="true" />
                <span>Communicates over local stdio — no hosted endpoint or API keys from dg</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--teal)] mt-2 flex-none" aria-hidden="true" />
                <span>Uses the same parser, validator, and SVG renderer as this editor</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--teal)] mt-2 flex-none" aria-hidden="true" />
                <span>Pair with local files and Git commits in your existing workflow</span>
              </li>
            </ul>
            <div className="flex flex-wrap gap-3 pt-1">
              <AppLink className="btn btn-primary btn-lg min-w-[168px]" href={paths.agents}>
                Set up local MCP
                <ArrowRight aria-hidden="true" />
              </AppLink>
              <AppLink className="btn btn-outline btn-lg min-w-[148px]" href={paths.docs}>
                Read docs
              </AppLink>
            </div>
          </div>
          <div className="min-w-0 [&>svg]:w-full [&>svg]:h-auto [&>svg]:rounded-[var(--radius-lg)] [&>svg]:shadow-[var(--shadow)]">
            <AgentPreviewArt />
          </div>
        </div>
      </section>

      <section className="pb-24 max-[640px]:pb-16" aria-labelledby="local-cta-title">
        <div className={CONTAINER}>
          <div className="flex flex-wrap items-center justify-between gap-6 p-6 sm:p-10 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow)]">
            <div className="grid gap-2 max-w-[44em] min-w-0">
              <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-muted)]">
                <HardDrive className="w-4 h-4 text-[var(--amber)]" aria-hidden="true" />
                Saved locally in this browser
              </div>
              <h2 id="local-cta-title" className="text-[clamp(22px,2.4vw,30px)] font-semibold tracking-[-0.03em] text-[var(--text)]">
                Ready to sketch your next diagram?
              </h2>
              <p className="text-[14.5px] leading-[1.6] text-[var(--text-muted)]">
                Open the editor and start writing right away. Remember to export <code>.dg</code>, SVG, PNG, or PDF backups before clearing browser data.{" "}
                <AppLink href={paths.privacy} className="text-[var(--text)] underline">
                  Privacy notice
                </AppLink>
              </p>
            </div>
            <div className="flex flex-wrap gap-3 flex-none">
              <AppLink className="btn btn-primary btn-lg" href={paths.editor}>
                Open editor
              </AppLink>
              <AppLink className="btn btn-outline btn-lg" href={paths.templates}>
                Templates
              </AppLink>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
