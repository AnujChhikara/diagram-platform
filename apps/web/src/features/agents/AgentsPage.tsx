import { LoadingRows } from "../../components/Loading.tsx";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createToken, listTokens, revokeToken, type ApiToken } from "../../shared/cloud.ts";
import { confirmDialog } from "../../shared/confirm.ts";
import { exactTime, timeAgo } from "../../shared/time.ts";
import { toast } from "../../shared/ui.ts";
import { keys } from "../../app/keys.ts";
import { useSessionState } from "../../app/session.ts";
import { usePageMeta } from "../../app/meta.ts";
import { MCP_URL, TOKEN_PLACEHOLDER, remoteClients, type Client } from "./clients.ts";

function TokenPanel({ userId, onToken }: { userId: string; onToken: (token: string) => void }) {
  const [freshToken, setFreshToken] = useState<string | undefined>(undefined);
  const tokens = useQuery({ queryKey: keys.private.tokens(userId), queryFn: ({ signal }) => listTokens(signal), staleTime: 30_000 });
  const create = useMutation({
    mutationFn: (name: string) => createToken(name),
    onSuccess: (made) => {
      setFreshToken(made.token);
      onToken(made.token);
      void tokens.refetch();
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not create the token", "error"),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeToken(id),
    onSuccess: () => void tokens.refetch(),
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not revoke", "error"),
  });

  const rows = tokens.data ?? [];

  const onRevoke = async (token: ApiToken): Promise<void> => {
    const sure = await confirmDialog({
      title: `Revoke ${token.name}?`,
      message: "Agents using this token lose access to your account straight away.",
      action: "Revoke",
      danger: true,
    });
    if (!sure) return;
    revoke.mutate(token.id);
  };

  return (
    <div className="token-panel">
      <h3>Access tokens</h3>
      <form
        className="token-form"
        onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("name") as HTMLInputElement;
          const name = input.value.trim();
          if (!name) return;
          create.mutate(name, { onSuccess: () => (input.value = "") });
        }}
      >
        <input type="text" name="name" required maxLength={60} placeholder="Name it, for example Claude Code on my laptop" className="token-name" aria-label="Token name" />
        <button className="btn btn-primary" type="submit" disabled={create.isPending}>
          Create token
        </button>
      </form>
      {freshToken ? (
        <div className="token-reveal">
          <p>Copy this token now. It won't be shown again; the setup below already uses it.</p>
          <div className="share-row">
            <input type="text" readOnly value={freshToken} className="share-url" aria-label="New access token" onFocus={(event) => event.currentTarget.select()} />
            <button
              className="btn btn-primary"
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(freshToken);
                  toast("Copied");
                } catch {
                  toast("Could not copy; select the text instead", "error");
                }
              }}
            >
              Copy
            </button>
          </div>
        </div>
      ) : null}
      {tokens.isPending ? <LoadingRows label="Loading access tokens…" /> : tokens.isError ? (
        <div role="alert"><p>Could not load access tokens.</p><button className="btn" type="button" onClick={() => void tokens.refetch()}>Try again</button></div>
      ) : rows.length > 0 ? (
        <ul className="token-list">
          {rows.map((token) => (
            <li className="token-row" key={token.id}>
              <div className="token-info">
                <strong>{token.name}</strong>
                <span title={`Created ${exactTime(token.createdAt)}`}>
                  {token.prefix}… · created {timeAgo(token.createdAt)} · {token.lastUsedAt === null ? "never used" : `last used ${timeAgo(token.lastUsedAt)}`}
                </span>
              </div>
              <button className="btn btn-ghost token-revoke" type="button" onClick={() => void onRevoke(token)}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="token-empty">No tokens yet. Each agent or machine gets its own, so you can revoke one without the others.</p>
      )}
    </div>
  );
}

export function AgentsPage() {
  const session = useSessionState();
  const identity = session.status === "signed-in" ? session.user.id : session.status;
  return <AgentsContent key={identity} />;
}

function AgentsContent() {
  usePageMeta(
    "Agents · dg",
    "Connect dg to Claude Code, Codex, OpenCode, Cursor, VS Code, Gemini CLI or any MCP client, so your agent can draw, check and export diagrams.",
  );
  const session = useSessionState();
  const navigate = useNavigate();
  const route = useLocation();
  const [selected, setSelected] = useState("claude-code");
  const [freshToken, setFreshToken] = useState<string | undefined>(undefined);
  const [previewTab, setPreviewTab] = useState("chat");

  const signedIn = session.status === "signed-in";

  useEffect(() => {
    const hash = route.hash.slice(1);
    if (hash) setSelected(hash);
  }, [route.hash]);

  // The token is scoped to the dg account, so the server URL is where the
  // product runs — not where this page happens to be open.
  const clients: Client[] = useMemo(() => remoteClients(MCP_URL, freshToken ?? TOKEN_PLACEHOLDER), [freshToken]);

  const current = clients.find((client) => client.id === selected) ?? clients[0]!;

  const onCreateToken = (token: string): void => {
    setFreshToken(token);
  };

  return (
    <main id="main">
      <section className="agents-hero agents-hero-split">
        <img className="agents-hero-backdrop" src="/images/alpine-panorama.webp" alt="" aria-hidden="true" />
        <div className="container agents-hero-grid">
          <div className="agents-hero-copy">
            <p className="eyebrow">AI diagramming agents</p>
            <h1>AI that diagrams with you.</h1>
            <p className="lead">
              Connect an external supported agent to dg. You write and run the prompt in that agent, review its diagram, and rerun it when the source changes. dg gives that external agent real diagram tools over your saved diagrams; it is not a built-in chatbot, and there is no background sync or live collaboration yet.
            </p>
            <div className="agents-hero-actions">
              <a className="btn btn-primary" href="#agent-setup">
                Connect your agent
              </a>
              <button className="btn" type="button" onClick={() => setPreviewTab("agents")}>
                See how it works
              </button>
            </div>
            <div className="server-row">
              <code>{MCP_URL}</code>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(MCP_URL);
                    toast("Copied");
                  } catch {
                    toast("Could not copy; select the text instead", "error");
                  }
                }}
              >
                Copy
              </button>
            </div>
            <p className="server-note">This URL plus one access token below is everything an agent needs.</p>
          </div>

          <div className="agents-preview-panel" aria-label="Illustrative agent workflow">
            <div className="agents-preview-tabs" role="tablist" aria-label="Agent preview">
              {["chat", "agents", "history"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={previewTab === tab}
                  className="agents-preview-tab"
                  onClick={() => setPreviewTab(tab)}
                >
                  {tab === "chat" ? "Chat" : tab === "agents" ? "Agents" : "History"}
                </button>
              ))}
            </div>
            <div className="agents-preview-body">
              {previewTab === "chat" ? (
                <>
                  <p className="agents-sample-prompt">“Turn our docker-compose.yml into an architecture diagram with cloud icons.”</p>
                  <ol className="agents-workflow-checks">
                    <li>✓ Picked the architecture kind</li>
                    <li>✓ Wrote system.dg and view.dg</li>
                    <li>✓ Validated and rendered a preview</li>
                    <li>✓ Exported an SVG for the repo</li>
                    <li>✓ Left a version in history</li>
                    <li>✓ Ready to refine with edits</li>
                  </ol>
                </>
              ) : null}
              {previewTab === "agents" ? (
                <div className="agents-preview-arch" aria-label="Sample architecture diagram">
                  <svg viewBox="0 0 320 180" className="agents-arch-svg" role="img">
                    <rect x="10" y="10" width="90" height="40" rx="8" className="arch-box" />
                    <text x="55" y="35" textAnchor="middle" className="arch-text">Gateway</text>
                    <rect x="120" y="10" width="90" height="40" rx="8" className="arch-box" />
                    <text x="165" y="35" textAnchor="middle" className="arch-text">Orders</text>
                    <rect x="230" y="10" width="80" height="40" rx="8" className="arch-box" />
                    <text x="270" y="35" textAnchor="middle" className="arch-text">Billing</text>
                    <rect x="120" y="90" width="90" height="40" rx="8" className="arch-box" />
                    <text x="165" y="115" textAnchor="middle" className="arch-text">Database</text>
                    <line x1="55" y1="50" x2="165" y2="90" className="arch-line" />
                    <line x1="165" y1="50" x2="165" y2="90" className="arch-line" />
                    <line x1="270" y1="50" x2="165" y2="90" className="arch-line" />
                  </svg>
                  <p className="agents-preview-note">Illustrative external-agent workflow, not a built-in AI chat endpoint.</p>
                </div>
              ) : null}
              {previewTab === "history" ? (
                <ul className="agents-history-list">
                  <li>v3 · Exported SVG for repo</li>
                  <li>v2 · Added cloud icons</li>
                  <li>v1 · Initial architecture</li>
                </ul>
              ) : null}
            </div>
            <p className="agents-preview-footnote">
              Controls change the preview only. Real setup and token creation are below.
            </p>
          </div>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="tools-title">
        <div className="container narrow">
          <h2 id="tools-title">Works with your tools</h2>
          <div className="tool-tile-grid">
            {["Claude Code", "Cursor", "VS Code", "OpenCode", "Gemini CLI"].map((tool) => (
              <div className="tool-tile" key={tool}>
                <span className="tool-tile-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="4" width="16" height="16" rx="4" />
                    <path d="M8 12h8M12 8v8" />
                  </svg>
                </span>
                <span>{tool}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="workflows-title">
        <div className="container narrow">
          <h2 id="workflows-title">Built for real workflows</h2>
          <div className="workflow-card-grid">
            {[
              ["Natural language editing", "Describe changes and let the agent apply structured edits."],
              ["Code-aware workflows", "Read a repo and draw what is actually there."],
              ["Safe and reviewable changes", "Validate before save; every save is a version."],
              ["Local or remote MCP access", "Use the local server or your dg account."],
            ].map(([title, body]) => (
              <article className="workflow-card" key={title}>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="process-title">
        <div className="container narrow">
          <h2 id="process-title">From prompt to validated diagram</h2>
          <ol className="agent-process-list">
            {["Describe", "Analyse", "Generate", "Validate", "Keep in sync"].map((step, index) => (
              <li key={step}>
                <span className="agent-step-no">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="container narrow">
        <p className="band-lead">
          These labels describe a manual loop you run in your own agent. dg does not generate diagrams itself, run agents in the background, or keep anything in sync automatically.
        </p>
      </div>

      <section className="agents-band" aria-labelledby="setup-title" id="agent-setup">
        <div className="container narrow">
          <h2 id="setup-title">Set it up</h2>
          <ol className="setup-steps">
            <li>
              <h3>Create an access token</h3>
              {signedIn ? (
                <TokenPanel userId={session.status === "signed-in" ? session.user.id : ""} onToken={onCreateToken} />
              ) : (
                <div className="token-panel">
                  <p>Sign in to create an access token for your agents.</p>
                  <a className="btn btn-primary" href={`/auth/google?return=${encodeURIComponent("/agents")}`}>
                    Sign in
                  </a>
                </div>
              )}
            </li>
            <li>
              <h3>Add dg to your agent</h3>
              <div className="client-card">
            <div className="client-tabs" role="tablist" aria-label="Agent">
              {clients.map((client) => (
                <button
                  key={client.id}
                  type="button"
                  role="tab"
                  id={`client-${client.id}`}
                  aria-controls="client-panel"
                  aria-selected={current.id === client.id}
                  tabIndex={current.id === client.id ? 0 : -1}
                  data-client={client.id}
                  onClick={() => {
                    setSelected(client.id);
                    void navigate({ hash: `#${client.id}` }, { replace: true });
                  }}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                    if (step === 0) return;
                    event.preventDefault();
                    const index = clients.findIndex((item) => item.id === current.id);
                    const next = clients[(index + step + clients.length) % clients.length]!;
                    setSelected(next.id);
                    void navigate({ hash: `#${next.id}` }, { replace: true });
                    document.getElementById(`client-${next.id}`)?.focus();
                  }}
                >
                  {client.name}
                </button>
              ))}
            </div>
            <div className="client-panel" id="client-panel" role="tabpanel" aria-labelledby={`client-${current.id}`}>
              <p className="client-intro">{current.intro}</p>
              {current.snippets.map((snippet) => (
                <div className="snippet" key={snippet.label}>
                  <div className="snippet-head">
                    <span>{snippet.label}</span>
                    <button
                      className="btn btn-ghost snippet-copy"
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(snippet.code);
                          toast("Copied");
                        } catch {
                          toast("Could not copy; select the text instead", "error");
                        }
                      }}
                    >
                      Copy
                    </button>
                  </div>
                  <pre className="code-block snippet-code">
                    <code>{snippet.code}</code>
                  </pre>
                </div>
              ))}
              <p className="client-check">
                <strong>Check it: </strong>
                {current.check}
              </p>
            </div>
            </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="try-title">
        <div className="container narrow">
          <h2 id="try-title">Then just ask</h2>
          <ul className="prompt-list">
            <li>Draw a sequence diagram of a password reset and save it as docs/reset.svg.</li>
            <li>Turn our docker-compose.yml into an architecture diagram with cloud icons.</li>
            <li>Make an ER diagram of the tables in schema.sql.</li>
            <li>Convert diagram.mmd from Mermaid to dg and fix anything that doesn’t read well.</li>
            <li>Export the onboarding flow as a PNG I can paste into Google Docs.</li>
          </ul>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="tools-title">
        <div className="container narrow">
          <h2 id="tools-title">What the agent gets</h2>
          <div className="table-wrap">
            <p className="band-lead">Every tool works on the signed-in account. Saving checks the diagram first, and each save is a version you can undo from the editor's History.</p>
            <table className="tool-table">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>What it does</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>list_diagrams</code>, <code>read_diagram</code>
                  </td>
                  <td>The diagrams in your account, and the text of one</td>
                </tr>
                <tr>
                  <td>
                    <code>write_diagram</code>
                  </td>
                  <td>Create or update a diagram; one with errors is refused, with the fixes</td>
                </tr>
                <tr>
                  <td>
                    <code>validate_diagram</code>
                  </td>
                  <td>Errors, warnings and layout notes without saving</td>
                </tr>
                <tr>
                  <td>
                    <code>render_diagram</code>
                  </td>
                  <td>A PNG the agent can look at, of a saved diagram or of new text</td>
                </tr>
                <tr>
                  <td>
                    <code>share_diagram</code>
                  </td>
                  <td>Turn a view-only link on or off</td>
                </tr>
                <tr>
                  <td>
                    <code>diagram_history</code>, <code>read_version</code>
                  </td>
                  <td>Earlier versions, to compare or bring one back</td>
                </tr>
                <tr>
                  <td>
                    <code>delete_diagram</code>
                  </td>
                  <td>Remove a diagram, when you ask for it</td>
                </tr>
                <tr>
                  <td>
                    <code>list_kinds</code>, <code>language_reference</code>, <code>list_icons</code>
                  </td>
                  <td>Which kind to use, its syntax, and cloud and technology icons</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="nomcp-title">
        <div className="container narrow">
          <h2 id="nomcp-title">No MCP? One other way</h2>
          <div className="ways">
            <div className="way">
              <h3>Just the reference</h3>
              <p>
                For a chat model with no tools, paste <a href="/llms.txt">llms.txt</a> (every kind, arrow and error; use the agent tools for a shorter reference) and ask for a <code>.dg</code> file. Then paste the file into the editor at dg to keep it.
              </p>
              <a className="btn" href="/llms.txt">
                Open llms.txt
              </a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
