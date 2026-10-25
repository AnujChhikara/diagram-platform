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
    <div className="token-panel grid grid-cols-[minmax(0,1fr)] gap-[14px] mb-5 p-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] min-w-0">
      <h3 className="text-[16px]">Access tokens</h3>
      <form
        className="token-form flex gap-2 min-w-0 max-[720px]:flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("name") as HTMLInputElement;
          const name = input.value.trim();
          if (!name) return;
          create.mutate(name, { onSuccess: () => (input.value = "") });
        }}
      >
        <input type="text" name="name" required maxLength={60} placeholder="Name it, for example Claude Code on my laptop" className="token-name flex-1 min-w-0 h-[34px] px-2.5 border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] font-inherit text-[14px]" aria-label="Token name" />
        <button className="btn btn-primary" type="submit" disabled={create.isPending}>
          Create token
        </button>
      </form>
      {freshToken ? (
        <div className="token-reveal grid gap-2 p-3 rounded-[var(--radius)] bg-[var(--surface-2)] border border-[var(--border)]">
          <p className="text-[var(--text)] text-[13.5px] font-[520]">Copy this token now. It won't be shown again; the setup below already uses it.</p>
          <div className="share-row flex gap-2">
            <input type="text" readOnly value={freshToken} className="share-url flex-1 min-w-0 h-[34px] px-2.5 border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface-2)] text-[var(--text)] font-mono text-[12.5px]" aria-label="New access token" onFocus={(event) => event.currentTarget.select()} />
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
        <ul className="token-list grid grid-cols-[minmax(0,1fr)] m-0 p-0 list-none border-t border-[var(--border)] min-w-0">
          {rows.map((token) => (
            <li className="token-row flex items-center justify-between gap-3 py-2.5 border-b border-[var(--border)] min-w-0" key={token.id}>
              <div className="token-info grid grid-cols-[minmax(0,1fr)] gap-0.5 min-w-0">
                <strong>{token.name}</strong>
                <span className="text-[var(--text-faint)] text-[12.5px] font-mono break-words" title={`Created ${exactTime(token.createdAt)}`}>
                  {token.prefix}… · created {timeAgo(token.createdAt)} · {token.lastUsedAt === null ? "never used" : `last used ${timeAgo(token.lastUsedAt)}`}
                </span>
              </div>
              <button className="btn btn-ghost token-revoke h-[30px] text-[13px]" type="button" onClick={() => void onRevoke(token)}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="token-empty text-[13.5px]">No tokens yet. Each agent or machine gets its own, so you can revoke one without the others.</p>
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

  const clients: Client[] = useMemo(() => remoteClients(MCP_URL, freshToken ?? TOKEN_PLACEHOLDER), [freshToken]);

  const current = clients.find((client) => client.id === selected) ?? clients[0]!;

  const onCreateToken = (token: string): void => {
    setFreshToken(token);
  };

  return (
    <main id="main">
      <section
        className="agents-hero-split relative overflow-hidden py-[88px] pb-16 text-start max-[720px]:py-14 max-[720px]:pb-10"
        aria-labelledby="agents-title"
      >
        <img
          className="agents-hero-backdrop absolute inset-0 w-full h-full object-cover opacity-[0.22] pointer-events-none [filter:saturate(0.85)_contrast(1.05)]"
          src="/images/alpine-panorama.webp"
          alt=""
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 pointer-events-none bg-[linear-gradient(90deg,color-mix(in_srgb,var(--bg)_78%,transparent)_0%,color-mix(in_srgb,var(--bg)_35%,transparent)_52%,transparent_100%)]"
          aria-hidden="true"
        />
        <div className="agents-hero-grid grid grid-cols-[minmax(0,1fr)_minmax(0,460px)] gap-10 items-start w-[min(1120px,calc(100%-48px))] mx-auto relative z-10 max-[900px]:grid-cols-1 max-[640px]:w-[calc(100%-32px)]">
          <div className="agents-hero-copy min-w-0">
            <p className="eyebrow inline-flex items-center gap-2 py-[5px] px-[13px] border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text-muted)] text-[12.5px] font-[520] tracking-[0.01em] w-fit">
              AI diagramming agents
            </p>
            <h1 className="text-[clamp(34px,5vw,58px)] tracking-[-0.042em] leading-[1.05] my-2 mb-4" id="agents-title">
              AI that diagrams with you.
            </h1>
            <p className="lead text-[var(--text-muted)] text-[18px] max-w-[38em]">
              Connect an external supported agent to dg. You write and run the prompt in that agent, review its diagram, and rerun it when the source changes. dg gives that external agent real diagram tools over your saved diagrams; it is not a built-in chatbot, and there is no background sync or live collaboration yet.
            </p>
            <div className="agents-hero-actions flex flex-wrap gap-3 my-[18px] mb-5">
              <a className="btn btn-primary" href="#agent-setup">
                Connect your agent
              </a>
              <button className="btn" type="button" onClick={() => setPreviewTab("agents")}>
                See how it works
              </button>
            </div>
            <div className="server-row flex items-center gap-3 py-2 px-2 pl-4 border border-[var(--border)] rounded-full bg-[var(--surface)] font-mono text-[13.5px] max-[720px]:self-stretch max-[720px]:justify-between">
              <code className="text-[var(--text)] break-words">{MCP_URL}</code>
              <button
                className="btn btn-ghost h-[30px] px-3 text-[13px]"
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
            <p className="server-note text-[var(--text-faint)] text-[13.5px] m-0">This URL plus one access token below is everything an agent needs.</p>
          </div>

          <div className="agents-preview-panel border border-[var(--border)] rounded-2xl bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-sm)] min-w-0" aria-label="Illustrative agent workflow">
            <div className="agents-preview-tabs flex gap-1 p-2 bg-[var(--surface-2)] border-b border-[var(--border)]">
              {["chat", "agents", "history"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={previewTab === tab}
                  className={
                    "agents-preview-tab flex-1 h-[34px] border border-transparent rounded-[var(--radius)] bg-transparent text-[var(--text-muted)] font-inherit text-[13.5px] font-[550] cursor-pointer hover:text-[var(--text)] " +
                    (previewTab === tab ? "bg-[var(--surface)] border-[var(--border)] text-[var(--text)] shadow-[var(--shadow-sm)]" : "")
                  }
                  onClick={() => setPreviewTab(tab)}
                >
                  {tab === "chat" ? "Chat" : tab === "agents" ? "Agents" : "History"}
                </button>
              ))}
            </div>
            <div className="agents-preview-body p-5 min-h-[220px] grid gap-3">
              {previewTab === "chat" ? (
                <>
                  <p className="agents-sample-prompt text-[15px] font-[550] text-[var(--text)] m-0">“Turn our docker-compose.yml into an architecture diagram with cloud icons.”</p>
                  <ol className="agents-workflow-checks list-none m-0 p-0 grid gap-1.5 text-[var(--text-muted)] text-[13.5px]">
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
                <div className="agents-preview-arch grid gap-2.5" aria-label="Sample architecture diagram">
                  <svg viewBox="0 0 320 180" className="agents-arch-svg w-full h-auto" role="img">
                    <rect x="10" y="10" width="90" height="40" rx="8" className="arch-box" fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth="1.2" />
                    <text x="55" y="35" textAnchor="middle" className="arch-text" fill="var(--text)" fontSize="12" fontFamily="var(--font-sans)">Gateway</text>
                    <rect x="120" y="10" width="90" height="40" rx="8" className="arch-box" fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth="1.2" />
                    <text x="165" y="35" textAnchor="middle" className="arch-text" fill="var(--text)" fontSize="12" fontFamily="var(--font-sans)">Orders</text>
                    <rect x="230" y="10" width="80" height="40" rx="8" className="arch-box" fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth="1.2" />
                    <text x="270" y="35" textAnchor="middle" className="arch-text" fill="var(--text)" fontSize="12" fontFamily="var(--font-sans)">Billing</text>
                    <rect x="120" y="90" width="90" height="40" rx="8" className="arch-box" fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth="1.2" />
                    <text x="165" y="115" textAnchor="middle" className="arch-text" fill="var(--text)" fontSize="12" fontFamily="var(--font-sans)">Database</text>
                    <line x1="55" y1="50" x2="165" y2="90" className="arch-line" stroke="var(--text-faint)" strokeWidth="1.2" />
                    <line x1="165" y1="50" x2="165" y2="90" className="arch-line" stroke="var(--text-faint)" strokeWidth="1.2" />
                    <line x1="270" y1="50" x2="165" y2="90" className="arch-line" stroke="var(--text-faint)" strokeWidth="1.2" />
                  </svg>
                  <p className="agents-preview-note text-[12.5px] text-[var(--text-faint)] m-0">Illustrative external-agent workflow, not a built-in AI chat endpoint.</p>
                </div>
              ) : null}
              {previewTab === "history" ? (
                <ul className="agents-history-list list-none m-0 p-0 grid gap-1.5 text-[var(--text-muted)] text-[13.5px]">
                  <li>v3 · Exported SVG for repo</li>
                  <li>v2 · Added cloud icons</li>
                  <li>v1 · Initial architecture</li>
                </ul>
              ) : null}
            </div>
            <p className="agents-preview-footnote text-[12.5px] text-[var(--text-faint)] m-0 px-5 pb-[18px]">
              Controls change the preview only. Real setup and token creation are below.
            </p>
          </div>
        </div>
      </section>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="tools-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="tools-title" className="text-[clamp(24px,3vw,30px)]">Works with your tools</h2>
          <div className="tool-tile-grid grid grid-cols-5 gap-3 mt-5 max-[900px]:grid-cols-3 max-[640px]:grid-cols-2">
            {["Claude Code", "Cursor", "VS Code", "OpenCode", "Gemini CLI"].map((tool) => (
              <div className="tool-tile grid justify-items-center gap-2 py-[18px] px-2.5 border border-[var(--border)] rounded-xl bg-[var(--surface)] text-center text-[13.5px] font-[550]" key={tool}>
                <span className="tool-tile-icon [&>svg]:w-[22px] [&>svg]:h-[22px] text-[var(--text-muted)]" aria-hidden="true">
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

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="workflows-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="workflows-title" className="text-[clamp(24px,3vw,30px)]">Built for real workflows</h2>
          <div className="workflow-card-grid grid grid-cols-2 gap-4 mt-5 max-[640px]:grid-cols-1">
            {[
              ["Natural language editing", "Describe changes and let the agent apply structured edits."],
              ["Code-aware workflows", "Read a repo and draw what is actually there."],
              ["Safe and reviewable changes", "Validate before save; every save is a version."],
              ["Local or remote MCP access", "Use the local server or your dg account."],
            ].map(([title, body]) => (
              <article className="workflow-card p-5 border border-[var(--border)] rounded-xl bg-[var(--surface)] grid gap-2" key={title}>
                <h3 className="text-[16px] m-0">{title}</h3>
                <p className="text-[var(--text-muted)] text-[14px] m-0 leading-[1.45]">{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="process-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="process-title" className="text-[clamp(24px,3vw,30px)]">From prompt to validated diagram</h2>
          <ol className="agent-process-list list-none m-0 p-0 grid grid-cols-5 gap-3 mt-5 max-[900px]:grid-cols-3 max-[640px]:grid-cols-1">
            {["Describe", "Analyse", "Generate", "Validate", "Keep in sync"].map((step, index) => (
              <li className="grid justify-items-center gap-2 text-center text-[13.5px] font-[550]" key={step}>
                <span className="agent-step-no w-[30px] h-[30px] grid place-items-center rounded-full bg-[var(--text)] text-[var(--surface)] font-mono text-[13px]">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
        <p className="band-lead text-[var(--text-muted)] my-2.5 mb-6">
          These labels describe a manual loop you run in your own agent. dg does not generate diagrams itself, run agents in the background, or keep anything in sync automatically.
        </p>
      </div>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="setup-title" id="agent-setup">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="setup-title" className="text-[clamp(24px,3vw,30px)]">Set it up</h2>
          <ol className="setup-steps grid grid-cols-[minmax(0,1fr)] min-w-0 m-0 mt-6 p-0 list-none [counter-reset:step]">
            <li className="relative min-w-0 pl-[46px] pb-9 last:pb-0 [counter-increment:step] before:content-[counter(step)] before:absolute before:left-0 before:top-0 before:w-[30px] before:h-[30px] before:grid before:place-items-center before:border before:border-[var(--border-strong)] before:rounded-full before:bg-[var(--surface)] before:font-mono before:text-[13px] before:z-10 after:content-[''] after:absolute after:left-[15px] after:top-[34px] after:bottom-[6px] after:border-l after:border-[var(--border)] last:after:hidden">
              <h3 className="mt-1 mb-3 text-[18px]">Create an access token</h3>
              {signedIn ? (
                <TokenPanel userId={session.status === "signed-in" ? session.user.id : ""} onToken={onCreateToken} />
              ) : (
                <div className="token-panel grid grid-cols-[minmax(0,1fr)] gap-[14px] mb-5 p-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] min-w-0">
                  <p className="text-[var(--text-muted)]">Sign in to create an access token for your agents.</p>
                  <a className="btn btn-primary justify-self-start" href={`/auth/google?return=${encodeURIComponent("/agents")}`}>
                    Sign in
                  </a>
                </div>
              )}
            </li>
            <li className="relative min-w-0 pl-[46px] pb-9 last:pb-0 [counter-increment:step] before:content-[counter(step)] before:absolute before:left-0 before:top-0 before:w-[30px] before:h-[30px] before:grid before:place-items-center before:border before:border-[var(--border-strong)] before:rounded-full before:bg-[var(--surface)] before:font-mono before:text-[13px] before:z-10 after:content-[''] after:absolute after:left-[15px] after:top-[34px] after:bottom-[6px] after:border-l after:border-[var(--border)] last:after:hidden">
              <h3 className="mt-1 mb-3 text-[18px]">Add dg to your agent</h3>
              <div className="client-card border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] overflow-hidden min-w-0">
                <div className="client-tabs flex gap-1 p-2 overflow-x-auto min-w-0 max-w-full [scrollbar-width:none] border-b border-[var(--border)] bg-[var(--surface-2)]" role="tablist" aria-label="Agent">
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
                      className={
                        "flex-none border border-transparent rounded-[var(--radius)] bg-transparent text-[var(--text-muted)] font-inherit text-[14px] font-[550] py-[7px] px-3 cursor-pointer transition-colors duration-150 hover:text-[var(--text)] " +
                        (current.id === client.id ? "bg-[var(--surface)] border-[var(--border)] text-[var(--text)] shadow-[var(--shadow-sm)]" : "")
                      }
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
                <div className="client-panel grid grid-cols-[minmax(0,1fr)] gap-4 p-[22px] min-w-0" id="client-panel" role="tabpanel" aria-labelledby={`client-${current.id}`}>
                  <p className="client-intro text-[var(--text-muted)]">{current.intro}</p>
                  {current.snippets.map((snippet) => (
                    <div className="snippet grid grid-cols-[minmax(0,1fr)] gap-1.5 min-w-0" key={snippet.label}>
                      <div className="snippet-head flex items-center justify-between min-w-0 font-mono text-[12.5px] text-[var(--text-faint)]">
                        <span>{snippet.label}</span>
                        <button
                          className="btn btn-ghost snippet-copy h-[28px] px-2.5 text-[13px]"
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
                      <pre className="code-block snippet-code bg-[var(--surface-2)] whitespace-pre min-w-0 max-w-full">
                        <code>{snippet.code}</code>
                      </pre>
                    </div>
                  ))}
                  <p className="client-check text-[14.5px] text-[var(--text-muted)]">
                    <strong className="text-[var(--text)] font-semibold">Check it: </strong>
                    {current.check}
                  </p>
                </div>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="try-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="try-title" className="text-[clamp(24px,3vw,30px)]">Then just ask</h2>
          <ul className="prompt-list list-none m-0 mt-5 p-0 grid gap-2.5">
            <li className="py-3 px-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] before:content-['›'] before:mr-2.5 before:text-[var(--text-faint)] before:font-mono before:font-[500]">Draw a sequence diagram of a password reset and save it as docs/reset.svg.</li>
            <li className="py-3 px-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] before:content-['›'] before:mr-2.5 before:text-[var(--text-faint)] before:font-mono before:font-[500]">Turn our docker-compose.yml into an architecture diagram with cloud icons.</li>
            <li className="py-3 px-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] before:content-['›'] before:mr-2.5 before:text-[var(--text-faint)] before:font-mono before:font-[500]">Make an ER diagram of the tables in schema.sql.</li>
            <li className="py-3 px-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] before:content-['›'] before:mr-2.5 before:text-[var(--text-faint)] before:font-mono before:font-[500]">Convert diagram.mmd from Mermaid to dg and fix anything that doesn’t read well.</li>
            <li className="py-3 px-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] before:content-['›'] before:mr-2.5 before:text-[var(--text-faint)] before:font-mono before:font-[500]">Export the onboarding flow as a PNG I can paste into Google Docs.</li>
          </ul>
        </div>
      </section>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="tools-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="tools-title" className="text-[clamp(24px,3vw,30px)]">What the agent gets</h2>
          <div className="table-wrap overflow-x-auto">
            <p className="band-lead text-[var(--text-muted)] my-2.5 mb-6">Every tool works on the signed-in account. Saving checks the diagram first, and each save is a version you can undo from the editor's History.</p>
            <table className="tool-table w-full border-collapse text-[15px]">
              <thead>
                <tr>
                  <th className="text-start pt-3 pr-4 pb-3 pl-0 font-mono text-[11.5px] font-[500] tracking-[0.07em] uppercase text-[var(--text-faint)] align-bottom">Tool</th>
                  <th className="text-start pt-3 pr-4 pb-3 pl-0 font-mono text-[11.5px] font-[500] tracking-[0.07em] uppercase text-[var(--text-faint)] align-bottom">What it does</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>list_diagrams</code>, <code>read_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">The diagrams in your account, and the text of one</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>write_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Create or update a diagram; one with errors is refused, with the fixes</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>validate_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Errors, warnings and layout notes without saving</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>render_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">A PNG the agent can look at, of a saved diagram or of new text</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>share_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Turn a view-only link on or off</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>diagram_history</code>, <code>read_version</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Earlier versions, to compare or bring one back</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>delete_diagram</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Remove a diagram, when you ask for it</td>
                </tr>
                <tr>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)] whitespace-nowrap max-[720px]:whitespace-normal">
                    <code>list_kinds</code>, <code>language_reference</code>, <code>list_icons</code>
                  </td>
                  <td className="pt-3 pr-4 pb-3 pl-0 border-b border-[var(--border)] align-top text-[var(--text-muted)]">Which kind to use, its syntax, and cloud and technology icons</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="agents-band py-14 border-t border-[var(--border)]" aria-labelledby="nomcp-title">
        <div className="mx-auto w-[min(880px,calc(100%-48px))] max-[720px]:w-[calc(100%-32px)]">
          <h2 id="nomcp-title" className="text-[clamp(24px,3vw,30px)]">No MCP? One other way</h2>
          <div className="ways grid grid-cols-[minmax(0,1fr)] gap-5 mt-5">
            <div className="way grid content-start justify-items-start gap-3 p-[22px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)]">
              <h3 className="text-[17px]">Just the reference</h3>
              <p className="text-[var(--text-muted)]">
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