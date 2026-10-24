/**
 * Every query key starts with a scope so that private data can be dropped in
 * one go when the account changes, without touching public data.
 *
 * Private keys also carry the account id, so one account's data can never be
 * read out of another account's cache, even if the identity changes without
 * this tab signing out.
 */
export const scope = {
  public: "public",
  private: "private",
  session: "session",
} as const;

export const ANONYMOUS = "anonymous";

export const keys = {
  session: [scope.session] as const,
  examples: [scope.public, "examples"] as const,
  /** Shared pages show ownership, so the viewer's identity is part of the key. */
  shared: (token: string, viewer: string) => [scope.public, "shared", token, viewer] as const,
  private: {
    root: [scope.private] as const,
    account: (userId: string) => [scope.private, userId, "account"] as const,
    forUser: (userId: string) => [scope.private, userId] as const,
    diagrams: (userId: string, space: string) => [scope.private, userId, "diagrams", space] as const,
    diagram: (userId: string, id: string) => [scope.private, userId, "diagram", id] as const,
    versions: (userId: string, id: string) => [scope.private, userId, "versions", id] as const,
    publications: (userId: string, id: string) => [scope.private, userId, "publications", id] as const,
    snapshots: (userId: string, id: string) => [scope.private, userId, "snapshots", id] as const,
    teams: (userId: string) => [scope.private, userId, "teams"] as const,
    members: (userId: string, teamId: string) => [scope.private, userId, "members", teamId] as const,
    invites: (userId: string, teamId: string) => [scope.private, userId, "invites", teamId] as const,
    tokens: (userId: string) => [scope.private, userId, "tokens"] as const,
    exportPreviewOpen: (userId: string, snapshotId: string) => [scope.private, userId, "export-preview", snapshotId] as const,
    exportPreview: (userId: string, snapshotId: string, preset: string, format: string, theme: string, background: boolean, source: boolean, fonts: boolean) =>
      [scope.private, userId, "export-preview", snapshotId, preset, format, theme, background, source, fonts] as const,
    /** Every manual layout check for one dialog snapshot, removed together on close. */
    layoutCheckOpen: (userId: string, snapshotId: string) => [scope.private, userId, "layout-check", snapshotId] as const,
    layoutCheck: (userId: string, snapshotId: string, preset: string, fingerprint: string, revision: number, request: number) =>
      [scope.private, userId, "layout-check", snapshotId, preset, fingerprint, revision, request] as const,
  },
} as const;
