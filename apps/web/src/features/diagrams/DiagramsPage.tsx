import { useSessionState } from "../../app/session.ts";
import { PageSkeleton } from "../../components/Loading.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KINDS } from "@dg/model/kinds";
import { copyName } from "@dg/core/moves";
import {
  createRemote,
  deleteRemote,
  listSummaries,
  listTeams,
  readRemote,
  renameRemote,
  shareRemote,
  thumbUrl,
  type RemoteDiagram,
  type Team,
} from "../../shared/cloud.ts";
import { confirmDialog, promptDialog } from "../../shared/confirm.ts";
import { shareDialog } from "../../shared/share-dialog.ts";
import { exactTime, timeAgo } from "../../shared/time.ts";
import { readStorage, toast, writeStorage } from "../../shared/ui.ts";
import { keys } from "../../app/keys.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { MoreIcon, ShareIcon } from "../../components/Icons.tsx";
import { fetchAccount } from "../../shared/account-api.ts";

const SORT_KEY = "dg:dashboard-sort";
const SPACE_KEY = "dg:space";
const ALL_FOLDERS = "\u0000all";
const NO_FOLDER = "";

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

function folderOf(name: string): string {
  return name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : NO_FOLDER;
}

function baseName(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}

function editorHref(diagram: RemoteDiagram, space: string): string {
  return `/editor?file=${encodeURIComponent(diagram.name)}${space ? `&space=${encodeURIComponent(space)}` : ""}`;
}

export function DiagramsPage() {
  usePageMeta("My diagrams · dg");
  return (
    <AuthGate
      local={
        <>
          <h1 className="gate-title">Saved diagrams need the cloud version</h1>
          <p className="gate-lead">
            This copy of dg runs only on your machine, so diagrams are kept in the editor's browser storage. Run pnpm dev:cloud to try accounts and saving.
          </p>
          <AppLink className="btn btn-primary" href="/editor">
            Open the editor
          </AppLink>
        </>
      }
      signedOut={
        <>
          <h1 className="gate-title">Sign in to see your diagrams</h1>
          <p className="gate-lead">Your diagrams are saved to your account, with their history and share links.</p>
        </>
      }
    >
      {(user) => <Diagrams key={user.id} userId={user.id} />}
    </AuthGate>
  );
}

function Diagrams({ userId }: { userId: string }) {
  const viewerSession = useSessionState();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("list");
  const [sort, setSort] = useState(() => readStorage<string>(SORT_KEY, "recent"));
  const [folder, setFolder] = useState(ALL_FOLDERS);
  const [menu, setMenu] = useState<{ diagram: RemoteDiagram; anchor: HTMLElement } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const requestedSpace = params.get("space") ?? readStorage<string>(SPACE_KEY, "");
  const incomingQuery = params.get("q");
  useEffect(() => {
    if (incomingQuery !== null) setSearch(incomingQuery);
  }, [incomingQuery]);
  const teams = useQuery({ queryKey: keys.private.teams(userId), queryFn: ({ signal }) => listTeams(signal), staleTime: 60_000 });
  const currentTeam: Team | undefined = teams.data?.find((team) => team.space === requestedSpace);
  const space = currentTeam?.space ?? "";

  useEffect(() => {
    if (!teams.isSuccess || !requestedSpace || currentTeam) return;
    writeStorage(SPACE_KEY, "");
    const next = new URLSearchParams(params);
    next.delete("space");
    setParams(next, { replace: true });
  }, [teams.isSuccess, requestedSpace, currentTeam, params, setParams]);
  const list = useQuery({
    queryKey: keys.private.diagrams(userId, space || "personal"),
    queryFn: ({ signal }) => listSummaries(space || undefined, signal),
    staleTime: 15_000,
    enabled: teams.isSuccess,
  });

  const diagrams = useMemo(() => list.data?.diagrams ?? [], [list.data]);
  const account = useQuery({ queryKey: keys.private.account(userId), queryFn: ({ signal }) => fetchAccount(signal), staleTime: 30_000, enabled: teams.isSuccess });
  const canEdit = teams.isSuccess && list.isSuccess && !list.isError && list.data.role !== "viewer" && currentTeam?.role !== "viewer";
  const hasAllowance = typeof account.data?.usage?.newDiagrams?.remaining === "number" && typeof account.data?.usage?.savedEdits?.remaining === "number";
  const newHref = space ? `/editor?new=1&space=${encodeURIComponent(space)}` : "/editor?new=1";

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: keys.private.diagrams(userId, space || "personal") });
    void queryClient.invalidateQueries({ queryKey: keys.private.account(userId) });
  };

  const share = useMutation({
    mutationFn: (id: string) => shareRemote(id, true),
    onSuccess: (result) => {
      invalidate();
      if (result.url) shareDialog(result.url);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not share", "error"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteRemote(id),
    onSuccess: () => invalidate(),
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not delete", "error"),
  });

  const rename = useMutation({
    mutationFn: (input: { id: string; name: string }) => renameRemote(input.id, input.name),
    onSuccess: (result) => {
      invalidate();
      const others = result.updated.filter((item) => item !== result.name).length;
      toast(`Renamed to ${result.name}${others ? `; updated the use line in ${others} other file${others === 1 ? "" : "s"}` : ""}`);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not rename", "error"),
  });

  const duplicate = useMutation({
    mutationFn: async (diagram: RemoteDiagram) => {
      const { source } = await readRemote(diagram.id);
      const name = copyName(diagram.name, new Set(diagrams.map((item) => item.name)));
      await createRemote(name, source, space || undefined);
      return name;
    },
    onSuccess: (name) => {
      invalidate();
      toast(`Made ${name}`);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not duplicate", "error"),
  });

  useEffect(() => {
    if (!menu) return;
    const element = menuRef.current;
    if (element && typeof element.showPopover === "function") {
      const rect = menu.anchor.getBoundingClientRect();
      element.style.left = `${Math.max(8, rect.right - 200)}px`;
      element.style.top = `${rect.bottom + 4}px`;
      element.showPopover();
    }
    const close = (event: PointerEvent): void => {
      if (event.target instanceof Node && (element?.contains(event.target) || menu.anchor.contains(event.target))) return;
      setMenu(null);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", escape);
      if (element && typeof element.hidePopover === "function") element.hidePopover();
    };
  }, [menu]);

  const folders = useMemo(() => [...new Set(diagrams.map((diagram) => folderOf(diagram.name)))].filter((name) => name !== NO_FOLDER).sort(), [diagrams]);

  useEffect(() => {
    if (folder !== ALL_FOLDERS && folder !== NO_FOLDER && !folders.includes(folder)) setFolder(ALL_FOLDERS);
  }, [folders, folder]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const inFolder = (diagram: RemoteDiagram): boolean => folder === ALL_FOLDERS || folderOf(diagram.name) === folder;
    const matches = (diagram: RemoteDiagram): boolean =>
      query === "" || [diagram.name, diagram.title ?? "", kindName(diagram.kind)].some((text) => text.toLowerCase().includes(query));
    const list = diagrams.filter((diagram) => inFolder(diagram) && matches(diagram));
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "kind") return kindName(a.kind).localeCompare(kindName(b.kind)) || a.name.localeCompare(b.name);
      return b.updatedAt - a.updatedAt;
    });
  }, [diagrams, folder, search, sort]);

  const heading = space ? (currentTeam?.name ?? "Workspace") : "My diagrams";
  const filtered = search.trim() !== "" || folder !== ALL_FOLDERS;
  const count = diagrams.length === 0 ? "" : filtered ? `${visible.length} of ${diagrams.length}` : `${diagrams.length} diagram${diagrams.length === 1 ? "" : "s"}`;

  useEffect(() => { setMenu(null); setFolder(ALL_FOLDERS); }, [space]);

  const onRename = async (diagram: RemoteDiagram): Promise<void> => {
    const raw = await promptDialog({
      title: `Rename ${baseName(diagram.name)}`,
      label: "Name",
      value: diagram.name,
      action: "Rename",
      hint: "Put it in a folder with a slash, like billing/invoice.dg.",
    });
    if (!raw) return;
    const name = raw.endsWith(".dg") ? raw : `${raw}.dg`;
    if (name === diagram.name) return;
    rename.mutate({ id: diagram.id, name });
  };

  const onDelete = async (diagram: RemoteDiagram): Promise<void> => {
    const sure = await confirmDialog({
      title: `Delete ${diagram.name}?`,
      message: "It's removed from your account with its whole history and any share link. This can't be undone.",
      action: "Delete",
      danger: true,
    });
    if (!sure) return;
    remove.mutate(diagram.id);
  };

  if (teams.isError || list.isError) {
    const error = teams.error ?? list.error;
    return <main id="main" className="container dashboard"><div className="dashboard-empty" role="alert">
      <h1>Could not load your diagrams</h1>
      <p>{error instanceof Error ? error.message : "Try again in a moment."}</p>
      <button className="btn btn-primary" type="button" onClick={() => { if (teams.isError) void teams.refetch(); else void list.refetch(); }}>Try again</button>
    </div></main>;
  }
  if (teams.isPending || list.isPending) {
    return <PageSkeleton kind="diagrams" label="Loading your diagrams…" />;
  }

  return (
    <main id="main" className="container dashboard workspace-diagrams">
      <div className="workspace-diagrams-layout">
        <div className="workspace-diagrams-content">
      <div className="dashboard-head">
        <div>
          <h1>{heading}</h1>
          <p className="dashboard-count" aria-live="polite">
            {count}
          </p>
        </div>
        {teams.data && teams.data.length > 0 ? (
          <select
            className="select space-select"
            aria-label="Workspace"
            value={space}
            onChange={(event) => {
              const value = event.target.value;
              writeStorage(SPACE_KEY, value);
              const next = new URLSearchParams(params);
              if (value) next.set("space", value);
              else next.delete("space");
              setParams(next, { replace: true });
            }}
          >
            <option value="">Personal</option>
            {teams.data.map((team) => (
              <option key={team.space} value={team.space}>
                {team.name}
                {team.role === "viewer" ? " (view only)" : ""}
              </option>
            ))}
          </select>
        ) : null}
        {canEdit ? <AppLink className="btn btn-primary" href={newHref}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New diagram
        </AppLink> : null}
      </div>

      <div className="dashboard-tools" hidden={diagrams.length === 0}>
        <label className="search">
          <span className="visually-hidden">Search diagrams</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="search-input"
            placeholder="Search by name, title or kind"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="view-toggle" role="group" aria-label="View">
          <button type="button" className={view === "grid" ? "is-active" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>Grid</button>
          <button type="button" className={view === "list" ? "is-active" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
        </div>
        <label className="visually-hidden" htmlFor="sort">
          Sort
        </label>
        <select
          id="sort"
          className="select"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value);
            writeStorage(SORT_KEY, event.target.value);
          }}
        >
          <option value="recent">Recently edited</option>
          <option value="name">Name</option>
          <option value="kind">Kind</option>
        </select>
      </div>

      <div className="folder-bar" role="group" aria-label="Folders" hidden={folders.length === 0}>
        <button className="folder-chip" type="button" aria-pressed={folder === ALL_FOLDERS} onClick={() => setFolder(ALL_FOLDERS)}>
          All <span>{diagrams.length}</span>
        </button>
        <button className="folder-chip" type="button" aria-pressed={folder === NO_FOLDER} onClick={() => setFolder(NO_FOLDER)}>
          No folder <span>{diagrams.filter((diagram) => folderOf(diagram.name) === NO_FOLDER).length}</span>
        </button>
        {folders.map((name) => (
          <button key={name} className="folder-chip" type="button" aria-pressed={folder === name} onClick={() => setFolder(name)}>
            {name} <span>{diagrams.filter((diagram) => folderOf(diagram.name) === name).length}</span>
          </button>
        ))}
      </div>

      <ul className={view === "grid" ? "diagram-grid" : "diagram-list"} role="list">
        {visible.map((diagram) => (
          <li className="diagram-card" key={diagram.id}>
            <AppLink className="card-link" href={editorHref(diagram, space)}>
              <div className="card-thumb">
                <img src={thumbUrl(diagram)} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} />
              </div>
              <div className="card-body">
                <span className="card-name">
                  {folderOf(diagram.name) ? <span className="card-folder">{folderOf(diagram.name)}/</span> : null}
                  {baseName(diagram.name)}
                </span>
                {diagram.title ? <span className="card-title">{diagram.title}</span> : null}
                <span className="card-meta">
                  <span className="pill">{kindName(diagram.kind)}</span>
                  <span title={exactTime(diagram.updatedAt)}>Edited {timeAgo(diagram.updatedAt)}</span>
                  {diagram.shared ? <span className="pill pill-done">Shared</span> : null}
                </span>
              </div>
            </AppLink>
            <div className="card-actions">
              {"v1" in viewerSession && viewerSession.v1 ? <><AppLink className="btn btn-ghost" href={`/view/${diagram.id}`}>View</AppLink><AppLink className="btn btn-ghost" href={`/diagrams/${encodeURIComponent(diagram.id)}/publishing`}>Publishing</AppLink></> : null}
              {canEdit ? (
                <>
                  <button className="icon-btn card-action" type="button" title={`Share ${diagram.name}`} onClick={() => share.mutate(diagram.id)}>
                    <ShareIcon />
                    <span className="visually-hidden">{`Share ${diagram.name}`}</span>
                  </button>
                  <button
                    className="icon-btn card-action"
                    type="button"
                    title={`More for ${diagram.name}`}
                    onClick={(event) => setMenu({ diagram, anchor: event.currentTarget })}
                  >
                    <MoreIcon />
                    <span className="visually-hidden">{`More actions for ${diagram.name}`}</span>
                  </button>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {menu && canEdit ? <div className="menu card-menu" ref={menuRef} {...{ popover: "auto" }}>
        <button type="button" onClick={() => { setMenu(null); void onRename(menu.diagram); }}>
          Rename or move…
        </button>
        <button type="button" onClick={() => { setMenu(null); duplicate.mutate(menu.diagram); }}>
          Duplicate
        </button>
        <hr />
        <button type="button" className="menu-danger" onClick={() => { setMenu(null); void onDelete(menu.diagram); }}>
          Delete…
        </button>
      </div> : null}

      {diagrams.length === 0 ? (
        <div className="dashboard-empty">
          <h2>No diagrams yet</h2>
           <AppLink className="btn btn-ghost" href="/templates">Browse templates</AppLink>
          <p>{canEdit ? "Start one in the editor; it's saved to your account as you type." : "Diagrams added to this workspace will appear here."}</p>
          {canEdit ? <AppLink className="btn btn-primary" href={newHref}>
            New diagram
          </AppLink> : null}
        </div>
      ) : visible.length === 0 ? (
        <div className="dashboard-empty">
          <h2>Nothing matches</h2>
          <p>{search.trim() ? `No diagram here has “${search.trim()}” in its name, title or kind.` : "This folder is empty."}</p>
        </div>
      ) : null}
        </div>
        <aside className="workspace-activity" aria-label="Recent activity">
          <h2>Recent activity</h2>
          {diagrams.length === 0 ? (
            <p className="workspace-activity-empty">No saved updates yet. Create a diagram to see activity here.</p>
          ) : (
            <ul className="workspace-activity-list">
              {[...diagrams].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6).map((diagram) => (
                <li key={diagram.id}>
                  <AppLink href={editorHref(diagram, space)}>{baseName(diagram.name)}</AppLink>
                  <span>{timeAgo(diagram.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
          <h3>Workspace stats</h3>
          <dl className="workspace-stats">
            <div><dt>Diagrams</dt><dd>{diagrams.length}</dd></div>
            <div><dt>Shared</dt><dd>{diagrams.filter((d) => d.shared).length}</dd></div>
            <div><dt>Last update</dt><dd>{diagrams.length ? timeAgo(Math.max(...diagrams.map((d) => d.updatedAt))) : "—"}</dd></div>
          </dl>
          {hasAllowance ? (
            <p className="workspace-credits">Credits: {account.data!.usage.newDiagrams.remaining} new diagrams and {account.data!.usage.savedEdits.remaining} saved edits available today.</p>
          ) : account.data ? (
            <p className="workspace-credits">
              {account.isPending ? "Loading credits…" : <>Credits unavailable. <AppLink href="/account">Account & allowance</AppLink></>}
            </p>
          ) : account.isPending ? (
            <p className="workspace-credits">Loading credits…</p>
          ) : (
            <p className="workspace-credits"><AppLink href="/account">Account & allowance</AppLink></p>
          )}
        </aside>
      </div>
    </main>
  );
}
