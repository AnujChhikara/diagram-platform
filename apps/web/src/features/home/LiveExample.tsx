import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { loadExamples, renderDiagram, type Files, type RenderResult } from "../../shared/api.ts";
import { highlightToHtml } from "../../shared/dg-language.ts";
import { dependencies } from "../../shared/deps.ts";
import { stageEditorHandoff } from "../../shared/ui.ts";
import { keys } from "../../app/keys.ts";
import { useScheme } from "../../app/use-scheme.ts";

const PLOT_SWEEP_MS = 700;
const PLOT_STROKE_MS = 650;
const PLOT_EASE = "cubic-bezier(0.77, 0, 0.175, 1)";
const PLOT_SAFETY_MS = 2500;

type Tab = { id: string; file: string; label: string };

const TABS: Tab[] = [
  { id: "tab-sequence", file: "place-order.dg", label: "Sequence" },
  { id: "tab-flow", file: "assign-ticket.dg", label: "Flow" },
  { id: "tab-architecture", file: "order-path.dg", label: "Architecture" },
  { id: "tab-schema", file: "orders-schema.dg", label: "Schema" },
  { id: "tab-classes", file: "payments-classes.dg", label: "Classes" },
  { id: "tab-mindmap", file: "launch-mindmap.dg", label: "Mind map" },
  { id: "tab-plan", file: "launch-plan.dg", label: "Plan" },
  { id: "tab-state", file: "order-states.dg", label: "State" },
  { id: "tab-lanes", file: "refund-lanes.dg", label: "Swimlanes" },
  { id: "tab-c4", file: "shop-c4.dg", label: "C4" },
  { id: "tab-org", file: "eng-org.dg", label: "Org chart" },
  { id: "tab-timeline", file: "company-timeline.dg", label: "Timeline" },
];

const SHADOW_STYLE = ":host{display:block;width:100%}svg{display:block;width:100%;height:auto;max-height:560px}svg .halo{stroke:var(--surface)}";

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function plot(svg: SVGSVGElement): () => void {
  if (prefersReducedMotion()) return () => {};
  const height = svg.viewBox.baseVal.height || 1;
  for (const shape of svg.querySelectorAll<SVGGeometryElement>("rect:not(.bg), path, polyline, circle")) {
    const length = shape.getTotalLength();
    if (!(length > 0)) continue;
    const delay = (shape.getBBox().y / height) * PLOT_SWEEP_MS;
    shape.animate(
      [
        { strokeDasharray: `${length}`, strokeDashoffset: `${length}`, fillOpacity: 0 },
        { strokeDasharray: `${length}`, strokeDashoffset: "0", fillOpacity: 0, offset: 0.75 },
        { strokeDasharray: `${length}`, strokeDashoffset: "0", fillOpacity: 1 },
      ],
      { duration: PLOT_STROKE_MS, delay, easing: PLOT_EASE, fill: "backwards" },
    );
  }
  for (const text of svg.querySelectorAll<SVGTextElement>("text")) {
    const delay = (text.getBBox().y / height) * PLOT_SWEEP_MS + PLOT_STROKE_MS * 0.6;
    text.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay, easing: "ease-out", fill: "backwards" });
  }
  const safety = window.setTimeout(() => {
    for (const animation of svg.getAnimations({ subtree: true })) animation.finish();
  }, PLOT_SAFETY_MS);
  return () => {
    window.clearTimeout(safety);
    for (const animation of svg.getAnimations({ subtree: true })) animation.cancel();
  };
}

export function LiveExample() {
  const navigate = useNavigate();
  const scheme = useScheme();
  const [active, setActive] = useState(TABS[0]!.file);
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);
  const plotted = useRef(false);
  const cancelPlot = useRef<(() => void) | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);

  const examples = useQuery({ queryKey: keys.examples, queryFn: ({ signal }) => loadExamples(signal), staleTime: 5 * 60_000 });
  const files: Files = examples.data ?? {};

  const drawing = useQuery({
    queryKey: ["public", "home-drawing", active, scheme, examples.dataUpdatedAt],
    queryFn: ({ signal }) => renderDiagram(files, active, scheme, signal, false),
    enabled: examples.isSuccess,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    shadowRef.current = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    return () => {
      window.clearTimeout(timer.current);
      cancelPlot.current?.();
      shadowRef.current?.replaceChildren();
    };
  }, []);

  const draw = useCallback((result: RenderResult, animate: boolean) => {
    const shadow = shadowRef.current;
    if (!shadow) return;
    cancelPlot.current?.();
    shadow.innerHTML = `<style>${SHADOW_STYLE}</style>${result.svg ?? ""}`;
    const svg = shadow.querySelector("svg");
    if (svg && animate) cancelPlot.current = plot(svg);
  }, []);

  useEffect(() => {
    const result = drawing.data;
    if (!result?.svg) return;
    const animate = !plotted.current;
    plotted.current = true;
    if (animate || prefersReducedMotion()) {
      draw(result, animate);
      return;
    }
    const host = hostRef.current;
    if (!host) return;
    host.dataset.swapping = "";
    timer.current = window.setTimeout(() => {
      draw(result, false);
      delete host.dataset.swapping;
    }, 150);
    return () => window.clearTimeout(timer.current);
  }, [drawing.data, draw]);

  const result = drawing.data;
  const title = result?.title ?? active;
  const index = TABS.findIndex((tab) => tab.file === active);

  const select = (tab: Tab, focus = false): void => {
    setActive(tab.file);
    if (focus) document.getElementById(tab.id)?.focus();
  };

  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, tab: Tab): void => {
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      select(TABS[event.key === "Home" ? 0 : TABS.length - 1]!, true);
      return;
    }
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]!;
    select(next, true);
  };

  const openInEditor = (): void => {
    stageEditorHandoff(active, files[active] ?? "", dependencies(files, active));
    navigate("/editor");
  };

  return (
    <figure className="sheet" aria-label="Live example: source and drawing">
      <div className="sheet-tabs" role="tablist" aria-label="Example drawings">
        {TABS.map((tab) => (
          <button
            key={tab.file}
            role="tab"
            id={tab.id}
            aria-controls="sheet-panel"
            aria-selected={tab.file === active}
            tabIndex={tab.file === active ? 0 : -1}
            data-file={tab.file}
            onClick={() => select(tab)}
            onKeyDown={(event) => onTabKey(event, tab)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="sheet-body" id="sheet-panel" role="tabpanel" aria-labelledby={TABS[index]?.id ?? TABS[0]!.id}>
        <div className="sheet-source">
          <pre className="code-block source-code">
            <code dangerouslySetInnerHTML={{ __html: highlightToHtml(files[active] ?? "") }} />
          </pre>
        </div>
        <div className="sheet-drawing">
          <div
            className="drawing-host"
            role="img"
            aria-label={result ? `${result.kind} drawing: ${title}` : "Rendered drawing"}
            ref={hostRef}
          />
          <p className="drawing-offline" hidden={!examples.isError && !drawing.isError}>
            The drawing could not load. Please try again.
          </p>
        </div>
      </div>
      <dl className="title-block">
        <div className="tb-cell tb-title">
          <dt>Title</dt>
          <dd data-field="title">{title}</dd>
        </div>
        <div className="tb-cell">
          <dt>Kind</dt>
          <dd data-field="kind">{result?.kind ?? ""}</dd>
        </div>
        <div className="tb-cell">
          <dt>Size</dt>
          <dd data-field="size">{result?.width && result?.height ? `${result.width} × ${result.height}` : ""}</dd>
        </div>
        <div className="tb-cell">
          <dt>Source</dt>
          <dd data-field="file" translate="no">
            {active}
          </dd>
        </div>
        <div className="tb-cell">
          <dt>Sheet</dt>
          <dd data-field="sheet">
            {index + 1} of {TABS.length}
          </dd>
        </div>
        <div className="tb-cell tb-action">
          <button className="btn open-example" type="button" onClick={openInEditor} disabled={!files[active]}>
            Edit this drawing
          </button>
        </div>
      </dl>
    </figure>
  );
}
