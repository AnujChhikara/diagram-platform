import { useSessionState } from "../../app/session.ts";
import { PageSkeleton } from "../../components/Loading.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { useEffect, useMemo, useState } from "react";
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
import { trackDiagramCreated } from "../../shared/journey.ts";
import { readStorage, toast, writeStorage } from "../../shared/ui.ts";
import { exactTime, timeAgo } from "../../shared/time.ts";
import { keys } from "../../app/keys.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { MoreIcon, ShareIcon } from "../../components/Icons.tsx";
import { fetchAccount } from "../../shared/account-api.ts";
import { Input } from "../../components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";

const SORT_KEY = "dg:dashboard-sort";
const SPACE_KEY = "dg:space";
const PERSONAL_SPACE = "__personal__";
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
      return { name, kind: diagram.kind };
    },
    onSuccess: ({ name, kind }) => {
      invalidate();
      trackDiagramCreated(kind);
      toast(`Made ${name}`);
    },
    onError: (error: unknown) => toast(error instanceof Error ? error.message : "Could not duplicate", "error"),
  });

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

  useEffect(() => { setFolder(ALL_FOLDERS); }, [space]);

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
    return (
      <main id="main" className="mx-auto w-[calc(100%-48px)] max-[640px]:w-[calc(100%-32px)] max-w-[1120px] pt-10 md:pt-16 pb-16 dashboard workspace-diagrams">
        <div className="dashboard-empty grid justify-items-center gap-3 py-[72px] px-6 border border-dashed border-[var(--border-strong)] rounded-[var(--radius)] text-center" role="alert">
          <h1>Could not load your diagrams</h1>
          <p>{error instanceof Error ? error.message : "Try again in a moment."}</p>
          <button className="btn btn-primary h-11 min-h-[44px] px-4" type="button" onClick={() => { if (teams.isError) void teams.refetch(); else void list.refetch(); }}>Try again</button>
        </div>
      </main>
    );
  }
  if (teams.isPending || list.isPending) {
    return <PageSkeleton kind="diagrams" label="Loading your diagrams…" />;
  }

  const cardBase = "diagram-card relative min-w-0 border border-[var(--border)] rounded-2xl bg-[var(--surface)] overflow-hidden transition-[border-color,box-shadow,transform] duration-150 hover:border-[var(--border-strong)] hover:shadow-[0_12px_28px_-22px_var(--shadow-color)] hover:-translate-y-0.5 focus-within:border-[var(--accent)]";
  const gridUl = "diagram-grid grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-[18px] m-0 p-0 list-none";
  const listUl = "diagram-list grid gap-2.5 m-0 p-0 list-none";

  return (
    <main id="main" className="mx-auto w-[calc(100%-48px)] max-[640px]:w-[calc(100%-32px)] max-w-[1120px] pt-10 md:pt-16 pb-16 dashboard workspace-diagrams">
      <div className="dashboard-head flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="min-w-0">
          <h1 className="text-[clamp(28px,3.4vw,36px)] tracking-[-0.035em] leading-tight">{heading}</h1>
          <p className="dashboard-count mt-1.5 text-[color:var(--text-muted)] text-[14.5px]" aria-live="polite">
            {count}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {teams.data && teams.data.length > 0 ? (
            <div className="w-full sm:w-[220px]">
              <Select
                value={space || PERSONAL_SPACE}
                onValueChange={(value) => {
                  const actual = value === PERSONAL_SPACE ? "" : value;
                  writeStorage(SPACE_KEY, actual);
                  const next = new URLSearchParams(params);
                  if (actual) next.set("space", actual);
                  else next.delete("space");
                  setParams(next, { replace: true });
                }}
              >
                <SelectTrigger aria-label="Workspace" className="h-11 min-h-[44px]">
                  <SelectValue placeholder="Workspace" />
                </SelectTrigger>
                <SelectContent className="rounded-xl [--radius:8px]">
                  <SelectItem value={PERSONAL_SPACE}>Personal</SelectItem>
                  {teams.data.map((team) => (
                    <SelectItem key={team.space} value={team.space}>
                      {team.name}{team.role === "viewer" ? " (view only)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {canEdit ? (
            <AppLink className="btn btn-primary h-11 min-h-[44px] px-4 inline-flex items-center gap-2" href={newHref}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="w-4 h-4">
                <path d="M12 5v14M5 12h14" />
              </svg>
              New diagram
            </AppLink>
          ) : null}
        </div>
      </div>

      <div className="workspace-diagrams-layout grid grid-cols-[minmax(0,1fr)_300px] gap-8 items-start max-[900px]:grid-cols-1">
        <div className="workspace-diagrams-content min-w-0 grid gap-5">
          <div className="dashboard-tools flex flex-wrap sm:flex-nowrap items-center gap-3 mb-1" hidden={diagrams.length === 0}>
            <div className="search relative flex-1 min-w-[200px] w-full sm:w-auto">
              <label className="visually-hidden" htmlFor="diagram-search">Search diagrams</label>
              <svg className="absolute top-1/2 left-3 w-4 h-4 -translate-y-1/2 text-[color:var(--text-faint)] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <Input
                id="diagram-search"
                type="search"
                className="pl-9 h-11 min-h-[44px]"
                placeholder="Search by name, title or kind"
                autoComplete="off"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
              <div className="view-toggle inline-flex h-11 min-h-[44px] p-0.5 border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)]" role="group" aria-label="View">
                <button type="button" className={"h-full min-h-[40px] px-3.5 rounded-[calc(var(--radius)-2px)] border-0 text-[13px] font-[550] cursor-pointer transition-colors " + (view === "grid" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text)]")} aria-pressed={view === "grid"} onClick={() => setView("grid")}>Grid</button>
                <button type="button" className={"h-full min-h-[40px] px-3.5 rounded-[calc(var(--radius)-2px)] border-0 text-[13px] font-[550] cursor-pointer transition-colors " + (view === "list" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text)]")} aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
              </div>
              <div className="w-[160px]">
                <Select
                  value={sort}
                  onValueChange={(val) => {
                    setSort(val);
                    writeStorage(SORT_KEY, val);
                  }}
                >
                  <SelectTrigger aria-label="Sort" className="h-11 min-h-[44px]">
                    <SelectValue placeholder="Sort by" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl [--radius:8px]">
                    <SelectItem value="recent">Recently edited</SelectItem>
                    <SelectItem value="name">Name</SelectItem>
                    <SelectItem value="kind">Kind</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="folder-bar flex flex-wrap gap-2" role="group" aria-label="Folders" hidden={folders.length === 0}>
            <button className={"folder-chip inline-flex items-center gap-1.5 h-9 min-h-[36px] px-3.5 border rounded-full text-[13px] font-[520] cursor-pointer transition-colors " + (folder === ALL_FOLDERS ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)] [&>span]:text-inherit [&>span]:opacity-70" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]") } type="button" aria-pressed={folder === ALL_FOLDERS} onClick={() => setFolder(ALL_FOLDERS)}>
              All <span className="text-[color:var(--text-faint)] text-xs">{diagrams.length}</span>
            </button>
            <button className={"folder-chip inline-flex items-center gap-1.5 h-9 min-h-[36px] px-3.5 border rounded-full text-[13px] font-[520] cursor-pointer transition-colors " + (folder === NO_FOLDER ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)] [&>span]:text-inherit [&>span]:opacity-70" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]") } type="button" aria-pressed={folder === NO_FOLDER} onClick={() => setFolder(NO_FOLDER)}>
              No folder <span className="text-[color:var(--text-faint)] text-xs">{diagrams.filter((diagram) => folderOf(diagram.name) === NO_FOLDER).length}</span>
            </button>
            {folders.map((name) => (
              <button key={name} className={"folder-chip inline-flex items-center gap-1.5 h-9 min-h-[36px] px-3.5 border rounded-full text-[13px] font-[520] cursor-pointer transition-colors " + (folder === name ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)] [&>span]:text-inherit [&>span]:opacity-70" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]") } type="button" aria-pressed={folder === name} onClick={() => setFolder(name)}>
                {name} <span className="text-[color:var(--text-faint)] text-xs">{diagrams.filter((diagram) => folderOf(diagram.name) === name).length}</span>
              </button>
            ))}
          </div>

          <ul className={view === "grid" ? gridUl : listUl} role="list">
            {visible.map((diagram) => (
              <li className={cardBase + (view === "list" ? " grid grid-cols-[120px_minmax(0,1fr)_auto] items-center max-[768px]:grid-cols-[56px_minmax(0,1fr)_auto]" : "")} key={diagram.id}>
                <AppLink className={"card-link " + (view === "list" ? "contents" : "grid text-inherit no-underline")} href={editorHref(diagram, space)}>
                  <div className={view === "list"
                    ? "card-thumb relative grid place-items-center min-w-0 overflow-hidden aspect-auto h-[72px] p-2 border-r border-[var(--border)] border-b-0 max-[768px]:h-[56px] max-[768px]:p-1.5"
                    : "card-thumb relative grid place-items-center min-w-0 overflow-hidden aspect-[16/10] p-[14px] border-b border-[var(--border)] bg-[var(--surface-2)]"}>
                    <img className={view === "list"
                      ? "absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] object-contain max-[768px]:inset-1.5 max-[768px]:w-[calc(100%-12px)] max-[768px]:h-[calc(100%-12px)]"
                      : "absolute inset-[14px] w-[calc(100%-28px)] h-[calc(100%-28px)] object-contain"} src={thumbUrl(diagram)} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} />
                  </div>
                  <div className={view === "list"
                    ? "card-body grid gap-1 py-1.5 px-3 min-w-0 max-[768px]:py-1 max-[768px]:px-2"
                    : "card-body grid gap-1 p-3 px-3.5 pb-3.5 min-w-0"}>
                    <span className="card-name font-semibold text-[14.5px] overflow-hidden text-ellipsis whitespace-nowrap">
                      {folderOf(diagram.name) ? <span className="card-folder text-[color:var(--text-faint)] font-[450]">{folderOf(diagram.name)}/</span> : null}
                      {baseName(diagram.name)}
                    </span>
                    {diagram.title ? <span className="card-title text-[color:var(--text-muted)] text-[13.5px] overflow-hidden text-ellipsis whitespace-nowrap">{diagram.title}</span> : null}
                    <span className="card-meta flex flex-wrap items-center gap-2 mt-1 text-[color:var(--text-faint)] text-[12.5px]">
                      <span className="pill">{kindName(diagram.kind)}</span>
                      <span title={exactTime(diagram.updatedAt)}>Edited {timeAgo(diagram.updatedAt)}</span>
                      {diagram.shared ? <span className="pill pill-done">Shared</span> : null}
                    </span>
                  </div>
                </AppLink>
                <div className={view === "list"
                  ? "card-actions static inset-auto flex items-center gap-1.5 px-3 opacity-100"
                  : "card-actions absolute top-2 right-2 flex gap-1.5 opacity-0 transition-opacity duration-150 hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100"}>
                  {"v1" in viewerSession && viewerSession.v1 ? <><AppLink className="btn btn-ghost h-10 min-h-[40px] px-2.5 inline-flex items-center text-xs" href={`/view/${diagram.id}`}>View</AppLink><AppLink className="btn btn-ghost h-10 min-h-[40px] px-2.5 inline-flex items-center text-xs" href={`/diagrams/${encodeURIComponent(diagram.id)}/publishing`}>Publishing</AppLink></> : null}
                  {canEdit ? (
                    <>
                      <button className="icon-btn card-action w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)] hover:bg-[var(--surface-2)]" type="button" title={`Share ${diagram.name}`} onClick={() => share.mutate(diagram.id)}>
                        <ShareIcon />
                        <span className="visually-hidden">{`Share ${diagram.name}`}</span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            className="icon-btn card-action w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)] hover:bg-[var(--surface-2)]"
                            type="button"
                            title={`More for ${diagram.name}`}
                          >
                            <MoreIcon />
                            <span className="visually-hidden">{`More actions for ${diagram.name}`}</span>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-xl [--radius:8px]">
                          <DropdownMenuItem onClick={() => void onRename(diagram)}>
                            Rename or move…
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => duplicate.mutate(diagram)}>
                            Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-[var(--danger,#e5484d)] focus:text-[var(--danger,#e5484d)]"
                            onClick={() => void onDelete(diagram)}
                          >
                            Delete…
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {diagrams.length === 0 ? (
            <div className="dashboard-empty grid justify-items-center gap-3 py-[72px] px-6 border border-dashed border-[var(--border-strong)] rounded-[var(--radius)] text-center">
              <h2 className="text-[19px]">No diagrams yet</h2>
              <AppLink className="btn btn-ghost h-10 min-h-[40px] px-4 inline-flex items-center" href="/templates">Browse templates</AppLink>
              <p className="max-w-[34em] text-[color:var(--text-muted)]">{canEdit ? "Start one in the editor; it's saved to your account as you type." : "Diagrams added to this workspace will appear here."}</p>
              {canEdit ? (
                <AppLink className="btn btn-primary h-11 min-h-[44px] px-4 inline-flex items-center" href={newHref}>
                  New diagram
                </AppLink>
              ) : null}
            </div>
          ) : visible.length === 0 ? (
            <div className="dashboard-empty grid justify-items-center gap-3 py-[72px] px-6 border border-dashed border-[var(--border-strong)] rounded-[var(--radius)] text-center">
              <h2 className="text-[19px]">Nothing matches</h2>
              <p className="max-w-[34em] text-[color:var(--text-muted)]">{search.trim() ? `No diagram here has “${search.trim()}” in its name, title or kind.` : "This folder is empty."}</p>
            </div>
          ) : null}
        </div>

        <aside className="workspace-activity border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] p-4 grid gap-3 sticky top-20 max-[900px]:static w-full" aria-label="Recent activity">
          <h2 className="text-base font-semibold">Recent activity</h2>
          {diagrams.length === 0 ? (
            <p className="workspace-activity-empty text-[color:var(--text-muted)] text-[13.5px]">No saved updates yet. Create a diagram to see activity here.</p>
          ) : (
            <ul className="workspace-activity-list list-none m-0 p-0 grid gap-2">
              {[...diagrams].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6).map((diagram) => (
                <li className="flex justify-between gap-2.5 text-[13.5px]" key={diagram.id}>
                  <AppLink className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" href={editorHref(diagram, space)}>{baseName(diagram.name)}</AppLink>
                  <span className="text-[color:var(--text-faint)] text-[12.5px] flex-none">{timeAgo(diagram.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="text-[13px] font-[family-name:var(--font-mono)] tracking-[0.06em] uppercase text-[color:var(--text-faint)] mt-2">Workspace stats</h3>
          <dl className="workspace-stats grid grid-cols-2 gap-2 m-0">
            <div className="grid gap-0.5 p-2.5 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)] min-w-0">
              <dt className="text-[11px] text-[color:var(--text-faint)] uppercase tracking-[0.05em] truncate">Diagrams</dt>
              <dd className="text-base font-semibold m-0">{diagrams.length}</dd>
            </div>
            <div className="grid gap-0.5 p-2.5 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)] min-w-0">
              <dt className="text-[11px] text-[color:var(--text-faint)] uppercase tracking-[0.05em] truncate">Shared</dt>
              <dd className="text-base font-semibold m-0">{diagrams.filter((d) => d.shared).length}</dd>
            </div>
            <div className="col-span-2 grid gap-0.5 p-2.5 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)] min-w-0">
              <dt className="text-[11px] text-[color:var(--text-faint)] uppercase tracking-[0.05em]">Last update</dt>
              <dd className="text-base font-semibold m-0 break-words" title={diagrams.length ? exactTime(Math.max(...diagrams.map((d) => d.updatedAt))) : undefined}>
                {diagrams.length ? timeAgo(Math.max(...diagrams.map((d) => d.updatedAt))) : "—"}
              </dd>
            </div>
          </dl>
          {hasAllowance ? (
            <p className="workspace-credits text-[12.5px] text-[color:var(--text-muted)]">{account.data!.usage.unlimited ? "Unlimited daily saves; workspace and file-size limits still apply." : `Credits: ${account.data!.usage.newDiagrams.remaining} new diagrams and ${account.data!.usage.savedEdits.remaining} saved edits available today.`}</p>
          ) : account.data ? (
            <p className="workspace-credits text-[12.5px] text-[color:var(--text-muted)]">
              {account.isPending ? "Loading credits…" : <>Credits unavailable. <AppLink href="/account">Account & allowance</AppLink></>}
            </p>
          ) : account.isPending ? (
            <p className="workspace-credits text-[12.5px] text-[color:var(--text-muted)]">Loading credits…</p>
          ) : (
            <p className="workspace-credits text-[12.5px] text-[color:var(--text-muted)]"><AppLink href="/account">Account & allowance</AppLink></p>
          )}
        </aside>
      </div>
    </main>
  );
}
