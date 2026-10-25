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

const SHADOW_STYLE = ":host{display:block;width:100%;height:100%}svg{display:block;width:100%;height:100%}svg .halo{stroke:var(--surface)}";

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

  const tabClass = (isActive: boolean): string =>
    "relative border-0 bg-transparent text-[var(--text-muted)] font-inherit text-[14px] font-[520] py-[11px] px-[18px] whitespace-nowrap flex-none cursor-pointer transition-colors duration-150 hover:text-[var(--text)] " +
    (isActive
      ? "text-[var(--text)] bg-[var(--surface)] after:content-[''] after:absolute after:inset-x-0 after:bottom-[-1px] after:h-[2px] after:bg-[var(--accent)]"
      : "");

  return (
    <figure className="sheet relative m-0 overflow-hidden bg-[var(--surface)] border border-[var(--border-strong)] rounded-[var(--radius-lg)] shadow-[0_1px_2px_var(--shadow-color),0_24px_60px_-28px_var(--shadow-color)]">
      <div
        className="sheet-tabs flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-[var(--border)] bg-[var(--surface-2)]"
        role="tablist"
        aria-label="Example drawings"
      >
        {TABS.map((tab) => (
          <button
            key={tab.file}
            role="tab"
            id={tab.id}
            aria-controls="sheet-panel"
            aria-selected={tab.file === active}
            tabIndex={tab.file === active ? 0 : -1}
            data-file={tab.file}
            className={tabClass(tab.file === active)}
            onClick={() => select(tab)}
            onKeyDown={(event) => onTabKey(event, tab)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        className="sheet-body grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] h-[460px] min-h-[460px] overflow-hidden max-[1050px]:grid-cols-1 max-[1050px]:grid-rows-[auto_auto] max-[1050px]:h-auto max-[1050px]:min-h-0"
        id="sheet-panel"
        role="tabpanel"
        aria-labelledby={TABS[index]?.id ?? TABS[0]!.id}
      >
        <div className="sheet-source border-r border-[var(--border)] min-w-0 overflow-auto max-[1050px]:border-r-0 max-[1050px]:border-b max-[1050px]:max-h-[260px]">
          <pre className="code-block source-code h-full border-0 rounded-none text-[13px] bg-transparent">
            <code dangerouslySetInnerHTML={{ __html: highlightToHtml(files[active] ?? "") }} />
          </pre>
        </div>
        <div className="sheet-drawing grid place-items-center p-7 min-w-0 h-full min-h-[420px] overflow-hidden max-[1050px]:min-h-[300px]">
          <div
            className="drawing-host w-full h-full grid place-items-center transition-opacity duration-150 ease min-w-0 min-h-0 data-[swapping]:opacity-0"
            role="img"
            aria-label={result ? `${result.kind} drawing: ${title}` : "Rendered drawing"}
            ref={hostRef}
          />
          <p className="drawing-offline text-[var(--text-faint)] text-center" hidden={!examples.isError && !drawing.isError}>
            The drawing could not load. Please try again.
          </p>
        </div>
      </div>
      <dl className="title-block grid grid-cols-[minmax(0,2.2fr)_repeat(4,minmax(0,1fr))_auto] m-0 border-t border-[var(--border)] bg-[var(--surface-2)] max-[1050px]:grid-cols-[repeat(2,minmax(0,1fr))]">
        <div className="tb-cell tb-title grid content-center gap-[2px] min-w-0 py-[10px] px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b max-[1050px]:col-span-full">
          <dt className="text-[11.5px] text-[var(--text-faint)]">Title</dt>
          <dd className="m-0 font-sans text-[15px] font-[620] whitespace-nowrap overflow-hidden text-ellipsis" data-field="title">
            {title}
          </dd>
        </div>
        <div className="tb-cell grid content-center gap-[2px] min-w-0 py-[10px] px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b">
          <dt className="text-[11.5px] text-[var(--text-faint)]">Kind</dt>
          <dd className="m-0 font-mono text-[13px] font-[500] whitespace-nowrap overflow-hidden text-ellipsis" data-field="kind">
            {result?.kind ?? ""}
          </dd>
        </div>
        <div className="tb-cell grid content-center gap-[2px] min-w-0 py-[10px] px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b">
          <dt className="text-[11.5px] text-[var(--text-faint)]">Size</dt>
          <dd className="m-0 font-mono text-[13px] font-[500] whitespace-nowrap overflow-hidden text-ellipsis" data-field="size">
            {result?.width && result?.height ? `${result.width} × ${result.height}` : ""}
          </dd>
        </div>
        <div className="tb-cell grid content-center gap-[2px] min-w-0 py-[10px] px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b">
          <dt className="text-[11.5px] text-[var(--text-faint)]">Source</dt>
          <dd className="m-0 font-mono text-[13px] font-[500] whitespace-nowrap overflow-hidden text-ellipsis" data-field="file" translate="no">
            {active}
          </dd>
        </div>
        <div className="tb-cell grid content-center gap-[2px] min-w-0 py-[10px] px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b">
          <dt className="text-[11.5px] text-[var(--text-faint)]">Sheet</dt>
          <dd className="m-0 font-mono text-[13px] font-[500] whitespace-nowrap overflow-hidden text-ellipsis" data-field="sheet">
            {index + 1} of {TABS.length}
          </dd>
        </div>
        <div className="tb-cell tb-action grid content-center gap-[2px] min-w-0 py-2 px-[14px] border-r border-[var(--border)] last:border-r-0 max-[1050px]:border-b max-[1050px]:col-span-full">
          <button className="btn open-example" type="button" onClick={openInEditor} disabled={!files[active]}>
            Edit this drawing
          </button>
        </div>
      </dl>
    </figure>
  );
}