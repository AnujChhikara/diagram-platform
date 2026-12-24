import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppLink } from "../../components/AppLink.tsx";
import { useQuery } from "@tanstack/react-query";
import { ICONS, PROVIDERS, PROVIDER_NAMES } from "@dg/model/icons";
import { KINDS, type KindSpec } from "@dg/model/kinds";
import { renderDiagram, svgUrl, type Files } from "../../shared/api.ts";
import { highlightToHtml } from "../../shared/dg-language.ts";
import { dependencies } from "../../shared/deps.ts";
import { setSoundEnabled, soundEnabled, tick } from "../../shared/tick.ts";
import { stageEditorHandoff } from "../../shared/ui.ts";
import { usePageMeta } from "../../app/meta.ts";
import { useScheme } from "../../app/use-scheme.ts";
import { EXAMPLES, sourcesOf, type DocExample } from "./examples.ts";

const GENERATED_KINDS = Object.keys(KINDS).filter(kind=>!["model","sequence","flow","architecture","er","class","mindmap","gantt"].includes(kind)) as (keyof typeof KINDS)[];
const WIDE_RATIO = 1.6;
const TICK_EVERY_PX = 140;

type Generated = { kind: string; spec: KindSpec; name: string };

function generatedExamples(): Generated[] {
  return GENERATED_KINDS.map((kind) => {
    const spec = KINDS[kind];
    return { kind, spec, name: `${spec.kind}-generated.dg` };
  });
}

/** The live drawing for one example, rendered locally in the browser. */
function ExampleDrawing({ name, sources }: { name: string; sources: Files }) {
  const scheme = useScheme();
  const render = useQuery({
    queryKey: ["public", "docs-drawing", name, scheme],
    queryFn: ({ signal }) => renderDiagram(sources, name, scheme, signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const [url, setUrl] = useState<string | undefined>(undefined);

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

  const wide = (render.data?.width ?? 0) > (render.data?.height ?? 0) * WIDE_RATIO;
  if (render.status === "error") {
    return <p className="example-note">The example could not load. Please try again.</p>;
  }
  return (
    <figure className="example-render">
      <img src={url} alt={render.data ? `${render.data.kind} diagram: ${render.data.title ?? name}` : ""} data-wide={wide ? "" : undefined} />
    </figure>
  );
}

function Example({ example, sources }: { example: DocExample; sources: Files }) {
  const navigate = useNavigate();
  const open = (): void => {
    stageEditorHandoff(example.name, sources[example.name] ?? "", dependencies(sources, example.name));
    navigate("/editor");
  };
  return (
    <div className="example" data-name={example.name}>
      <pre className="code-block" dangerouslySetInnerHTML={{ __html: `<code>${highlightToHtml(example.code)}</code>` }} />
      <ExampleDrawing name={example.name} sources={sources} />
      <button className="btn btn-ghost" type="button" onClick={open}>
        Open in editor
      </button>
    </div>
  );
}

export function DocsPage() {
  usePageMeta("Docs · dg");
  const navigate = useNavigate();
  const [sound, setSound] = useState(() => soundEnabled());
  const contentRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLOListElement>(null);

  const generated = useMemo(() => generatedExamples(), []);
  const sources = useMemo<Files>(() => {
    const all = sourcesOf(EXAMPLES);
    for (const item of generated) all[item.name] = `${item.spec.example.trim()}\n`;
    return all;
  }, [generated]);

  // The scroll spy: the section being read is marked in the navigation.
  useEffect(() => {
    const root = contentRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const links = new Map<string, HTMLAnchorElement>();
    for (const link of navRef.current?.querySelectorAll<HTMLAnchorElement>("a[href^='#']") ?? []) links.set(link.hash.slice(1), link);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const link = links.get(entry.target.id);
          if (!link || link.getAttribute("aria-current") === "true") continue;
          for (const other of links.values()) other.removeAttribute("aria-current");
          link.setAttribute("aria-current", "true");
        }
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    for (const section of root.querySelectorAll<HTMLElement>("section[id]")) observer.observe(section);
    return () => observer.disconnect();
  }, [generated.length]);

  // A little click as you read, if it is switched on.
  useEffect(() => {
    let last = window.scrollY;
    let travelled = 0;
    const onScroll = (): void => {
      travelled += Math.abs(window.scrollY - last);
      last = window.scrollY;
      if (travelled < TICK_EVERY_PX) return;
      travelled %= TICK_EVERY_PX;
      tick();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const openExample = (example: DocExample): void => {
    stageEditorHandoff(example.name, sources[example.name] ?? "", dependencies(sources, example.name));
    navigate("/editor");
  };

  const find = (id: string): DocExample => {
    const found = EXAMPLES.find((example) => example.id === id);
    if (!found) throw new Error(`missing example ${id}`);
    return found;
  };

  return (
    <>
      <div className='docs-layout mx-auto w-[calc(100%_-_48px)] max-w-[1200px] max-[640px]:w-[calc(100%_-_32px)] grid grid-cols-[220px_minmax(0,1fr)] gap-14 pt-12 pb-24 max-[980px]:grid-cols-1 [&_.docs-nav]:sticky [&_.docs-nav]:top-[calc(var(--header-height)+24px)] [&_.docs-nav]:self-start [&_.docs-nav]:max-h-[calc(100dvh-var(--header-height)-48px)] [&_.docs-nav]:overflow-y-auto [&_.docs-nav]:overscroll-contain [&_.docs-nav]:pb-4 [&_.docs-nav]:text-sm [&_.docs-nav-title]:text-[12px] [&_.docs-nav-title]:font-semibold [&_.docs-nav-title]:tracking-[0.04em] [&_.docs-nav-title]:uppercase [&_.docs-nav-title]:text-[var(--text-faint)] [&_.docs-nav-title]:mt-[22px] [&_.docs-nav-title]:mb-2 [&_.docs-nav-title:first-child]:mt-0 [&_.docs-part]:mt-18 [&_.docs-part]:pt-5 [&_.docs-part]:border-t [&_.docs-part]:border-[var(--border)] [&_.docs-part]:font-mono [&_.docs-part]:text-[12px] [&_.docs-part]:font-medium [&_.docs-part]:tracking-[0.08em] [&_.docs-part]:uppercase [&_.docs-part]:text-[var(--text-faint)] [&_.docs-part]:scroll-mt-[calc(var(--header-height)+16px)] [&_.docs-hero+_.docs-part]:mt-12 [&_.docs-part+section]:pt-3 [&_.docs-nav_ol]:list-none [&_.docs-nav_ol]:m-0 [&_.docs-nav_ol]:p-0 [&_.docs-nav_ol]:grid [&_.docs-nav_ol]:gap-0.5 [&_.docs-nav_ol]:border-l [&_.docs-nav_ol]:border-[var(--border)] [&_.docs-nav_a]:block [&_.docs-nav_a]:px-3 [&_.docs-nav_a]:py-1 [&_.docs-nav_a]:-ml-px [&_.docs-nav_a]:border-l-2 [&_.docs-nav_a]:border-transparent [&_.docs-nav_a]:text-[var(--text-muted)] [&_.docs-nav_a]:no-underline [&_.docs-nav_a:hover]:text-[var(--text)] [&_.docs-nav_a[aria-current="true"]]:text-[var(--text)] [&_.docs-nav_a[aria-current="true"]]:border-l-[var(--text)] [&_.docs-nav_a[aria-current="true"]]:font-semibold [&_.docs-content]:min-w-0 [&_.docs-content]:max-w-[820px] [&_.docs-content_section]:pt-14 [&_.docs-content_section]:scroll-mt-[calc(var(--header-height)+16px)] [&_.docs-content_section]:grid [&_.docs-content_section]:gap-4 [&_.docs-content_h2]:text-[28px] [&_.docs-content_h2]:font-semibold [&_.docs-content_h2]:tracking-[-0.025em] [&_.docs-content_p]:text-[var(--text-muted)] [&_.docs-list]:grid [&_.docs-list]:gap-2.5 [&_.docs-list]:pl-5 [&_.docs-list]:m-0 [&_.docs-list]:text-[var(--text-muted)] [&_.docs-list_strong]:text-[var(--text)] [&_.table-wrap]:overflow-x-auto [&_.table-wrap]:border-t [&_.table-wrap]:border-[var(--border-strong)] [&_table]:w-full [&_table]:border-collapse [&_table]:text-[14px] [&_th]:text-start [&_th]:py-[10px] [&_th]:pr-4 [&_th]:border-b [&_th]:border-[var(--border)] [&_th]:align-top [&_td]:text-start [&_td]:py-[10px] [&_td]:pr-4 [&_td]:border-b [&_td]:border-[var(--border)] [&_td]:align-top [&_td]:text-[var(--text-muted)] [&_tr:last-child_td]:border-b-0 [&_.example]:grid [&_.example]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] [&_.example]:border [&_.example]:border-[var(--border)] [&_.example]:rounded-[var(--radius)] [&_.example]:overflow-hidden [&_.example]:bg-[var(--surface)] [&_.example_.code-block]:border-0 [&_.example_.code-block]:rounded-none [&_.example_.code-block]:border-r [&_.example_.code-block]:border-[var(--border)] [&_.example_.code-block]:text-[12.5px] [&_.example.example-wide]:grid-cols-1 [&_.example.example-wide_.code-block]:border-r-0 [&_.example.example-wide_.code-block]:border-b [&_.example.example-wide_.code-block]:border-[var(--border)] [&_.example-render]:grid [&_.example-render]:grid-rows-[1fr_auto] [&_.example-render]:gap-3 [&_.example-render]:p-4 [&_.example-render]:bg-[var(--surface)] [&_.example-render_img]:place-self-center [&_.example-render_img]:max-h-[420px] [&_.example-render_img]:w-auto [&_.example-render_img:not([src])]:invisible [&_.example-render_.btn]:justify-self-end [&_.example-render_.btn]:h-8 [&_.example-render_.btn]:text-[13px] [&_.icon-catalog]:grid [&_.icon-catalog]:gap-2 [&_.icon-catalog]:mt-3 [&_.icon-group]:border-t [&_.icon-group]:border-[var(--border)] [&_.icon-group]:py-2 [&_.icon-group_summary]:cursor-pointer [&_.icon-group_summary]:font-semibold [&_.icon-group_summary]:text-[var(--text)] [&_.icon-names]:list-none [&_.icon-names]:m-[10px_0_0] [&_.icon-names]:p-0 [&_.icon-names]:grid [&_.icon-names]:grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] [&_.icon-names]:gap-x-4 [&_.icon-names]:gap-y-1 [&_.icon-names]:text-[var(--text-muted)] [&_.icon-names]:text-[0.9em] [&_.docs-hero_h1]:text-[clamp(38px,5vw,58px)] [&_.docs-hero_h1]:font-bold [&_.docs-hero_h1]:tracking-[-0.04em] [&_.docs-hero_.lead]:mt-4 [&_.docs-hero_.lead]:text-[17px] [&_.docs-hero_.lead]:text-[var(--text-muted)] max-[980px]:[&_.example]:grid-cols-1 max-[980px]:[&_.example_.code-block]:border-r-0 max-[980px]:[&_.example_.code-block]:border-b'>
        <nav className="docs-nav max-[980px]:hidden" aria-label="Documentation">
          <p className="docs-nav-title">Getting started</p>
          <ol>
            <li>
              <a href="#start">Get started</a>
            </li>
            <li>
              <a href="#files">Files and headers</a>
            </li>
          </ol>
          <p className="docs-nav-title">Diagram types</p>
          <ol ref={navRef}>
            <li>
              <a href="#model">System model</a>
            </li>
            <li>
              <a href="#sequence">Sequence diagrams</a>
            </li>
            <li>
              <a href="#flow">Flow charts</a>
            </li>
            <li>
              <a href="#architecture">Architecture views</a>
            </li>
            <li>
              <a href="#er">Database schemas</a>
            </li>
            <li>
              <a href="#class">Class diagrams</a>
            </li>
            <li>
              <a href="#mindmap">Mind maps</a>
            </li>
            <li>
              <a href="#gantt">Project plans</a>
            </li>
            {generated.map((item) => (
              <li key={item.kind}>
                <a href={`#${item.kind}`}>{item.kind === "network" ? "Network topologies" : `${item.spec.name}s`}</a>
              </li>
            ))}
          </ol>
          <p className="docs-nav-title">Language reference</p>
          <ol>
            <li>
              <a href="#arrows">Arrows</a>
            </li>
            <li>
              <a href="#nodes">Node types</a>
            </li>
            <li>
              <a href="#icons">Cloud icons</a>
            </li>
            <li>
              <a href="#colors">Colours</a>
            </li>
            <li>
              <a href="#layout">Layout hints and dragging</a>
            </li>
            <li>
              <a href="#errors">Errors</a>
            </li>
          </ol>
          <p className="docs-nav-title">Using dg</p>
          <ol>
            <li>
              <a href="#export">Exporting</a>
            </li>
            <li>
              <a href="#mermaid">Importing, and Mermaid out</a>
            </li>
            <li>
              <a href="#cli">Command line</a>
            </li>
            <li>
              <a href="#agents">Agents and MCP</a>
            </li>
            <li>
              <a href="#shortcuts">Editor shortcuts</a>
            </li>
          </ol>
        </nav>

        <main id="main" className="docs-content" ref={contentRef}>
          <header className="docs-hero">
            <h1>Documentation</h1>
            <p className="lead">
              Everything about dg on one page: how to get started, every kind of diagram, the language and how to get diagrams out. One statement per line, shared conventions across diagram kinds, and errors that name the fix. Every example is drawn live; open any of them in the editor.
            </p>
          </header>

          <p className="docs-part" id="start-group">
            Getting started
          </p>

          <section id="start">
            <h2>Get started</h2>
            <p>
              dg runs as a fully local static browser tool — no account, sign-in, backend server, or cloud sync. Try the hosted app at <a href="https://diagrams.madebetter.dev" target="_blank" rel="noopener noreferrer">diagrams.madebetter.dev</a>, or run it from the public source at <a href="https://github.com/AnujChhikara/diagram-platform" target="_blank" rel="noopener noreferrer">github.com/AnujChhikara/diagram-platform</a>.
            </p>
            <pre className="code-block">
              <code>{"git clone https://github.com/AnujChhikara/diagram-platform.git\ncd diagram-platform\npnpm install --frozen-lockfile\npnpm dev"}</code>
            </pre>
            <p>
              Requires Git, Node.js 24+ and pnpm 11+. To use a fork, create one on GitHub, clone your fork&apos;s URL instead, and run the same <code>cd diagram-platform</code> and <code>pnpm install --frozen-lockfile</code>. Open <code>http://127.0.0.1:5173</code> after <code>pnpm dev</code>. For an optional static build, run <code>pnpm build</code> and <code>pnpm preview</code> and open the URL Vite prints. To self-host, serve <code>apps/web/dist</code> with fallback to <code>index.html</code> for client-side routes.
            </p>
            <p>
              Paste this simple diagram into the <AppLink href="/editor">editor</AppLink> (or pick a starter from <AppLink href="/templates">templates</AppLink>) to start:
            </p>
            <pre
              className="code-block"
              dangerouslySetInnerHTML={{
                __html: `<code>${highlightToHtml('sequence "Checkout"\nbuyer -> api: POST /orders\napi -> db: INSERT order\napi --> buyer: 201 Created\n')}</code>`,
              }}
            />
            <p>
              Your workspace is saved only in this browser&apos;s <code>localStorage</code> under <code>dg:workspace</code>, per origin, so the dev, preview, and hosted origins do not share files. There is no backend sync or tracking; export or back up <code>.dg</code> files before clearing browser data or changing devices. For local AI clients, see the optional stdio MCP server on the <AppLink href="/agents">Agents</AppLink> page.
            </p>
          </section>

          <section id="files">
            <h2>Files and headers</h2>
            <p>
              Every <code>.dg</code> file starts with a header line naming its kind. A line whose first character is <code>#</code> is a comment.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Header</th>
                    <th>Draws</th>
                    <th>Contains</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>model name</code>
                    </td>
                    <td>The whole system</td>
                    <td>
                      Nodes, groups, edges. Other diagrams <code>use</code> it.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>sequence &quot;Title&quot;</code>
                    </td>
                    <td>Lifelines and messages</td>
                    <td>
                      Messages, notes, <code>alt</code> / <code>opt</code> / <code>loop</code> / <code>par</code> blocks
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>flow &quot;Title&quot;</code>
                    </td>
                    <td>A flow chart</td>
                    <td>Start, end, steps, decisions, states, edges</td>
                  </tr>
                  <tr>
                    <td>
                      <code>architecture &quot;Title&quot;</code>
                    </td>
                    <td>A view of a model</td>
                    <td>
                      <code>use</code>, <code>show</code>, <code>hide</code>, <code>direction</code>, extra nodes
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>er &quot;Title&quot;</code>
                    </td>
                    <td>A database schema</td>
                    <td>Tables with typed columns, crow’s foot relations</td>
                  </tr>
                  <tr>
                    <td>
                      <code>class &quot;Title&quot;</code>
                    </td>
                    <td>A class diagram</td>
                    <td>Classes, interfaces, enums, members, UML relations</td>
                  </tr>
                  <tr>
                    <td>
                      <code>mindmap &quot;Title&quot;</code>
                    </td>
                    <td>A mind map</td>
                    <td>One topic per line; indentation makes the tree</td>
                  </tr>
                  <tr>
                    <td>
                      <code>gantt &quot;Title&quot;</code>
                    </td>
                    <td>A project plan</td>
                    <td>Start date, sections, tasks, dependencies, milestones</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              Ids are letters, digits and underscores, starting with a letter. Labels are quoted. Statements can come in any order; <em>Format</em> puts them back in the canonical order.
            </p>
          </section>

          <p className="docs-part" id="diagrams-group">
            Diagram types
          </p>

          <section id="model">
            <h2>System model</h2>
            <p>
              Describe the system once. Groups nest with braces, attributes are <code>key=value</code>, and <code>icon=</code> is kept for the coming icon set.
            </p>
            <Example example={find("model")} sources={sources} />
          </section>

          <section id="sequence">
            <h2>Sequence diagrams</h2>
            <p>
              Messages are <code>from arrow to: label</code>; everything after the colon is the label. Participants appear in the order they’re declared, then in order of first use. With <code>use</code>, they take their label and shape from the model.
            </p>
            <Example example={find("sequence")} sources={sources} />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Statement</th>
                    <th>Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>alt guard</code> … <code>else guard</code> … <code>end</code>
                    </td>
                    <td>Alternatives. Any number of <code>else</code> branches.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>opt guard</code> … <code>end</code>
                    </td>
                    <td>Optional part</td>
                  </tr>
                  <tr>
                    <td>
                      <code>loop guard</code> … <code>end</code>
                    </td>
                    <td>Repeated part</td>
                  </tr>
                  <tr>
                    <td>
                      <code>par</code> … <code>and</code> … <code>end</code>
                    </td>
                    <td>Parallel branches</td>
                  </tr>
                  <tr>
                    <td>
                      <code>note over a, b: text</code>
                    </td>
                    <td>A note over one or more participants</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="flow">
            <h2>Flow charts</h2>
            <p>
              Flows lay out top to bottom unless you say <code>direction right</code>. Edge labels are quoted, or written after a colon. An id you use without declaring becomes a plain step.
            </p>
            <Example example={find("flow")} sources={sources} />
          </section>

          <section id="architecture">
            <h2>Architecture views</h2>
            <p>
              A view draws part of a model. <code>show</code> lists what to include (showing a group includes its children), <code>hide</code> removes things, and the groups around what you show stay. Edges are drawn when both ends are visible.
            </p>
            <Example example={find("architecture")} sources={sources} />
          </section>

          <section id="er">
            <h2>Database schemas</h2>
            <p>
              Tables hold one column per line: name, type, then any of <code>pk</code>, <code>fk</code>, <code>uk</code> and <code>null</code>, and an optional quoted note. Relations use crow’s foot ends, the same as Mermaid: <code>||</code> exactly one, <code>|o</code>/<code>o|</code> zero or one, <code>{'}'}o</code>/<code>o{'{'}</code> zero or many, <code>{'}'}|</code>/<code>|{'{'}</code> one or many. Use <code>..</code> instead of <code>--</code> for a non-identifying relation.
            </p>
            <Example example={find("er")} sources={sources} />
          </section>

          <section id="class">
            <h2>Class diagrams</h2>
            <p>
              Members are kept exactly as written; anything with parentheses is drawn as a method below the attributes. Relations read left to right: <code>--|&gt;</code> inherits, <code>..|&gt;</code> implements, <code>*--</code> composition, <code>o--</code> aggregation, <code>--&gt;</code> association, <code>..&gt;</code> dependency, <code>--</code> link. Each also works reversed, as in <code>Animal &lt;|-- Dog</code>. Parents are drawn above their children.
            </p>
            <Example example={find("class")} sources={sources} />
          </section>

          <section id="mindmap">
            <h2>Mind maps</h2>
            <p>
              One topic per line. Indentation sets the parent, and Markdown bullets (<code>-</code>, <code>*</code>, <code>+</code>) are accepted, so a pasted outline just works. Each top-level branch gets its own colour.
            </p>
            <Example example={find("mindmap")} sources={sources} />
          </section>

          <section id="gantt">
            <h2>Project plans</h2>
            <p>
              Tasks have an id, a label and a duration in days (<code>3d</code>) or weeks (<code>2w</code>). A task starts after the one above it unless you write <code>after a, b</code> or <code>on 2026-11-20</code>. Milestones have no duration. With <code>start</code> the axis shows dates; without it, day numbers.
            </p>
            <Example example={find("gantt")} sources={sources} />
          </section>

          {generated.map((item) => (
            <section id={item.kind} key={item.kind}>
              <h2>{item.kind === "network" ? "Network topologies" : `${item.spec.name}s`}</h2>
              <p>{item.spec.summary}</p>
              <ul className="docs-list">
                {item.spec.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
              <div className="example" data-name={item.name}>
                <pre className="code-block" dangerouslySetInnerHTML={{ __html: `<code>${highlightToHtml(item.spec.example)}</code>` }} />
                <ExampleDrawing name={item.name} sources={sources} />
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() =>
                    openExample({ id: item.kind, name: item.name, code: item.spec.example })
                  }
                >
                  Open in editor
                </button>
              </div>
            </section>
          ))}

          <p className="docs-part" id="language-group">
            Language reference
          </p>

          <section id="arrows">
            <h2>Arrows</h2>
            <p>Graph and sequence diagrams share these four arrow styles. Charts, boards, trees and Git graphs use their own data or hierarchy syntax.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Arrow</th>
                    <th>Style</th>
                    <th>Drawn as</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>-&gt;</code>
                    </td>
                    <td>sync</td>
                    <td>Solid line, filled head</td>
                  </tr>
                  <tr>
                    <td>
                      <code>-&gt;&gt;</code>
                    </td>
                    <td>async</td>
                    <td>Solid line, open head</td>
                  </tr>
                  <tr>
                    <td>
                      <code>--&gt;</code>
                    </td>
                    <td>reply</td>
                    <td>Dashed line, open head</td>
                  </tr>
                  <tr>
                    <td>
                      <code>-x</code>
                    </td>
                    <td>fail</td>
                    <td>Solid line, cross at the end</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="nodes">
            <h2>Node types</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Shape</th>
                    <th>Allowed in</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>person</code>
                    </td>
                    <td>Box with a person glyph</td>
                    <td>model, architecture, sequence</td>
                  </tr>
                  <tr>
                    <td>
                      <code>service</code>, <code>worker</code>
                    </td>
                    <td>Rounded box</td>
                    <td>model, architecture, sequence</td>
                  </tr>
                  <tr>
                    <td>
                      <code>store</code>
                    </td>
                    <td>Cylinder</td>
                    <td>model, architecture, sequence</td>
                  </tr>
                  <tr>
                    <td>
                      <code>queue</code>
                    </td>
                    <td>Horizontal cylinder</td>
                    <td>model, architecture, sequence</td>
                  </tr>
                  <tr>
                    <td>
                      <code>external</code>
                    </td>
                    <td>Dashed box</td>
                    <td>model, architecture, sequence</td>
                  </tr>
                  <tr>
                    <td>
                      <code>group</code>
                    </td>
                    <td>Dashed container with a title</td>
                    <td>model, architecture, flow</td>
                  </tr>
                  <tr>
                    <td>
                      <code>start</code>, <code>end</code>
                    </td>
                    <td>Pill</td>
                    <td>flow</td>
                  </tr>
                  <tr>
                    <td>
                      <code>step</code>
                    </td>
                    <td>Rounded box</td>
                    <td>flow</td>
                  </tr>
                  <tr>
                    <td>
                      <code>decision</code>
                    </td>
                    <td>Diamond</td>
                    <td>flow</td>
                  </tr>
                  <tr>
                    <td>
                      <code>state</code>
                    </td>
                    <td>Very rounded box</td>
                    <td>flow</td>
                  </tr>
                  <tr>
                    <td>
                      <code>table</code>
                    </td>
                    <td>Header with typed columns and key badges</td>
                    <td>er</td>
                  </tr>
                  <tr>
                    <td>
                      <code>class</code>, <code>interface</code>, <code>abstract</code>, <code>enum</code>
                    </td>
                    <td>Header, attributes and methods</td>
                    <td>class</td>
                  </tr>
                  <tr>
                    <td>
                      <code>task</code>, <code>milestone</code>
                    </td>
                    <td>Bar, diamond</td>
                    <td>gantt</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="icons">
            <h2>Cloud icons</h2>
            <p>
              Put <code>icon=&lt;name&gt;</code> on a node in a model, architecture, flow or swimlane. The node gets a coloured icon tile, and the service name goes under your label (it is left out when the label already says it). The icons are drawn by dg in one consistent line style, so they stay sharp at any size and work in light and dark themes. An unknown name is a warning with the closest match as a fix.
            </p>
            <Example example={find("icons")} sources={sources} />
            <p>
              Every icon, by provider. <code>dg icons aws queue</code> searches the same list from the command line, and agents call <code>list_icons</code>.
            </p>
            <div className="icon-catalog">
              {PROVIDERS.map((provider) => {
                const names = Object.entries(ICONS).filter(([, icon]) => icon.provider === provider);
                return (
                  <details className="icon-group" key={provider}>
                    <summary>{`${PROVIDER_NAMES[provider]} (${names.length})`}</summary>
                    <ul className="icon-names">
                      {names.map(([name, icon]) => (
                        <li key={name}>
                          <code>{name}</code> {icon.title}
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            </div>
          </section>

          <section id="colors">
            <h2>Colours</h2>
            <p>
              A diagram can carry its own palette. Add a <code>colors</code> block at the top level and name the slots you want to change; every slot you leave out keeps the theme’s colour. Colours are quoted hex values — <code>#rgb</code> or <code>#rrggbb</code>.
            </p>
            <pre
              className="code-block"
              dangerouslySetInnerHTML={{
                __html: `<code>${highlightToHtml(
                  'flow "Order flow"\ndirection right\n\ncolors {\n  background "#fbfbfd"\n  nodeFill "#e0f2fe"\n  nodeStroke "#0284c7"\n  line "#334155"\n  tone1 "#7c3aed"\n}\n',
                )}</code>`,
              }}
            />
            <ul className="docs-list">
              <li>
                <strong>Slots</strong>: <code>background</code>, <code>text</code>, <code>muted</code>, <code>line</code>, <code>lifeline</code>, <code>nodeFill</code>, <code>nodeStroke</code>, <code>noteFill</code>, <code>noteStroke</code>, <code>fragmentStroke</code>, <code>tabFill</code>, <code>groupFill</code>, <code>groupStroke</code>, <code>terminalFill</code>, <code>terminalStroke</code>, <code>recordHead</code>, <code>grid</code>, <code>onSolid</code>, <code>laneHead</code>, and <code>tone1</code> to <code>tone6</code> for the accent colours.
              </li>
              <li>
                <strong>Accents</strong>: <code>tone1 "#7c3aed"</code> sets one accent and works out the soft wash behind it; <code>tone2 "#f9e6ec" "#c2416b"</code> gives the soft colour and the strong colour outright.
              </li>
              <li>
                <strong>Both themes</strong>: the block sits on top of the light or the dark palette, so the same file reads well either way — SVG follows the reader, exports pick the theme for you.
              </li>
              <li>
                <strong>Mermaid</strong>: exporting to Mermaid drops the colours — Mermaid brings its own theme.
              </li>
            </ul>
          </section>

          <section id="layout">
            <h2>Layout hints and dragging</h2>
            <p>
              The automatic layout is right most of the time. When it isn’t, drag the node in the editor's preview: dg writes a <code>pin</code> line into an <code>@layout</code> section at the end of the file, so the position is part of the text, shows up in diffs, and works the same from the command line and for agents. Everything you didn't pin is still laid out automatically, and edges to a moved node are re-routed.
            </p>
            <ul className="docs-list">
              <li>
                <strong>Drag</strong> a node to pin it; it snaps to an 8&#8209;unit grid (hold <kbd>Alt</kbd> to place it freely). Drag a group by its title strip to move everything inside it.
              </li>
              <li>
                <strong>Arrow keys</strong> move the focused node by 8 (<kbd>Shift</kbd> for 40). <kbd>Delete</kbd> or a double-click unpins it.
              </li>
              <li>
                <strong>Reset positions</strong> in the preview toolbar removes every pin. Undo works as usual.
              </li>
              <li>
                <code>pin id x y</code> fixes the node's top-left corner in layout units. Pins apply to graph kinds: models, architecture, flow, state, schema, class and C4. Kinds such as sequence, gantt and Sankey lay themselves out and ignore them. <code>rank same a b</code> lines nodes up on one level of the flow.
              </li>
            </ul>
            <pre className="code-block" dangerouslySetInnerHTML={{ __html: `<code>${highlightToHtml(find("layout").code)}</code>` }} />
          </section>

          <section id="errors">
            <h2>Errors</h2>
            <p>Each problem has a code, a line and column, and a fix where one is clear. In the editor, use the fix button in the Problems panel or the lightbulb in the gutter.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["E001", "Unexpected character"],
                    ["E002", "Unterminated string"],
                    ["E101", "Missing or misspelt header (fixable)"],
                    ["E102", "Unknown statement (fixable when close to a keyword)"],
                    ["E103", "Duplicate id"],
                    ["E104", "Unknown node (fixable when close to a known id)"],
                    ["E105", "Group or block never closed"],
                    ["E106", "Stray <code>}</code>, <code>end</code> or <code>else</code>"],
                    ["E107", "Bad attribute"],
                    ["E108", "Bad direction (fixable)"],
                    ["E109", "Not allowed in this kind of diagram"],
                    ["E110", "Bad layout statement"],
                    ["E111", "Missing argument"],
                    ["E112", "Unexpected token"],
                    ["E113", "A used file can't be found"],
                    ["E115", "Bad value: a date, a duration, an amount, a point outside 0 to 1, or more than three Venn sets"],
                    ["E116", "Tasks that depend on each other in a loop, or Sankey flows that loop back"],
                    ["W201", "Warning: an undeclared id looks like a typo of a declared one (fixable)"],
                    ["W202", "Warning: unknown icon name (fixable when close to a known one)"],
                  ].map(([code, meaning]) => (
                    <tr key={code}>
                      <td>
                        <code>{code}</code>
                      </td>
                      <td dangerouslySetInnerHTML={{ __html: meaning ?? "" }} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <p className="docs-part" id="using-group">
            Using dg
          </p>

          <section id="export">
            <h2>Exporting</h2>
            <ul className="docs-list">
              <li>
                <strong>Copy for Docs</strong> puts a PNG on the clipboard at three times a Google Docs page width (1,872 px), so it reads at 100% zoom. Very tall diagrams are scaled down to stay under Docs' 25&#8209;megapixel limit.
              </li>
              <li>
                <strong>Download SVG</strong> gives a file that follows the reader's light or dark theme, which is what you want for GitHub and GitLab. It embeds the few letters of Inter it uses, so it looks the same everywhere. Commit it next to the <code>.dg</code> source and link it with <em>Copy Markdown snippet</em>.
              </li>
              <li>
                <strong>Download PNG</strong> gives a 2× image in the light or dark theme for Slides, Confluence, Notion or Slack.
              </li>
              <li>
                <strong>Download PDF</strong> gives a vector page the size of the diagram, with Inter embedded, for printing and attaching. <strong>Download JPEG</strong> is for tools that refuse PNG.
              </li>
            </ul>
            <h3>The source travels with the picture</h3>
            <p>
              SVG and PNG exports carry the diagram's text, and the text of any file it <code>use</code>s, inside the file: an SVG in its <code>&lt;metadata&gt;</code>, a PNG in a text chunk. For a browser PDF, save a separate <code>.dg</code> copy to edit later. To reopen a diagram with embedded source:
            </p>
            <ul className="docs-list">
              <li>Drop the SVG or PNG onto the editor and its files open, ready to change.</li>
              <li>
                <code>dg source diagram.png</code> prints the text; <code>-o folder</code> writes every file.
              </li>
              <li>
                Leave it out with <code>--no-source</code>, or <code>include_source: false</code> from an agent. Copy SVG markup in the editor never includes it. Apps that recompress images, such as some chat tools and Google Docs, may drop it.
              </li>
            </ul>
          </section>

          <section id="mermaid">
            <h2>Importing, and Mermaid out</h2>
            <p>
              Paste Mermaid, PlantUML, draw.io or D2 into the editor’s import dialog, drop the file on the page, run <code>dg import file</code>, or call <code>import_diagram</code> from an agent, and it becomes an editable <code>.dg</code> file. Mermaid: flowchart and graph, sequenceDiagram, erDiagram, classDiagram, stateDiagram-v2, mindmap, gantt, timeline, quadrantChart and sankey-beta. PlantUML: sequence, activity, class, state, component, use case, deployment and mind maps. draw.io: shapes, containers and positions (kept as pins). D2: shapes, containers, SQL tables, classes and sequence diagrams. Labels, shapes, subgraphs, blocks, keys, annotations, nested states, dates and dependencies come across; styling and click handlers don’t, and each line that isn’t carried over is listed at the top of the new file.
            </p>
            <p>
              Going the other way, <em>Copy as Mermaid</em> in the editor’s Export menu (or <code>dg export file.dg -f mermaid</code>) writes a Mermaid block that GitHub, GitLab and Notion render natively. Sequence, flow, schema, class, state, mind map, plan, timeline, quadrant and Sankey diagrams map to their Mermaid equivalents; architecture, swimlane, C4, org charts and Venn diagrams become flowcharts, and the export says what that leaves out.
            </p>
          </section>

          <section id="cli">
            <h2>Command line</h2>
            <p>
              <code>bin/dg</code> in the repository runs everything the editor does, for scripts, CI and agents without MCP. Paths default to the current folder and folders are searched for <code>.dg</code> files.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Command</th>
                    <th>What it does</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>dg render file.dg [-o out.png]</code>
                    </td>
                    <td>
                      Write an SVG next to the file, or PNG, JPEG or PDF from the output name; <code>--theme</code> and <code>--scale</code> as in the editor
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg export file.dg -f svg|png|jpeg|pdf|docs|mermaid|json [-o out|-]</code>
                    </td>
                    <td>
                      Any format; <code>-o -</code> prints Mermaid or JSON; <code>--no-source</code> leaves the text out
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg source file.svg|file.png [-o folder]</code>
                    </td>
                    <td>Get the diagram text back out of an exported image</td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg fmt [--check]</code>
                    </td>
                    <td>Rewrite files in canonical form, or fail if any would change</td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg validate [--json]</code>
                    </td>
                    <td>Every error with its position and fix; JSON for agents and CI</td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg check [--write]</code>
                    </td>
                    <td>
                      Fail when an SVG committed next to its <code>.dg</code> is out of date; <code>--write</code> refreshes it
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg import flow.mmd [-o out.dg]</code>
                    </td>
                    <td>
                      Mermaid to <code>.dg</code>; <code>-</code> reads standard input
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg kinds</code>, <code>dg reference [kind]</code>
                    </td>
                    <td>What can be drawn, and how</td>
                  </tr>
                  <tr>
                    <td>
                      <code>dg icons [words]</code>
                    </td>
                    <td>
                      Search the icon names, e.g. <code>dg icons gcp database</code>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>Exit codes: 0 fine, 1 problems found, 2 bad usage. In CI, run <code>dg fmt --check</code>, <code>dg validate</code> and <code>dg check</code>.</p>
          </section>

          <section id="agents">
            <h2>Agents and MCP</h2>
            <p>
              dg includes an optional <strong>local stdio MCP server</strong> that runs separately from the browser editor and does not read <code>dg:workspace</code>. Source and setup: <a href="https://github.com/AnujChhikara/diagram-platform" target="_blank" rel="noopener noreferrer">github.com/AnujChhikara/diagram-platform</a>. From the repository root:
            </p>
            <pre className="code-block">
              <code>{"git clone https://github.com/AnujChhikara/diagram-platform.git\ncd diagram-platform\npnpm install --frozen-lockfile"}</code>
            </pre>
            <p>
              Requires Git, Node.js 24+ and pnpm 11+. To use a fork, create one on GitHub, clone your fork&apos;s URL instead, and run the same <code>cd diagram-platform</code> and <code>pnpm install --frozen-lockfile</code>. Find your absolute checkout path with <code>pwd</code> (Windows PowerShell: <code>(Get-Location).Path</code>), then configure your client to start <code>node &quot;/absolute/path/to/diagram-platform/apps/mcp/src/main.ts&quot;</code>. If the path contains spaces, keep it quoted in shell commands and as one JSON/TOML string, using forward slashes or escaped backslashes.
            </p>
            <p>
              Restart or reload the client and ask it to call <code>list_kinds</code>; it should return dg&apos;s supported diagram kinds. MCP tools run with your file permissions. Edits with write enabled, imports and exports can overwrite files. Use absolute paths and check the destination folder exists before approving writes. AI clients and their providers may receive diagram source, rendered previews, prompts, and tool outputs under their own privacy policies, so avoid putting secrets in diagrams or files.
            </p>
            <p>
              <AppLink className="btn" href="/agents">
                Set up local MCP
              </AppLink>
            </p>
            <p>
              Without MCP, an agent with a shell can use the <a href="#cli">command line</a>, and a chat model can read <a href="/llms.txt">llms.txt</a>, the whole language on one page.
            </p>
          </section>

          <section id="shortcuts">
            <h2>Editor shortcuts</h2>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td>
                      <kbd>⌘</kbd> <kbd>S</kbd> / <kbd>Ctrl</kbd> <kbd>S</kbd>
                    </td>
                    <td>Format the file</td>
                  </tr>
                  <tr>
                    <td>
                      <kbd>⌘</kbd> <kbd>Enter</kbd>
                    </td>
                    <td>Render now</td>
                  </tr>
                  <tr>
                    <td>
                      <kbd>Ctrl</kbd> <kbd>Space</kbd>
                    </td>
                    <td>Suggest keywords, node types and ids</td>
                  </tr>
                  <tr>
                    <td>
                      <kbd>Ctrl</kbd> + scroll, or <kbd>+</kbd> <kbd>-</kbd> <kbd>0</kbd> on the preview
                    </td>
                    <td>
                      Zoom; <kbd>0</kbd> fits the diagram
                    </td>
                  </tr>
                  <tr>
                    <td>Drag the preview</td>
                    <td>Pan around a large diagram</td>
                  </tr>
                  <tr>
                    <td>Drag a node, or focus it and press the arrow keys</td>
                    <td>
                      Pin it in place (<kbd>Shift</kbd> moves further, <kbd>Alt</kbd> skips the grid)
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <kbd>Delete</kbd> or double-click on a node
                    </td>
                    <td>Unpin it</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>

      <button
        className="icon-btn sound-toggle fixed bottom-5 right-5 z-[15] w-[38px] h-[38px] border border-[var(--border)] rounded-full bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] backdrop-blur-[8px] shadow-[var(--shadow-sm)]"
        type="button"
        aria-pressed={sound}
        title={sound ? "Scroll sound on: click to turn off" : "Scroll sound off: click to turn on"}
        onClick={() => {
          const next = !soundEnabled();
          setSound(next);
          void setSoundEnabled(next);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M11 5 6 9H3v6h3l5 4z" />
          {sound ? (
            <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
          ) : (
            <path d="m16 9 5 6M21 9l-5 6" />
          )}
        </svg>
        <span className="visually-hidden">Scroll sound</span>
      </button>
    </>
  );
}
