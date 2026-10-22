import { loadExamples, pngDiagram, renderDiagram, type Files, type RenderResult } from "../shared/api.ts";
import { highlightToHtml } from "../shared/dg-language.ts";
import { initAccount } from "../shared/account.ts";
import { onSchemeChange, initThemeToggle, renderedScheme } from "../shared/theme.ts";
import { openInEditor } from "../shared/ui.ts";

const PLOT_SWEEP_MS = 700;
const PLOT_STROKE_MS = 650;
const PLOT_EASE = "cubic-bezier(0.77, 0, 0.175, 1)";
const PLOT_SAFETY_MS = 2500;
const COMPARISON_FILE = "place-order.dg";

initThemeToggle();
void initAccount();

for (const block of document.querySelectorAll<HTMLElement>("pre[data-highlight]")) {
  block.innerHTML = `<code>${highlightToHtml(block.textContent ?? "")}</code>`;
}

const tabs = [...document.querySelectorAll<HTMLButtonElement>(".sheet-tabs [role=tab]")];
const panel = document.querySelector<HTMLElement>("#sheet-panel")!;
const source = document.querySelector<HTMLElement>(".source-code code")!;
const host = document.querySelector<HTMLElement>(".drawing-host")!;
const offline = document.querySelector<HTMLElement>(".drawing-offline")!;
const openButton = document.querySelector<HTMLButtonElement>(".open-example")!;
const shadow = host.attachShadow({ mode: "open" });
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let files: Files = {};
let current = tabs[0]!.dataset.file!;
let plotted = false;

function field(name: string, value: string): void {
  const element = document.querySelector<HTMLElement>(`.title-block [data-field="${name}"]`);
  if (element) element.textContent = value;
}

function plot(svg: SVGSVGElement): void {
  if (reducedMotion.matches) return;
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
  setTimeout(() => {
    for (const animation of svg.getAnimations({ subtree: true })) animation.finish();
  }, PLOT_SAFETY_MS);
}

function showDrawing(result: RenderResult, animate: boolean): void {
  shadow.innerHTML = `<style>:host{display:block;width:100%}svg{display:block;width:100%;height:auto;max-height:560px}svg .halo{stroke:var(--surface)}</style>${result.svg ?? ""}`;
  const svg = shadow.querySelector("svg");
  if (svg && animate) plot(svg);
  host.setAttribute("aria-label", `${result.kind} drawing: ${result.title ?? current}`);
  field("title", result.title ?? current);
  field("kind", result.kind);
  field("size", `${result.width} × ${result.height}`);
}

async function show(file: string): Promise<void> {
  current = file;
  const tab = tabs.find((item) => item.dataset.file === file)!;
  source.innerHTML = highlightToHtml(files[file] ?? "");
  field("file", file);
  field("sheet", `${tabs.indexOf(tab) + 1} of ${tabs.length}`);
  const result = await renderDiagram(files, file, renderedScheme(), undefined, false);
  if (current !== file || !result.svg) return;
  const animate = !plotted;
  plotted = true;
  if (animate || reducedMotion.matches) {
    showDrawing(result, animate);
    return;
  }
  host.dataset.swapping = "";
  setTimeout(() => {
    showDrawing(result, false);
    delete host.dataset.swapping;
  }, 150);
}

function select(tab: HTMLButtonElement): void {
  for (const other of tabs) {
    const selected = other === tab;
    other.setAttribute("aria-selected", String(selected));
    other.tabIndex = selected ? 0 : -1;
  }
  panel.setAttribute("aria-labelledby", tab.id);
  void show(tab.dataset.file!);
}

for (const tab of tabs) {
  tab.addEventListener("click", () => select(tab));
  tab.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length]!;
    next.focus();
    select(next);
  });
}

async function loadComparison(): Promise<void> {
  const [low, high] = await Promise.all([
    pngDiagram(files, COMPARISON_FILE, { theme: "light", scale: 1 }),
    pngDiagram(files, COMPARISON_FILE, { theme: "light", docs: true }),
  ]);
  document.querySelector<HTMLImageElement>(".zoom-low")!.src = URL.createObjectURL(low);
  document.querySelector<HTMLImageElement>(".zoom-high")!.src = URL.createObjectURL(high);
}

openButton.addEventListener("click", () => openInEditor(current, files[current] ?? ""));

onSchemeChange(() => void show(current));

try {
  files = await loadExamples();
  await Promise.all([show(current), loadComparison()]);
} catch {
  offline.hidden = false;
}
