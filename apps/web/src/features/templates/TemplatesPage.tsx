import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppLink } from "../../components/AppLink.tsx";
import { ReusableModelsArt, CrispExportsArt, TeamCollaborationArt } from "../../components/MockupArt.tsx";
import { Skeleton } from "../../components/Loading.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Button } from "../../components/ui/button.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { useScheme } from "../../app/use-scheme.ts";
import { renderDiagram, svgUrl, type Files } from "../../shared/api.ts";
import { stageEditorHandoff } from "../../shared/ui.ts";
import { dependencies } from "../../shared/deps.ts";
import { DIAGRAM_TEMPLATES, type DiagramTemplate } from "./catalog.ts";

const FILTERS = ["All", "Architecture", "Data", "Infrastructure", "Application", "Security", "Product", "Team"] as const;

export function TemplatePreview({ template }: { template: DiagramTemplate }) {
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
    <div className="template-thumb relative aspect-[16/10] min-h-[180px] p-4 bg-[var(--surface-2)] overflow-hidden grid place-items-center" ref={containerRef} aria-busy={loading ? "true" : "false"}>
      {url ? <img className="absolute inset-4 w-[calc(100%-32px)] h-[calc(100%-32px)] object-contain block" src={url} alt={`${template.title} diagram preview`} loading="lazy" decoding="async" /> : null}
      {loading ? (
        <div className="template-thumb-state template-thumb-loading absolute inset-0 p-4" role="status">
          <Skeleton className="w-full h-full rounded-lg bg-[var(--surface-3,var(--border))]" />
          <span className="visually-hidden">Loading preview…</span>
        </div>
      ) : null}
      {failed ? <div className="template-thumb-state template-thumb-error absolute inset-0 grid place-items-center text-[13px] text-[var(--text-muted)] bg-[var(--surface-2)] p-4 text-center" role="alert">Preview unavailable</div> : null}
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
        <div className="templates-hero-grid mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] grid grid-cols-1 gap-8 items-center">
          <div className="templates-hero-copy">
            <p className="eyebrow">Templates</p>
            <h1 className="text-[clamp(34px,5vw,56px)] tracking-[-0.04em] leading-[1.05] mt-[10px] mb-4">Start faster with beautiful templates.</h1>
            <p className="lead">
              Architecture, workflow, cloud and database starters with real diagrams. Pick one, edit the text locally, and export when ready.
            </p>
          </div>
        </div>
      </section>

      <section className="templates-toolbar mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] grid gap-4 mt-6 mb-8" aria-label="Search and filter templates">
        <label className="templates-search relative block">
          <span className="visually-hidden">Search templates</span>
          <svg className="absolute left-[14px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[var(--text-faint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <Input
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
              className="template-filter h-9 px-[14px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-sm cursor-pointer aria-pressed:bg-[var(--text)] aria-pressed:text-[var(--surface)] aria-pressed:border-[var(--text)]"
              aria-pressed={category === filter}
              onClick={() => setCategory(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </section>

      <section className="templates-grid-section mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)]">
        {filtered.length === 0 ? (
          <div className="templates-empty text-center py-12 px-4 text-[var(--text-muted)]">
            <h2>No templates match</h2>
            <p>Try a different search or category.</p>
          </div>
        ) : (
          <ul className="template-grid grid grid-cols-3 gap-6 list-none m-0 p-0 max-[1024px]:grid-cols-2 max-[640px]:grid-cols-1" role="list">
            {filtered.map((template) => (
              <li className="template-card flex flex-col h-full border border-[var(--border)] rounded-[16px] bg-[var(--surface)] overflow-hidden shadow-sm hover:shadow-md focus-within:border-[var(--border-strong)] transition-shadow duration-150" key={template.id}>
                <TemplatePreview template={template} />
                <div className="template-card-body p-5 flex flex-col gap-3 grow">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium tracking-wide uppercase text-[var(--text-faint)]">{template.category}</span>
                    <h2 className="template-card-title text-[18px] sm:text-[20px] font-semibold leading-snug m-0 text-[var(--text)]">{template.title}</h2>
                  </div>
                  <p className="template-card-description text-[var(--text-muted)] text-sm m-0 line-clamp-2 min-h-[42px] leading-relaxed">{template.description}</p>
                  <div className="template-tags flex flex-wrap gap-1.5">
                    {template.tags.map((tag) => (
                      <span className="template-tag text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] border border-[var(--border)] font-normal" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                  <div className="mt-auto pt-4">
                    <Button variant="outline" className="template-use w-full h-[44px] justify-center gap-1.5 font-medium" onClick={() => useTemplate(template)} aria-label={`Use ${template.title} template`}>
                      <span>Use template</span>
                      <span aria-hidden="true">→</span>
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="templates-footer mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] mt-14 pt-8 border-t border-[var(--border)]" aria-labelledby="templates-why-title">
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
            <p className="text-[var(--text-muted)] text-sm m-0">Keep naming, layout and style consistent across diagrams.</p>
          </article>
          <article className="templates-why-card p-5 border border-[var(--border)] rounded-xl bg-[var(--surface)]">
            <span className="templates-why-icon block mb-2.5 [&>svg]:w-full [&>svg]:h-[72px] [&>svg]:rounded-[10px] [&>svg]:overflow-hidden" aria-hidden="true">
              <TeamCollaborationArt />
            </span>
            <h3 className="text-base m-0 mb-2">Faster onboarding</h3>
            <p className="text-[var(--text-muted)] text-sm m-0">Keep .dg starter files that show your conventions clearly.</p>
          </article>
        </div>
      </section>

      <div className="templates-back mt-6 mx-auto w-[min(1200px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)]">
        <AppLink className="btn" href="/docs">
          View docs
        </AppLink>
      </div>
    </main>
  );
}