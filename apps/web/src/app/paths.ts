/**
 * The canonical, history-friendly paths of the app. The old `.html` pages are
 * still accepted (they are what old links, the OAuth return path and shared
 * bookmarks point at), but they are rewritten to the canonical path as soon
 * as they are entered, so there is one URL per page.
 */
export const paths = {
  home: "/",
  editor: "/editor",
  docs: "/docs",
  agents: "/agents",
  diagrams: "/diagrams",
  teams: "/teams",
  account: "/account",
  templates: "/templates",
  integrations: "/integrations",
  pricing: "/pricing",
  privacy: "/privacy",
  support: "/support",
} as const;

const ALIASES: Record<string, string> = {
  "/editor.html": paths.editor,
  "/docs.html": paths.docs,
  "/agents.html": paths.agents,
  "/diagrams.html": paths.diagrams,
  "/teams.html": paths.teams,
  "/account.html": paths.account,
  "/templates.html": paths.templates,
  "/integrations.html": paths.integrations,
  "/pricing.html": paths.pricing,
  "/share.html": "/s",
  "/index.html": paths.home,
};

export function canonicalPath(href: string): string {
  const hashAt = href.indexOf("#");
  const hash = hashAt < 0 ? "" : href.slice(hashAt);
  const withoutHash = hashAt < 0 ? href : href.slice(0, hashAt);
  const queryAt = withoutHash.indexOf("?");
  const path = queryAt < 0 ? withoutHash : withoutHash.slice(0, queryAt);
  const query = queryAt < 0 ? "" : withoutHash.slice(queryAt);
  const alias = ALIASES[path];
  if (!alias) return href;
  return `${alias}${query}${hash}`;
}

export function isExternalHref(href: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");
}
