import { initAccount } from "../shared/account.ts";
import { cloudStatus, createToken, listTokens, revokeToken, signInUrl, type ApiToken } from "../shared/cloud.ts";
import { confirmDialog } from "../shared/confirm.ts";
import { initThemeToggle } from "../shared/theme.ts";
import { exactTime, timeAgo } from "../shared/time.ts";
import { toast } from "../shared/ui.ts";

initThemeToggle();
void initAccount();

type Snippet = { label: string; code: string };
type Client = { id: string; name: string; intro: string; snippets: Snippet[]; check: string };
type Mode = "remote" | "local";

const SERVER = `${__DG_ROOT__}/apps/mcp/src/main.ts`;
const NAME = "dg";
const REMOTE_NAME = "dg-cloud";
const TOKEN_PLACEHOLDER = "<your dg token>";
const MCP_REMOTE = "mcp-remote@0.14.3";

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

const STDIO = { command: "node", args: [SERVER] };

const LOCAL_CLIENTS: Client[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    intro: "One command registers dg for every project. Inside the dg repository, .mcp.json already does it.",
    snippets: [{ label: "Terminal", code: `claude mcp add --scope user ${NAME} -- node ${SERVER}` }],
    check: "Run claude mcp list, or type /mcp inside Claude Code; dg should show as connected.",
  },
  {
    id: "codex",
    name: "Codex",
    intro: "Add it with the Codex CLI, or write the table into ~/.codex/config.toml yourself. The IDE extension reads the same file.",
    snippets: [
      { label: "Terminal", code: `codex mcp add ${NAME} -- node ${SERVER}` },
      { label: "~/.codex/config.toml", code: `[mcp_servers.${NAME}]\ncommand = "node"\nargs = ["${SERVER}"]` },
    ],
    check: "Run codex mcp list; dg should be listed.",
  },
  {
    id: "opencode",
    name: "OpenCode",
    intro: "Add a local server to opencode.json in your project, or to ~/.config/opencode/opencode.json for every project.",
    snippets: [
      {
        label: "opencode.json",
        code: json({ $schema: "https://opencode.ai/config.json", mcp: { [NAME]: { type: "local", command: ["node", SERVER], enabled: true } } }),
      },
    ],
    check: "Run opencode mcp list; dg should be listed.",
  },
  {
    id: "cursor",
    name: "Cursor",
    intro: "Use ~/.cursor/mcp.json for every project, or .cursor/mcp.json in one project.",
    snippets: [{ label: "~/.cursor/mcp.json", code: json({ mcpServers: { [NAME]: { type: "stdio", ...STDIO } } }) }],
    check: "Open Cursor Settings, then MCP; dg should show its tools.",
  },
  {
    id: "vscode",
    name: "VS Code",
    intro: "For GitHub Copilot agent mode, add .vscode/mcp.json to the workspace, or run MCP: Open User Configuration for every workspace.",
    snippets: [{ label: ".vscode/mcp.json", code: json({ servers: { [NAME]: { type: "stdio", ...STDIO } } }) }],
    check: "Run MCP: List Servers from the Command Palette; dg should be running.",
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    intro: "Add it with the Gemini CLI, or edit ~/.gemini/settings.json.",
    snippets: [
      { label: "Terminal", code: `gemini mcp add -s user ${NAME} node ${SERVER}` },
      { label: "~/.gemini/settings.json", code: json({ mcpServers: { [NAME]: STDIO } }) },
    ],
    check: "Run gemini mcp list; dg should be connected.",
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    intro: "Open Settings, then Developer, then Edit Config, add dg, and restart the app.",
    snippets: [{ label: "claude_desktop_config.json", code: json({ mcpServers: { [NAME]: STDIO } }) }],
    check: "After a restart, dg's tools appear in the tools menu of a new chat.",
  },
  {
    id: "other",
    name: "Any MCP client",
    intro: "dg is a standard MCP server over stdio. Point your client at this command.",
    snippets: [
      { label: "Command", code: `node ${SERVER}` },
      { label: "Most clients (mcpServers)", code: json({ mcpServers: { [NAME]: STDIO } }) },
    ],
    check: "Ask the agent to call list_kinds; it should answer with sixteen kinds.",
  },
];

function remoteClients(url: string, token: string): Client[] {
  const bearer = `Bearer ${token}`;
  return [
    {
      id: "claude-code",
      name: "Claude Code",
      intro: "One command adds your account for every project.",
      snippets: [{ label: "Terminal", code: `claude mcp add --transport http --scope user ${REMOTE_NAME} ${url} --header "Authorization: ${bearer}"` }],
      check: "Run claude mcp list, or /mcp inside Claude Code; dg-cloud should show as connected.",
    },
    {
      id: "codex",
      name: "Codex",
      intro: "Codex reads the token from an environment variable, so it stays out of the config file.",
      snippets: [
        { label: "Shell profile", code: `export DG_TOKEN="${token}"` },
        { label: "~/.codex/config.toml", code: `[mcp_servers.${REMOTE_NAME}]\nurl = "${url}"\nbearer_token_env_var = "DG_TOKEN"` },
      ],
      check: "Open a new terminal, then run codex mcp list; dg-cloud should be listed.",
    },
    {
      id: "opencode",
      name: "OpenCode",
      intro: "Set DG_TOKEN in your shell, then add the server to opencode.json.",
      snippets: [
        { label: "Shell profile", code: `export DG_TOKEN="${token}"` },
        { label: "opencode.json", code: json({ $schema: "https://opencode.ai/config.json", mcp: { [REMOTE_NAME]: { type: "remote", url, enabled: true, headers: { Authorization: "Bearer {env:DG_TOKEN}" } } } }) },
      ],
      check: "Run opencode mcp list; dg-cloud should be listed.",
    },
    {
      id: "cursor",
      name: "Cursor",
      intro: "Set DG_TOKEN in your shell profile, then add the server to ~/.cursor/mcp.json.",
      snippets: [
        { label: "Shell profile", code: `export DG_TOKEN="${token}"` },
        { label: "~/.cursor/mcp.json", code: json({ mcpServers: { [REMOTE_NAME]: { url, headers: { Authorization: "Bearer ${env:DG_TOKEN}" } } } }) },
      ],
      check: "Open Cursor Settings, then MCP; dg-cloud should show its tools.",
    },
    {
      id: "vscode",
      name: "VS Code",
      intro: "VS Code asks for the token the first time and keeps it in its secret storage.",
      snippets: [
        {
          label: ".vscode/mcp.json",
          code: json({ inputs: [{ type: "promptString", id: "dg-token", description: "dg access token", password: true }], servers: { dgCloud: { type: "http", url, headers: { Authorization: "Bearer ${input:dg-token}" } } } }),
        },
      ],
      check: "Run MCP: List Servers from the Command Palette, start dgCloud and paste the token.",
    },
    {
      id: "gemini",
      name: "Gemini CLI",
      intro: "One command adds your account for every project.",
      snippets: [{ label: "Terminal", code: `gemini mcp add --transport http --scope user --header "Authorization: ${bearer}" ${REMOTE_NAME} ${url}` }],
      check: "Run gemini mcp list; dg-cloud should be connected.",
    },
    {
      id: "claude-desktop",
      name: "Claude Desktop",
      intro: "Claude Desktop reaches remote servers through the mcp-remote bridge. Open Settings, then Developer, then Edit Config, and restart after saving.",
      snippets: [{ label: "claude_desktop_config.json", code: json({ mcpServers: { [REMOTE_NAME]: { command: "npx", args: ["-y", MCP_REMOTE, url, "--header", "Authorization:${DG_AUTH}"], env: { DG_AUTH: bearer } } } }) }],
      check: "After a restart, dg-cloud's tools appear in the tools menu of a new chat.",
    },
    {
      id: "other",
      name: "Any MCP client",
      intro: "A streamable HTTP MCP server. Send the token as a bearer header.",
      snippets: [
        { label: "URL", code: url },
        { label: "Header", code: `Authorization: ${bearer}` },
      ],
      check: "Ask the agent to call list_diagrams; it should list the diagrams in your account.",
    },
  ];
}

const tabs = document.querySelector<HTMLElement>(".client-tabs")!;
const panel = document.querySelector<HTMLElement>(".client-panel")!;
const modeSwitch = document.querySelector<HTMLElement>(".mode-switch")!;
const modeLead = document.querySelector<HTMLElement>(".mode-lead")!;
const tokenPanel = document.querySelector<HTMLElement>(".token-panel")!;

let mode: Mode = "local";
let freshToken: string | undefined;
let selected = "claude-code";

function clients(): Client[] {
  return mode === "local" ? LOCAL_CLIENTS : remoteClients(`${location.origin}/mcp`, freshToken ?? TOKEN_PLACEHOLDER);
}

function snippetBlock(snippet: Snippet): HTMLElement {
  const block = document.createElement("div");
  block.className = "snippet";
  const head = document.createElement("div");
  head.className = "snippet-head";
  const label = Object.assign(document.createElement("span"), { textContent: snippet.label });
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-ghost snippet-copy", textContent: "Copy" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(snippet.code);
      toast("Copied");
    } catch {
      toast("Could not copy; select the text instead", "error");
    }
  });
  head.append(label, copy);
  const pre = document.createElement("pre");
  pre.className = "code-block snippet-code";
  pre.append(Object.assign(document.createElement("code"), { textContent: snippet.code }));
  block.append(head, pre);
  return block;
}

function show(client: Client): void {
  selected = client.id;
  for (const tab of tabs.querySelectorAll<HTMLButtonElement>("[role=tab]")) {
    const current = tab.dataset.client === client.id;
    tab.setAttribute("aria-selected", String(current));
    tab.tabIndex = current ? 0 : -1;
  }
  panel.setAttribute("aria-labelledby", `client-${client.id}`);
  const intro = Object.assign(document.createElement("p"), { className: "client-intro", textContent: client.intro });
  const check = document.createElement("p");
  check.className = "client-check";
  check.append(Object.assign(document.createElement("strong"), { textContent: "Check it: " }), client.check);
  panel.replaceChildren(intro, ...client.snippets.map(snippetBlock), check);
}

function renderTabs(): void {
  const list = clients();
  tabs.replaceChildren(
    ...list.map((client, index) => {
      const tab = Object.assign(document.createElement("button"), { type: "button", id: `client-${client.id}`, textContent: client.name });
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", "client-panel");
      tab.dataset.client = client.id;
      tab.addEventListener("click", () => {
        show(client);
        history.replaceState(null, "", `#${client.id}`);
      });
      tab.addEventListener("keydown", (event) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = list[(index + step + list.length) % list.length]!;
        show(next);
        document.querySelector<HTMLButtonElement>(`#client-${next.id}`)?.focus();
      });
      return tab;
    }),
  );
  show(list.find((client) => client.id === selected) ?? list[0]!);
}

const MODE_LEAD: Record<Mode, string> = {
  remote: "Connect an agent to the diagrams saved in your account. Create a token, then pick your agent; the token is filled in below.",
  local: "Run dg's MCP server on this machine for .dg files in your projects. Paths below already point at this copy of dg.",
};

function setMode(next: Mode): void {
  mode = next;
  for (const button of modeSwitch.querySelectorAll<HTMLButtonElement>("[data-mode]")) button.setAttribute("aria-checked", String(button.dataset.mode === next));
  modeLead.textContent = MODE_LEAD[next];
  tokenPanel.hidden = next !== "remote";
  for (const element of document.querySelectorAll<HTMLElement>("[data-for]")) element.hidden = element.dataset.for !== next;
  renderTabs();
}

function tokenRow(token: ApiToken): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "token-row";
  const info = document.createElement("div");
  info.className = "token-info";
  info.append(
    Object.assign(document.createElement("strong"), { textContent: token.name }),
    Object.assign(document.createElement("span"), {
      textContent: `${token.prefix}… · created ${timeAgo(token.createdAt)} · ${token.lastUsedAt === null ? "never used" : `last used ${timeAgo(token.lastUsedAt)}`}`,
      title: `Created ${exactTime(token.createdAt)}`,
    }),
  );
  const revoke = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-ghost token-revoke", textContent: "Revoke" });
  revoke.addEventListener("click", async () => {
    const sure = await confirmDialog({ title: `Revoke ${token.name}?`, message: "Agents using this token lose access to your account straight away.", action: "Revoke", danger: true });
    if (!sure) return;
    try {
      await revokeToken(token.id);
      toast("Token revoked");
      await renderTokens();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not revoke", "error");
    }
  });
  item.append(info, revoke);
  return item;
}

function revealBox(token: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "token-reveal";
  const note = Object.assign(document.createElement("p"), { textContent: "Copy this token now. It won't be shown again; the setup below already uses it." });
  const row = document.createElement("div");
  row.className = "share-row";
  const field = Object.assign(document.createElement("input"), { type: "text", readOnly: true, value: token, className: "share-url" });
  field.setAttribute("aria-label", "New access token");
  field.addEventListener("focus", () => field.select());
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-primary", textContent: "Copy" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(token);
      copy.textContent = "Copied";
    } catch {
      field.focus();
      copy.textContent = "Press ⌘C";
    }
  });
  row.append(field, copy);
  box.append(note, row);
  return box;
}

async function renderTokens(): Promise<void> {
  const heading = Object.assign(document.createElement("h3"), { textContent: "Access tokens" });
  const form = document.createElement("form");
  form.className = "token-form";
  const input = Object.assign(document.createElement("input"), { type: "text", name: "name", required: true, maxLength: 60, placeholder: "Name it, for example Claude Code on my laptop", className: "token-name" });
  input.setAttribute("aria-label", "Token name");
  const create = Object.assign(document.createElement("button"), { type: "submit", className: "btn btn-primary", textContent: "Create token" });
  form.append(input, create);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    create.disabled = true;
    try {
      const made = await createToken(input.value);
      freshToken = made.token;
      await renderTokens();
      renderTabs();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not create the token", "error");
      create.disabled = false;
    }
  });
  const tokens = await listTokens();
  const list = document.createElement("ul");
  list.className = "token-list";
  list.append(...tokens.map(tokenRow));
  const parts: HTMLElement[] = [heading, form];
  if (freshToken) parts.push(revealBox(freshToken));
  if (tokens.length > 0) parts.push(list);
  else parts.push(Object.assign(document.createElement("p"), { className: "token-empty", textContent: "No tokens yet. Each agent or machine gets its own, so you can revoke one without the others." }));
  tokenPanel.replaceChildren(...parts);
}

function signedOutPanel(): void {
  const text = Object.assign(document.createElement("p"), { textContent: "Sign in to create an access token for your agents." });
  const link = Object.assign(document.createElement("a"), { className: "btn btn-primary", href: signInUrl(), textContent: "Sign in" });
  tokenPanel.replaceChildren(text, link);
}

async function start(): Promise<void> {
  const status = await cloudStatus();
  if (location.hash) selected = location.hash.slice(1);
  if (!status.available) {
    setMode("local");
    return;
  }
  modeSwitch.hidden = false;
  for (const button of modeSwitch.querySelectorAll<HTMLButtonElement>("[data-mode]")) button.addEventListener("click", () => setMode(button.dataset.mode as Mode));
  if (status.user) await renderTokens().catch(() => signedOutPanel());
  else signedOutPanel();
  setMode("remote");
}

void start();
