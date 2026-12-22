/**
 * Canonical paths for the local static app. Legacy `.html` links and the
 * retired `/diagrams` workspace path are rewritten to their canonical route
 * so existing bookmarks and internal links keep working.
 */
export const paths = {
  home: "/",
  editor: "/editor",
  docs: "/docs",
  agents: "/agents",
  templates: "/templates",
  privacy: "/privacy",
  diagrams: "/editor",
} as const;

const ALIASES: Record<string, string> = {
  "/index.html": paths.home,
  "/editor.html": paths.editor,
  "/diagrams.html": paths.editor,
  "/diagrams": paths.editor,
  "/docs.html": paths.docs,
  "/agents.html": paths.agents,
  "/templates.html": paths.templates,
  "/privacy.html": paths.privacy,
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
