export type Snippet = { label: string; code: string };
export type Client = { id: string; name: string; intro: string; snippets: Snippet[]; check: string };

export const REMOTE_NAME = "dg-cloud";
export const TOKEN_PLACEHOLDER = "<your dg token>";
export const MCP_REMOTE = "mcp-remote@0.14.3";

/** The live product's MCP endpoint, relative to wherever you are reading this. */
export const MCP_URL = "https://diagrams.madebetter.dev/mcp";

export const AGENTS_LEAD = "Connect an agent to the diagrams saved in your account. Create a token, then pick your agent; the token is filled in below.";

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function remoteClients(url: string, token: string): Client[] {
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
      snippets: [{ label: "~/.cursor/mcp.json", code: json({ mcpServers: { [REMOTE_NAME]: { url, headers: { Authorization: "Bearer ${env:DG_TOKEN}" } } } }) }],
      check: "Run opencode mcp list; dg-cloud should be listed.",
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
