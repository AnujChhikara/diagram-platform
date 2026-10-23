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
import { LOCAL_CLIENTS, MODE_LEAD, TOKEN_PLACEHOLDER, remoteClients, type Client, type Mode } from "./clients.ts";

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
  const [mode, setMode] = useState<Mode>("local");
  const [selected, setSelected] = useState("claude-code");
  const [freshToken, setFreshToken] = useState<string | undefined>(undefined);

  const cloud = session.status === "signed-in" || session.status === "signed-out";
  const signedIn = session.status === "signed-in";

  useEffect(() => {
    if (cloud) setMode("remote");
  }, [cloud]);

  useEffect(() => {
    const hash = route.hash.slice(1);
    if (hash) setSelected(hash);
  }, [route.hash]);

  const clients: Client[] = useMemo(() => {
    if (mode === "local") return LOCAL_CLIENTS;
    return remoteClients(`${location.origin}/mcp`, freshToken ?? TOKEN_PLACEHOLDER);
  }, [mode, freshToken]);

  const current = clients.find((client) => client.id === selected) ?? clients[0]!;

  const onCreateToken = (token: string): void => {
    setFreshToken(token);
  };

  return (
    <main id="main">
      <section className="agents-hero">
        <div className="container narrow">
          <p className="eyebrow">MCP server · works with any agent</p>
          <h1>Give your AI agent a diagram tool</h1>
          <p className="lead">
            dg ships an MCP server. Add it to your agent once and it can pick the right kind of diagram, write it, check it and look at the picture: in the diagrams saved to your account from anywhere, or in files on this machine.
          </p>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="setup-title">
        <div className="container narrow">
          <h2 id="setup-title">Set it up</h2>
          {cloud ? (
            <div className="mode-switch" role="radiogroup" aria-label="Where the agent works">
              <button type="button" role="radio" aria-checked={mode === "remote"} data-mode="remote" onClick={() => setMode("remote")}>
                <strong>Your account</strong>
                <span>Diagrams saved in dg, from any machine</span>
              </button>
              <button type="button" role="radio" aria-checked={mode === "local"} data-mode="local" onClick={() => setMode("local")}>
                <strong>This machine</strong>
                <span>.dg files in your projects, no account</span>
              </button>
            </div>
          ) : null}
          <p className="band-lead mode-lead">{MODE_LEAD[mode]}</p>
          {cloud && mode === "remote" ? (
            signedIn ? (
              <TokenPanel userId={session.status === "signed-in" ? session.user.id : ""} onToken={onCreateToken} />
            ) : (
              <div className="token-panel">
                <p>Sign in to create an access token for your agents.</p>
                <a className="btn btn-primary" href={`/auth/google?return=${encodeURIComponent("/agents")}`}>
                  Sign in
                </a>
              </div>
            )
          ) : null}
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
          <div className="table-wrap" hidden={mode !== "remote"}>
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
          <div className="table-wrap" hidden={mode !== "local"}>
            <p className="band-lead">Every tool takes the diagram as text, as a JSON model, or as a path to a <code>.dg</code> file.</p>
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
                    <code>list_kinds</code>
                  </td>
                  <td>Every kind of diagram with what it is for and an example, to pick the right one</td>
                </tr>
                <tr>
                  <td>
                    <code>language_reference</code>
                  </td>
                  <td>The syntax for one kind (a few hundred tokens) or for all of them</td>
                </tr>
                <tr>
                  <td>
                    <code>list_icons</code>
                  </td>
                  <td>Cloud and technology icons, searched by words such as <code>aws queue</code></td>
                </tr>
                <tr>
                  <td>
                    <code>list_examples</code>, <code>get_example</code>
                  </td>
                  <td>Working examples of every kind</td>
                </tr>
                <tr>
                  <td>
                    <code>validate</code>
                  </td>
                  <td>Errors and warnings with line, column and an exact fix</td>
                </tr>
                <tr>
                  <td>
                    <code>format</code>
                  </td>
                  <td>The canonical text</td>
                </tr>
                <tr>
                  <td>
                    <code>render</code>
                  </td>
                  <td>A PNG the agent can look at, layout notes, and every node’s position</td>
                </tr>
                <tr>
                  <td>
                    <code>edit</code>
                  </td>
                  <td>Small structured changes: add, remove, rename, connect, pin and more</td>
                </tr>
                <tr>
                  <td>
                    <code>import_diagram</code>
                  </td>
                  <td>Mermaid, PlantUML, draw.io or D2 to dg</td>
                </tr>
                <tr>
                  <td>
                    <code>export</code>
                  </td>
                  <td>SVG, PNG, JPEG, PDF, a Google Docs PNG, Mermaid or JSON</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="agents-band" aria-labelledby="nomcp-title">
        <div className="container narrow">
          <h2 id="nomcp-title">No MCP? Two other ways</h2>
          <div className="ways">
            <div className="way">
              <h3>The command line</h3>
              <p>
                Any agent with a shell can use <code>dg</code> directly: read the reference, validate, render and export.
              </p>
              <pre className="code-block">
                <code>pnpm dg reference sequence
pnpm dg validate --json diagram.dg
pnpm dg render diagram.dg -o diagram.png</code>
              </pre>
            </div>
            <div className="way">
              <h3>Just the reference</h3>
              <p>
                For a chat model with no tools, paste <a href="/llms.txt">llms.txt</a> (every kind, arrow and error; use the agent tools for a shorter reference) and ask for a <code>.dg</code> file.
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
