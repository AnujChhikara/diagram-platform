import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppLink } from "../../components/AppLink.tsx";
import { ReusableModelsArt, CrispExportsArt, TeamCollaborationArt } from "../../components/MockupArt.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { useScheme } from "../../app/use-scheme.ts";
import { renderDiagram, svgUrl, type Files } from "../../shared/api.ts";
import { stageEditorHandoff } from "../../shared/ui.ts";
import { dependencies } from "../../shared/deps.ts";
import { DIAGRAM_TEMPLATES, type DiagramTemplate } from "./catalog.ts";

const FILTERS = ["All", "Architecture", "Data", "Infrastructure", "Application", "Security", "Product", "Team"] as const;

function TemplatePreview({ template }: { template: DiagramTemplate }) {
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
    queryKey: ["public", template.id, scheme],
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
    <div className="template-thumb relative aspect-[4/3] min-h-[160px] bg-[var(--surface-2)] overflow-hidden grid place-items-center" ref={containerRef} aria-busy={loading ? "true" : "false"}>
      {url ? <img className="w-full h-full object-contain block" src={url} alt={`${template.title} diagram preview`} loading="lazy" decoding="async" /> : null}
      {loading ? <div className="template-thumb-state template-thumb-loading absolute inset-0 grid place-items-center text-[13px] text-[var(--text-muted)] bg-[var(--surface-2)]" role="status">Loading preview…</div> : null}
      {failed ? <div className="template-thumb-state template-thumb-error absolute inset-0 grid place-items-center text-[13px] text-[var(--text-muted)] bg-[var(--surface-2)]" role="alert">Preview unavailable</div> : null}
    </div>
  );
}

export function TemplatesPage() {
  usePageMeta("Templates · dg", "Start faster with beautiful diagram templates.");
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<(typeof FILTERS)[number]>("All");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return DIAGRAM_TEMPLATES.filter((template) => {
      const categoryMatch =
        category === "All" ||
        template.category === category ||
        template.tags.some((tag) => tag.toLowerCase() === category.toLowerCase());
      const searchMatch =
        query === "" ||
        [template.title, template.description, template.category, ...template.tags].some((value) =>
          value.toLowerCase().includes(query),
        );
      return categoryMatch && searchMatch;
    });
  }, [search, category]);

  const useTemplate = (template: DiagramTemplate): void => {
    stageEditorHandoff(template.entry, template.files[template.entry] ?? "", dependencies(template.files as Files, template.entry));
    navigate("/editor");
  };

  return (
    <main id="main" className="templates-page pb-16">
      <section className="templates-hero relative overflow-hidden pt-[72px] pb-14">
        <div className="container templates-hero-grid mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)] grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-8 items-center max-[640px]:grid-cols-1">
          <div className="templates-hero-copy">
            <p className="eyebrow">Templates</p>
            <h1 className="text-[clamp(34px,5vw,56px)] tracking-[-0.04em] leading-[1.05] mt-[10px] mb-4">Start faster with beautiful templates.</h1>
            <p className="lead">
              Architecture, workflow, cloud and database starters with real diagrams. Pick one, edit the text, and keep it in sync.
            </p>
          </div>
          <div className="templates-hero-art relative min-h-[280px] max-[640px]:min-h-[180px] rounded-2xl overflow-hidden shadow-[var(--shadow-md,0_12px_32px_rgba(0,0,0,0.12))]" aria-hidden="true">
            <img className="w-full h-full object-cover block [filter:saturate(1.05)_contrast(1.05)]" src="/images/alpine-panorama.webp" alt="" />
          </div>
        </div>
      </section>

      <section className="templates-toolbar container mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)] grid gap-4 mt-6 mb-8" aria-label="Search and filter templates">
        <label className="templates-search relative block">
          <span className="visually-hidden">Search templates</span>
          <svg className="absolute left-[14px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[var(--text-faint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="templates-search-input w-full h-[46px] pl-[42px] pr-[14px] border border-[var(--border-strong)] rounded-xl bg-[var(--surface)] text-[var(--text)]"
            placeholder="Search templates"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="template-filters flex flex-wrap gap-2" role="group" aria-label="Template categories">
          {FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              className="template-filter h-9 px-[14px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-sm cursor-pointer aria-pressed:bg-[var(--text)] aria-pressed:text-[var(--surface)] aria-pressed:border-[var(--text)]"              aria-pressed={category === filter}
              onClick={() => setCategory(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </section>

      <section className="container templates-grid-section mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)]">
        {filtered.length === 0 ? (
          <div className="templates-empty text-center py-12 px-4 text-[var(--text-muted)]">
            <h2>No templates match</h2>
            <p>Try a different search or category.</p>
          </div>
        ) : (
          <ul className="template-grid grid grid-cols-4 gap-5 list-none m-0 p-0 max-[1024px]:grid-cols-2 max-[640px]:grid-cols-1" role="list">
            {filtered.map((template) => (
              <li className="template-card grid gap-0 border border-[var(--border)] rounded-[14px] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-sm,0_2px_8px_rgba(0,0,0,0.06))]" key={template.id}>
                <TemplatePreview template={template} />
                <div className="template-card-body grid gap-2.5 p-4">
                  <h2 className="template-card-title text-[17px] m-0">{template.title}</h2>
                  <p className="template-card-description text-[var(--text-muted)] text-sm m-0 leading-[1.45]">{template.description}</p>
                  <div className="template-tags flex flex-wrap gap-1.5">
                    {template.tags.map((tag) => (
                      <span className="template-tag text-[11.5px] px-2 py-[3px] rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] border border-[var(--border)]" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                  <button type="button" className="template-use justify-self-start h-10 px-4 border border-[var(--border-strong)] rounded-[10px] bg-[var(--surface)] text-[var(--text)] font-semibold cursor-pointer hover:bg-[var(--text)] hover:text-[var(--surface)]" onClick={() => useTemplate(template)}>
                    Use template <span aria-hidden="true">→</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="templates-footer container mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)] mt-14 pt-8 border-t border-[var(--border)]" aria-labelledby="templates-why-title">
        <h2 id="templates-why-title" className="text-[clamp(24px,3vw,32px)] mb-1.5">Why use templates</h2>
        <p className="templates-footer-lead text-[var(--text-muted)] mb-5">Build better diagrams, faster.</p>
        <div className="templates-why-grid grid grid-cols-3 gap-4 max-[1024px]:grid-cols-1">
          <article className="templates-why-card p-5 border border-[var(--border)] rounded-xl bg-[var(--surface)]">
            <span className="templates-why-icon block mb-2.5 [&>svg]:w-full [&>svg]:h-[72px] [&>svg]:rounded-[10px] [&>svg]:overflow-hidden" aria-hidden="true">
              <ReusableModelsArt />
            </span>
            <h3 className="text-base m-0 mb-2">Reusable starting points</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Begin from a proven structure instead of a blank page.</p>
          </article>
          <article className="templates-why-card p-5 border border-[var(--border)] rounded-xl bg-[var(--surface)]">
            <span className="templates-why-icon block mb-2.5 [&>svg]:w-full [&>svg]:h-[72px] [&>svg]:rounded-[10px] [&>svg]:overflow-hidden" aria-hidden="true">
              <CrispExportsArt />
            </span>
            <h3 className="text-base m-0 mb-2">Consistent diagram standards</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Keep naming, layout and style aligned across teams.</p>
          </article>
          <article className="templates-why-card p-5 border border-[var(--border)] rounded-xl bg-[var(--surface)]">
            <span className="templates-why-icon block mb-2.5 [&>svg]:w-full [&>svg]:h-[72px] [&>svg]:rounded-[10px] [&>svg]:overflow-hidden" aria-hidden="true">
              <TeamCollaborationArt />
            </span>
            <h3 className="text-base m-0 mb-2">Faster team onboarding</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Share templates that teach your conventions.</p>
          </article>
        </div>
      </section>

      <div className="templates-back mt-6 mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)]">
        <AppLink className="btn" href="/docs">
          View docs
        </AppLink>
      </div>
    </main>
  );
}