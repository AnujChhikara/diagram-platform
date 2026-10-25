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
import "./templates.css";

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
    <div className="template-thumb" ref={containerRef} aria-busy={loading ? "true" : "false"}>
      {url ? <img src={url} alt={`${template.title} diagram preview`} loading="lazy" decoding="async" /> : null}
      {loading ? <div className="template-thumb-state template-thumb-loading" role="status">Loading preview…</div> : null}
      {failed ? <div className="template-thumb-state template-thumb-error" role="alert">Preview unavailable</div> : null}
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
    <main id="main" className="templates-page">
      <section className="templates-hero">
        <div className="container templates-hero-grid">
          <div className="templates-hero-copy">
            <p className="eyebrow">Templates</p>
            <h1>Start faster with beautiful templates.</h1>
            <p className="lead">
              Architecture, workflow, cloud and database starters with real diagrams. Pick one, edit the text, and keep it in sync.
            </p>
          </div>
          <div className="templates-hero-art" aria-hidden="true">
            <img src="/images/alpine-panorama.webp" alt="" />
          </div>
        </div>
      </section>

      <section className="templates-toolbar container" aria-label="Search and filter templates">
        <label className="templates-search">
          <span className="visually-hidden">Search templates</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="templates-search-input"
            placeholder="Search templates"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="template-filters" role="group" aria-label="Template categories">
          {FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              className="template-filter"
              aria-pressed={category === filter}
              onClick={() => setCategory(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </section>

      <section className="container templates-grid-section">
        {filtered.length === 0 ? (
          <div className="templates-empty">
            <h2>No templates match</h2>
            <p>Try a different search or category.</p>
          </div>
        ) : (
          <ul className="template-grid" role="list">
            {filtered.map((template) => (
              <li className="template-card" key={template.id}>
                <TemplatePreview template={template} />
                <div className="template-card-body">
                  <h2 className="template-card-title">{template.title}</h2>
                  <p className="template-card-description">{template.description}</p>
                  <div className="template-tags">
                    {template.tags.map((tag) => (
                      <span className="template-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                  <button type="button" className="template-use" onClick={() => useTemplate(template)}>
                    Use template <span aria-hidden="true">→</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="templates-footer container" aria-labelledby="templates-why-title">
        <h2 id="templates-why-title">Why use templates</h2>
        <p className="templates-footer-lead">Build better diagrams, faster.</p>
        <div className="templates-why-grid">
          <article className="templates-why-card">
            <span className="templates-why-icon" aria-hidden="true">
              <ReusableModelsArt />
            </span>
            <h3>Reusable starting points</h3>
            <p>Begin from a proven structure instead of a blank page.</p>
          </article>
          <article className="templates-why-card">
            <span className="templates-why-icon" aria-hidden="true">
              <CrispExportsArt />
            </span>
            <h3>Consistent diagram standards</h3>
            <p>Keep naming, layout and style aligned across teams.</p>
          </article>
          <article className="templates-why-card">
            <span className="templates-why-icon" aria-hidden="true">
              <TeamCollaborationArt />
            </span>
            <h3>Faster team onboarding</h3>
            <p>Share templates that teach your conventions.</p>
          </article>
        </div>
      </section>

      <div className="templates-back">
        <AppLink className="btn" href="/docs">
          View docs
        </AppLink>
      </div>
    </main>
  );
}
