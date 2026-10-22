import { KINDS, type KindSpec } from "@dg/model/kinds";
import { ICONS, PROVIDERS, PROVIDER_NAMES } from "@dg/model/icons";
import { renderDiagram, svgUrl, type Files } from "../shared/api.ts";
import { highlightToHtml } from "../shared/dg-language.ts";
import { initAccount } from "../shared/account.ts";
import { initThemeToggle, onSchemeChange, renderedScheme } from "../shared/theme.ts";
import { openInEditor } from "../shared/ui.ts";
import { setSoundEnabled, soundEnabled, tick } from "../shared/tick.ts";

initThemeToggle();
void initAccount();

const WIDE_RATIO = 1.6;
const TICK_EVERY_PX = 140;
const GENERATED_KINDS = ["state", "swimlane", "c4", "orgchart", "timeline", "quadrant", "sankey", "venn"] as const;

function generatedSection(spec: KindSpec): HTMLElement {
  const section = document.createElement("section");
  section.id = spec.kind;
  const heading = Object.assign(document.createElement("h2"), { textContent: `${spec.name}s` });
  const summary = Object.assign(document.createElement("p"), { textContent: spec.summary });
  const notes = document.createElement("ul");
  notes.className = "docs-list";
  for (const note of spec.notes) notes.append(Object.assign(document.createElement("li"), { textContent: note }));
  const example = document.createElement("div");
  example.className = "example";
  example.dataset.name = `${spec.kind}-generated.dg`;
  const code = document.createElement("pre");
  code.className = "code-block";
  code.dataset.highlight = "";
  code.textContent = spec.example;
  example.append(code);
  section.append(heading, summary, notes, example);
  return section;
}

const catalog = document.querySelector<HTMLElement>(".icon-catalog");
if (catalog) {
  for (const provider of PROVIDERS) {
    const names = Object.entries(ICONS).filter(([, icon]) => icon.provider === provider);
    const group = document.createElement("details");
    group.className = "icon-group";
    const summary = Object.assign(document.createElement("summary"), { textContent: `${PROVIDER_NAMES[provider]} (${names.length})` });
    const list = document.createElement("ul");
    list.className = "icon-names";
    for (const [name, icon] of names) {
      const item = document.createElement("li");
      item.append(Object.assign(document.createElement("code"), { textContent: name }), ` ${icon.title}`);
      list.append(item);
    }
    group.append(summary, list);
    catalog.append(group);
  }
}

const generatedHost = document.querySelector<HTMLElement>(".generated-kinds")!;
const navAnchor = document.querySelector<HTMLElement>(".generated-nav-anchor")!;
for (const kind of GENERATED_KINDS) {
  const spec = KINDS[kind];
  generatedHost.append(generatedSection(spec));
  const item = document.createElement("li");
  item.append(Object.assign(document.createElement("a"), { href: `#${spec.kind}`, textContent: `${spec.name}s` }));
  navAnchor.before(item);
}
generatedHost.replaceWith(...generatedHost.children);
navAnchor.remove();

const examples = [...document.querySelectorAll<HTMLElement>(".example")];
const sources: Files = {};

for (const example of examples) {
  const block = example.querySelector<HTMLElement>("pre")!;
  sources[example.dataset.name!] = `${(block.textContent ?? "").trim()}\n`;
}

for (const block of document.querySelectorAll<HTMLElement>("pre[data-highlight]")) {
  block.innerHTML = `<code>${highlightToHtml(block.textContent ?? "")}</code>`;
}

const images = new Map<HTMLElement, HTMLImageElement>();

for (const example of examples) {
  const render = document.createElement("figure");
  render.className = "example-render";
  render.style.margin = "0";
  const image = document.createElement("img");
  image.alt = "";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "btn btn-ghost";
  open.textContent = "Open in editor";
  const name = example.dataset.name!;
  const uses = example.dataset.uses;
  open.addEventListener("click", () => openInEditor(name, sources[name]!, uses ? { [uses]: sources[uses]! } : {}));
  render.append(image, open);
  example.append(render);
  images.set(example, image);
}

async function renderAll(): Promise<void> {
  await Promise.all(
    examples.map(async (example) => {
      const name = example.dataset.name!;
      const result = await renderDiagram(sources, name, renderedScheme()).catch(() => undefined);
      const image = images.get(example)!;
      if (!result?.svg) {
        image.alt = "Start the local API with pnpm dev to see this example";
        return;
      }
      if (image.src) URL.revokeObjectURL(image.src);
      image.src = svgUrl(result.svg);
      image.alt = `${result.kind} diagram: ${result.title ?? name}`;
      example.classList.toggle("example-wide", (result.width ?? 0) > (result.height ?? 0) * WIDE_RATIO);
    }),
  );
}

const links = new Map(
  [...document.querySelectorAll<HTMLAnchorElement>(".docs-nav a")].map((link) => [link.hash.slice(1), link]),
);

let lastY = window.scrollY;
let travelled = 0;

window.addEventListener(
  "scroll",
  () => {
    travelled += Math.abs(window.scrollY - lastY);
    lastY = window.scrollY;
    if (travelled < TICK_EVERY_PX) return;
    travelled %= TICK_EVERY_PX;
    tick();
  },
  { passive: true },
);

const soundToggle = document.querySelector<HTMLButtonElement>(".sound-toggle")!;
function showSound(on = soundEnabled()): void {
  soundToggle.setAttribute("aria-pressed", String(on));
  soundToggle.title = on ? "Scroll sound on: click to turn off" : "Scroll sound off: click to turn on";
}
soundToggle.addEventListener("click", () => {
  const next = !soundEnabled();
  showSound(next);
  void setSoundEnabled(next);
});
showSound();

const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const link = links.get(entry.target.id);
      if (link?.getAttribute("aria-current") === "true") continue;
      for (const other of links.values()) other.removeAttribute("aria-current");
      link?.setAttribute("aria-current", "true");
    }
  },
  { rootMargin: "-20% 0px -70% 0px" },
);

for (const section of document.querySelectorAll<HTMLElement>(".docs-content section[id]")) observer.observe(section);

onSchemeChange(() => void renderAll());
void renderAll();
