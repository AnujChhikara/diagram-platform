import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  FolderOpen,
  ShieldAlert,
  Terminal,
  Wrench,
} from "lucide-react";
import { AppLink } from "../../components/AppLink.tsx";
import { Button } from "../../components/ui/button.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { copyText, toast } from "../../shared/ui.ts";

const REPO_URL = "https://github.com/AnujChhikara/diagram-platform";
const HOSTED_URL = "https://diagrams.madebetter.dev";
const MCP_ENTRY = "/absolute/path/to/diagram-platform/apps/mcp/src/main.ts";
const MCP_COMMAND = `node "${MCP_ENTRY}"`;
const CLONE_COMMANDS = `git clone ${REPO_URL}.git\ncd diagram-platform\npnpm install --frozen-lockfile`;
const PATH_COMMANDS = "pwd";
const WINDOWS_PATH_COMMANDS = "(Get-Location).Path";

type Snippet = { label: string; code: string };
type ClientConfig = {
  id: string;
  name: string;
  intro: string;
  snippets: Snippet[];
  check: string;
};

function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

const LOCAL_CLIENTS: ClientConfig[] = [
  {
    id: "json",
    name: "MCP JSON",
    intro: "Standard stdio configuration accepted by most MCP clients.",
    snippets: [
      {
        label: "mcp.json",
        code: prettyJson({
          mcpServers: {
            dg: {
              command: "node",
              args: [MCP_ENTRY],
            },
          },
        }),
      },
    ],
    check:
      "Restart or reload your MCP client and ask it to call list_kinds. It should return dg's supported diagram kinds.",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    intro:
      "Register the local stdio server once using Node.js. No tokens, environment variables, or API keys are required.",
    snippets: [
      {
        label: "Terminal",
        code: `claude mcp add dg -- node "${MCP_ENTRY}"`,
      },
    ],
    check:
      "Run claude mcp list, or /mcp inside Claude Code, and confirm dg appears as a local stdio server; then ask Claude Code to call list_kinds.",
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    intro:
      "Open Settings, Developer, Edit Config, add dg under mcpServers, and restart Claude Desktop.",
    snippets: [
      {
        label: "claude_desktop_config.json",
        code: prettyJson({
          mcpServers: {
            dg: {
              command: "node",
              args: [MCP_ENTRY],
            },
          },
        }),
      },
    ],
    check:
      "After restarting Claude Desktop, dg's tools appear in the tools menu for a new chat; ask it to call list_kinds.",
  },
  {
    id: "cursor",
    name: "Cursor",
    intro: "Add the local stdio entry to your Cursor MCP configuration.",
    snippets: [
      {
        label: "mcp.json",
        code: prettyJson({
          mcpServers: {
            dg: {
              command: "node",
              args: [MCP_ENTRY],
            },
          },
        }),
      },
    ],
    check:
      "Reload MCP servers in Cursor settings, confirm dg lists its tools, and ask Cursor to call list_kinds.",
  },
  {
    id: "vscode",
    name: "VS Code",
    intro: "Configure dg as a local stdio server in your workspace MCP config.",
    snippets: [
      {
        label: ".vscode/mcp.json",
        code: prettyJson({
          servers: {
            dg: {
              type: "stdio",
              command: "node",
              args: [MCP_ENTRY],
            },
          },
        }),
      },
    ],
    check:
      "Run MCP: List Servers from the Command Palette, start dg, check its available tools, and ask it to call list_kinds.",
  },
  {
    id: "codex",
    name: "Codex",
    intro: "Add a stdio MCP server block to your Codex configuration.",
    snippets: [
      {
        label: "config.toml",
        code: `[mcp_servers.dg]\ncommand = "node"\nargs = ["${MCP_ENTRY}"]`,
      },
    ],
    check: "Open a new terminal, verify dg appears in your Codex MCP server list, and ask Codex to call list_kinds.",
  },
  {
    id: "opencode",
    name: "OpenCode",
    intro: "Register dg as a local MCP server in your OpenCode configuration.",
    snippets: [
      {
        label: "opencode.json",
        code: prettyJson({
          mcp: {
            dg: {
              type: "local",
              command: ["node", MCP_ENTRY],
              enabled: true,
            },
          },
        }),
      },
    ],
    check: "Run opencode mcp list, confirm dg is enabled, and ask OpenCode to call list_kinds.",
  },
];

const MCP_TOOLS: { name: string; description: string }[] = [
  {
    name: "list_kinds",
    description:
      "Every diagram kind dg can draw, with what it is for, its node types, and a short example.",
  },
  {
    name: "language_reference",
    description:
      "Syntax for a single kind (short) or the full language reference across all kinds.",
  },
  {
    name: "list_icons",
    description:
      "Search cloud and technology icon names (for example \"aws queue\" or \"postgres\").",
  },
  {
    name: "list_examples, get_example",
    description: "List bundled .dg examples and read the source of one example.",
  },
  {
    name: "validate",
    description:
      "Parse a diagram and return errors/warnings with line, column, fixes, and optional JSON model.",
  },
  {
    name: "format",
    description: "Return canonical .dg text if the diagram parses cleanly.",
  },
  {
    name: "render",
    description:
      "Render PNG preview images or SVG markup, including layout notes and node positions for pinning.",
  },
  {
    name: "quality",
    description:
      "Check a rendered diagram for collisions, crossings, contrast, clipped labels, and page fit.",
  },
  {
    name: "optimize_layout",
    description:
      "Read-only proposal comparing the current layout with the alternate layered direction at a destination preset.",
  },
  {
    name: "edit",
    description:
      "Apply structured edits (add_node, remove, rename, set_label, set_attr, connect, disconnect, add_field, remove_field, set_series, pin, unpin, set_direction). Optional write: true updates a local file.",
  },
  {
    name: "import_diagram, import_mermaid",
    description:
      "Convert Mermaid, PlantUML, draw.io, or D2 into .dg text, optionally writing to a local output file.",
  },
  {
    name: "export",
    description:
      "Write SVG, PNG, JPEG, PDF, a Google Docs-sized PNG, Mermaid, or JSON to disk (or return Mermaid/JSON text with output \"-\").",
  },
];

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const onCopy = async (): Promise<void> => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      toast("Copied");
    } else {
      toast("Could not copy; select the text instead", "error");
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1.5 px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
      onClick={() => void onCopy()}
      aria-label={`${label} snippet`}
    >
      {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      <span>{copied ? "Copied" : label}</span>
    </Button>
  );
}

export function AgentsPage() {
  usePageMeta(
    "Agents (local MCP) · dg",
    "Run dg's optional local stdio MCP server with Node.js so your own AI client can validate, render, edit, import, and export local .dg files.",
  );
  const navigate = useNavigate();
  const route = useLocation();
  const [selected, setSelected] = useState<string>("json");

  useEffect(() => {
    const hash = route.hash.slice(1);
    if (hash && LOCAL_CLIENTS.some((client) => client.id === hash)) {
      setSelected(hash);
    }
  }, [route.hash]);

  const current = LOCAL_CLIENTS.find((client) => client.id === selected) ?? LOCAL_CLIENTS[0]!;

  return (
    <main id="main" className="pb-20">
      <section
        className="relative pt-14 pb-12 max-[720px]:pt-10 max-[720px]:pb-8"
        aria-labelledby="agents-title"
      >
        <div className="mx-auto grid w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] grid-cols-[minmax(0,1fr)_minmax(0,420px)] items-start gap-10 max-[940px]:grid-cols-1">
          <div className="min-w-0 space-y-5">
            <p className="eyebrow">Optional local MCP server</p>
            <h1
              id="agents-title"
              className="text-[clamp(34px,5vw,54px)] font-semibold leading-[1.06] tracking-[-0.04em]"
            >
              Connect your own local AI client.
            </h1>
            <p className="lead max-w-[44ch] text-[17px]">
              The dg browser editor works completely standalone with no server or sign-in. If you also want an AI client on your machine to validate, render, edit, import, or export <code className="text-[var(--text)]">.dg</code> files, run dg&apos;s optional <strong className="text-[var(--text)] font-semibold">local stdio MCP server</strong> using Node.js.
            </p>
            <p className="max-w-[52ch] text-sm leading-relaxed text-[var(--text-muted)]">
              Prefer the browser alone? Use the hosted app at{" "}
              <a
                className="underline text-[var(--text)]"
                href={HOSTED_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                diagrams.madebetter.dev
              </a>
              . The source code and setup live at{" "}
              <a
                className="underline text-[var(--text)]"
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                github.com/AnujChhikara/diagram-platform
              </a>
              .
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <a className="btn btn-primary" href="#mcp-setup">
                Set up local MCP
                <ArrowRight aria-hidden="true" />
              </a>
              <a
                className="btn"
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Source on GitHub
              </a>
              <AppLink className="btn" href="/docs#agents">
                Read docs
              </AppLink>
              <AppLink className="btn btn-ghost" href="/editor">
                Open editor
              </AppLink>
            </div>
          </div>

          <div className="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.06em] text-[var(--text-faint)]">
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                Local stdio command
              </span>
              <CopyButton text={MCP_COMMAND} />
            </div>
            <pre className="code-block bg-[var(--surface-2)] whitespace-pre-wrap break-all text-[12.5px]">
              <code>{MCP_COMMAND}</code>
            </pre>
            <ul className="m-0 grid list-none gap-2 border-t border-[var(--border)] pt-4 p-0 text-sm text-[var(--text-muted)]">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] font-mono text-[11px] font-semibold text-[var(--text)]">
                  1
                </span>
                <span>Requires Git, Node.js 24+ and pnpm 11+</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] font-mono text-[11px] font-semibold text-[var(--text)]">
                  2
                </span>
                <span>Clone and run <code className="text-[var(--text)]">pnpm install --frozen-lockfile</code> from the repository root</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] font-mono text-[11px] font-semibold text-[var(--text)]">
                  3
                </span>
                <span>No tokens, accounts, remote endpoints, or API keys needed</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="py-4" aria-labelledby="local-scope-title">
        <div className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)]">
          <div className="grid gap-4 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 md:grid-cols-3 md:gap-6">
            <div className="space-y-1.5">
              <h2 id="local-scope-title" className="flex items-center gap-2 text-[15px] font-semibold">
                <FolderOpen className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                Separate from the browser
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                The stdio MCP server does <strong className="text-[var(--text)] font-medium">not</strong> read or sync with your browser&apos;s <code className="text-[var(--text)]">dg:workspace</code> storage. It works on inline text, JSON models, or <code className="text-[var(--text)]">.dg</code> files on disk.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold">
                <Wrench className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                No hosted backend
              </h3>
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                There is no dg cloud API, sign-in flow, or API key. MCP tools run with your file permissions. Edits with write enabled, imports and exports can overwrite files. Use absolute paths and check the destination folder exists before approving writes.
              </p>
            </div>
            <div className="space-y-1.5">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold">
                <ShieldAlert className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                AI client privacy
              </h3>
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                dg has no built-in AI model. Your chosen AI client or provider may receive diagram source, rendered previews, prompts, and tool outputs under its own privacy and retention policy. MCP exports include diagram source in SVG, PNG and PDF by default. Set <code>include_source</code> to false to omit it.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="py-12" id="mcp-setup" aria-labelledby="setup-title">
        <div className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] space-y-6">
          <div className="space-y-2">
            <h2 id="setup-title" className="text-[clamp(24px,3vw,30px)]">
              Set it up locally
            </h2>
            <p className="text-[var(--text-muted)]">
              Clone the public repository at{" "}
              <a className="underline text-[var(--text)]" href={REPO_URL} target="_blank" rel="noopener noreferrer">
                github.com/AnujChhikara/diagram-platform
              </a>{" "}
              (or your fork), install once, then replace{" "}
              <code className="text-[var(--text)]">/absolute/path/to/diagram-platform</code> in the configs with your absolute checkout path.
            </p>
          </div>

          <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-8 p-0 [counter-reset:step]">
            <li className="relative min-w-0 pl-12 [counter-increment:step] before:absolute before:top-0 before:left-0 before:z-10 before:grid before:h-[30px] before:w-[30px] before:place-items-center before:rounded-full before:border before:border-[var(--border-strong)] before:bg-[var(--surface)] before:font-mono before:text-[13px] before:content-[counter(step)] after:absolute after:top-9 after:bottom-[-24px] after:left-[15px] after:border-l after:border-[var(--border)]">
              <div className="space-y-3">
                <h3 className="pt-0.5 text-lg">Clone and install from the repository root</h3>
                <p className="text-sm text-[var(--text-muted)]">
                  With Git, Node.js 24+ and pnpm 11+ installed, clone the public repository and install workspace dependencies once. If you fork the repository, use your fork’s URL in the first command.
                </p>
                <div className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="mb-2 flex items-center justify-between gap-2 font-mono text-xs text-[var(--text-faint)]">
                    <span>Terminal · public repository</span>
                    <CopyButton text={CLONE_COMMANDS} />
                  </div>
                  <pre className="code-block bg-[var(--surface-2)] whitespace-pre text-[13px]">
                    <code>{CLONE_COMMANDS}</code>
                  </pre>
                </div>
              </div>
            </li>

            <li className="relative min-w-0 pl-12 [counter-increment:step] before:absolute before:top-0 before:left-0 before:z-10 before:grid before:h-[30px] before:w-[30px] before:place-items-center before:rounded-full before:border before:border-[var(--border-strong)] before:bg-[var(--surface)] before:font-mono before:text-[13px] before:content-[counter(step)] after:absolute after:top-9 after:bottom-[-24px] after:left-[15px] after:border-l after:border-[var(--border)]">
              <div className="space-y-3">
                <h3 className="pt-0.5 text-lg">Find your absolute checkout path</h3>
                <p className="text-sm text-[var(--text-muted)]">
                  Run this from the checkout root. Use the printed absolute path wherever <code className="text-[var(--text)]">/absolute/path/to/diagram-platform</code> appears below.
                </p>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="mb-2 flex items-center justify-between gap-2 font-mono text-xs text-[var(--text-faint)]">
                      <span>Terminal · macOS / Linux</span>
                      <CopyButton text={PATH_COMMANDS} />
                    </div>
                    <pre className="code-block bg-[var(--surface-2)] whitespace-pre text-[13px]">
                      <code>{PATH_COMMANDS}</code>
                    </pre>
                  </div>
                  <div className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="mb-2 flex items-center justify-between gap-2 font-mono text-xs text-[var(--text-faint)]">
                      <span>Terminal · Windows PowerShell</span>
                      <CopyButton text={WINDOWS_PATH_COMMANDS} />
                    </div>
                    <pre className="code-block bg-[var(--surface-2)] whitespace-pre text-[13px]">
                      <code>{WINDOWS_PATH_COMMANDS}</code>
                    </pre>
                  </div>
                </div>
                <p className="text-sm text-[var(--text-muted)]">
                  If the path contains spaces, keep it quoted in shell commands and as one JSON/TOML string, using forward slashes or escaped backslashes. For example: <code className="break-all text-[var(--text)]">node &quot;/absolute/path with spaces/diagram-platform/apps/mcp/src/main.ts&quot;</code>.
                </p>
              </div>
            </li>

            <li className="relative min-w-0 pl-12 [counter-increment:step] before:absolute before:top-0 before:left-0 before:z-10 before:grid before:h-[30px] before:w-[30px] before:place-items-center before:rounded-full before:border before:border-[var(--border-strong)] before:bg-[var(--surface)] before:font-mono before:text-[13px] before:content-[counter(step)] after:absolute after:top-9 after:bottom-[-24px] after:left-[15px] after:border-l after:border-[var(--border)]">
              <div className="space-y-3 min-w-0">
                <h3 className="pt-0.5 text-lg">Add the stdio MCP config to your client</h3>
                <div className="min-w-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
                  <div
                    className="flex min-w-0 max-w-full gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--surface-2)] p-2 [scrollbar-width:none]"
                    role="tablist"
                    aria-label="MCP client"
                  >
                    {LOCAL_CLIENTS.map((client) => {
                      const active = current.id === client.id;
                      return (
                        <button
                          key={client.id}
                          type="button"
                          role="tab"
                          id={`client-${client.id}`}
                          aria-controls="client-panel"
                          aria-selected={active}
                          tabIndex={active ? 0 : -1}
                          data-client={client.id}
                          className={
                            "flex-none h-11 min-h-[44px] cursor-pointer rounded-[var(--radius)] border px-3.5 text-sm font-[550] transition-colors " +
                            (active
                              ? "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)]"
                              : "border-transparent bg-transparent text-[var(--text-muted)] hover:text-[var(--text)]")
                          }
                          onClick={() => {
                            setSelected(client.id);
                            void navigate({ hash: `#${client.id}` }, { replace: true });
                          }}
                          onKeyDown={(event) => {
                            const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                            if (step === 0) return;
                            event.preventDefault();
                            const index = LOCAL_CLIENTS.findIndex((item) => item.id === current.id);
                            const next = LOCAL_CLIENTS[(index + step + LOCAL_CLIENTS.length) % LOCAL_CLIENTS.length]!;
                            setSelected(next.id);
                            void navigate({ hash: `#${next.id}` }, { replace: true });
                            document.getElementById(`client-${next.id}`)?.focus();
                          }}
                        >
                          {client.name}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    id="client-panel"
                    role="tabpanel"
                    aria-labelledby={`client-${current.id}`}
                    className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 p-6"
                  >
                    <p className="text-sm text-[var(--text-muted)]">{current.intro}</p>
                    <p className="text-sm text-[var(--text-muted)]">
                      Replace <code className="text-[var(--text)]">/absolute/path/to/diagram-platform</code> with the absolute checkout path from step 2. Quotes keep paths with spaces working in shell commands, JSON, and TOML.
                    </p>
                    {current.snippets.map((snippet) => (
                      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" key={snippet.label}>
                        <div className="flex min-w-0 items-center justify-between gap-2 font-mono text-xs text-[var(--text-faint)]">
                          <span>{snippet.label}</span>
                          <CopyButton text={snippet.code} />
                        </div>
                        <pre className="code-block max-w-full min-w-0 bg-[var(--surface-2)] whitespace-pre text-[13px]">
                          <code>{snippet.code}</code>
                        </pre>
                      </div>
                    ))}
                    <p className="text-sm text-[var(--text-muted)]">
                      <strong className="font-semibold text-[var(--text)]">Check it: </strong>
                      {current.check}
                    </p>
                  </div>
                </div>
              </div>
            </li>

            <li className="relative min-w-0 pl-12 [counter-increment:step] before:absolute before:top-0 before:left-0 before:z-10 before:grid before:h-[30px] before:w-[30px] before:place-items-center before:rounded-full before:border before:border-[var(--border-strong)] before:bg-[var(--surface)] before:font-mono before:text-[13px] before:content-[counter(step)]">
              <div className="space-y-3">
                <h3 className="pt-0.5 text-lg">Verify with list_kinds and a prompt</h3>
                <p className="text-sm text-[var(--text-muted)]">
                  Restart or reload your client, then ask it to call <code className="text-[var(--text)]">list_kinds</code>. It should return dg&apos;s supported diagram kinds; if it does not, check the absolute path, Node.js 24+, and that dependencies are installed. Then try one of these prompts against local files:
                </p>
                <ul className="m-0 grid list-none gap-2.5 p-0">
                  {[
                    "Draw a sequence diagram of a password reset flow and export it as docs/reset.svg.",
                    "Read docker-compose.yml and write an architecture diagram with cloud icons to infra.dg.",
                    "Create an ER diagram from schema.sql, validate it, and render a PNG preview.",
                    "Convert diagram.mmd from Mermaid to dg and fix any layout warnings.",
                  ].map((prompt) => (
                    <li
                      key={prompt}
                      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text)] before:mr-2.5 before:font-mono before:font-medium before:text-[var(--text-faint)] before:content-['›']"
                    >
                      {prompt}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="py-12" aria-labelledby="tools-title">
        <div className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] space-y-5">
          <div className="space-y-2">
            <h2 id="tools-title" className="text-[clamp(24px,3vw,30px)]">
              Tools exposed over local stdio
            </h2>
            <p className="text-[var(--text-muted)]">
              Every diagram tool accepts inline <code className="text-[var(--text)]">source</code> text, a JSON <code className="text-[var(--text)]">model</code>, or a local <code className="text-[var(--text)]">path</code> to a <code className="text-[var(--text)]">.dg</code> file (plus optional <code className="text-[var(--text)]">files</code> for <code className="text-[var(--text)]">use</code> imports).
            </p>
          </div>
          <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full border-collapse text-[14.5px]">
              <thead>
                <tr>
                  <th className="border-b border-[var(--border)] px-5 py-3 text-start align-bottom">Tool</th>
                  <th className="border-b border-[var(--border)] px-5 py-3 text-start align-bottom">What it does</th>
                </tr>
              </thead>
              <tbody>
                {MCP_TOOLS.map((tool, index) => {
                  const last = index === MCP_TOOLS.length - 1;
                  return (
                    <tr key={tool.name}>
                      <td
                        className={`px-5 py-3 align-top whitespace-nowrap max-[720px]:whitespace-normal ${last ? "" : "border-b border-[var(--border)]"}`}
                      >
                        <code className="text-[var(--text)]">{tool.name}</code>
                      </td>
                      <td
                        className={`px-5 py-3 align-top text-[var(--text-muted)] ${last ? "" : "border-b border-[var(--border)]"}`}
                      >
                        {tool.description}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="py-6" aria-labelledby="alternatives-title">
        <div className="mx-auto grid w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] gap-4 md:grid-cols-2">
          <div className="grid content-start justify-items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 id="alternatives-title" className="flex items-center gap-2 text-lg">
              <BookOpen className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              No MCP? Paste llms.txt
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              For a chat client without MCP tools, share <a className="underline text-[var(--text)]" href="/llms.txt">llms.txt</a> (every diagram kind, arrow, icon name, and error code) and ask for a <code className="text-[var(--text)]">.dg</code> file. Then paste the result into the local browser editor.
            </p>
            <a className="btn" href="/llms.txt">
              Open llms.txt
            </a>
          </div>

          <div className="grid content-start justify-items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="flex items-center gap-2 text-lg">
              <Code2 className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              Prefer the shell?
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Run <code className="text-[var(--text)]">pnpm dg</code> (or <code className="text-[var(--text)]">bin/dg</code>) directly for validation, formatting, rendering, importing, and exporting in local scripts or CI.
            </p>
            <AppLink className="btn" href="/docs#cli">
              CLI reference
            </AppLink>
          </div>
        </div>
      </section>
    </main>
  );
}
