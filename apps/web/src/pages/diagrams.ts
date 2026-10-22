import { KINDS } from "@dg/model/kinds";
import { initAccount } from "../shared/account.ts";
import { cloudStatus, createRemote, deleteRemote, listSummaries, readRemote, renameRemote, shareRemote, signInUrl, thumbUrl, type RemoteDiagram } from "../shared/cloud.ts";
import { copyName } from "@dg/core/moves";
import { confirmDialog, promptDialog } from "../shared/confirm.ts";
import { PERSONAL, spaceSelect, workspaces } from "../shared/workspace.ts";
import { shareDialog } from "../shared/share-dialog.ts";
import { initThemeToggle } from "../shared/theme.ts";
import { exactTime, timeAgo } from "../shared/time.ts";
import { readStorage, toast, writeStorage } from "../shared/ui.ts";

initThemeToggle();
void initAccount();

const SORT_KEY = "dg:dashboard-sort";

const grid = document.querySelector<HTMLUListElement>(".diagram-grid")!;
const empty = document.querySelector<HTMLElement>(".dashboard-empty")!;
const tools = document.querySelector<HTMLElement>(".dashboard-tools")!;
const count = document.querySelector<HTMLElement>(".dashboard-count")!;
const search = document.querySelector<HTMLInputElement>(".search-input")!;
const sort = document.querySelector<HTMLSelectElement>("#sort")!;

let diagrams: RemoteDiagram[] = [];
let space: string | undefined;
let canEdit = true;

async function reload(): Promise<void> {
  const result = await listSummaries(space);
  diagrams = result.diagrams;
  canEdit = result.role !== "viewer";
}

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

function editorUrl(diagram: RemoteDiagram): string {
  return `/editor.html?file=${encodeURIComponent(diagram.name)}${space ? `&space=${encodeURIComponent(space)}` : ""}`;
}

function icon(path: string): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

const MORE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
const ALL_FOLDERS = "\u0000all";
const NO_FOLDER = "";
const cardMenu = document.querySelector<HTMLElement>("#card-menu")!;
const folderBar = document.querySelector<HTMLElement>(".folder-bar")!;
let menuDiagram: RemoteDiagram | undefined;
let folder = ALL_FOLDERS;

function folderOf(name: string): string {
  return name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : NO_FOLDER;
}

function baseName(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}

const SHARE_ICON = icon('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>');

function thumbnail(diagram: RemoteDiagram): HTMLElement {
  const frame = document.createElement("div");
  frame.className = "card-thumb";
  const image = Object.assign(document.createElement("img"), { src: thumbUrl(diagram), alt: "", loading: "lazy", decoding: "async" });
  image.addEventListener("error", () => {
    image.remove();
    frame.append(Object.assign(document.createElement("span"), { className: "thumb-missing", textContent: kindName(diagram.kind) }));
  });
  frame.append(image);
  return frame;
}

function actionButton(label: string, svg: string, onClick: () => void): HTMLButtonElement {
  const button = Object.assign(document.createElement("button"), { type: "button", className: "icon-btn card-action", title: label, innerHTML: svg });
  button.append(Object.assign(document.createElement("span"), { className: "visually-hidden", textContent: label }));
  button.addEventListener("click", onClick);
  return button;
}

async function share(diagram: RemoteDiagram): Promise<void> {
  try {
    const { url } = await shareRemote(diagram.id, true);
    diagram.shared = true;
    show();
    if (url) shareDialog(url);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not share", "error");
  }
}

async function remove(diagram: RemoteDiagram): Promise<void> {
  const sure = await confirmDialog({ title: `Delete ${diagram.name}?`, message: "It's removed from your account with its whole history and any share link. This can't be undone.", action: "Delete", danger: true });
  if (!sure) return;
  try {
    await deleteRemote(diagram.id);
    diagrams = diagrams.filter((item) => item.id !== diagram.id);
    show();
    toast(`Deleted ${diagram.name}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not delete", "error");
  }
}

function card(diagram: RemoteDiagram): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "diagram-card";
  const link = Object.assign(document.createElement("a"), { className: "card-link", href: editorUrl(diagram) });
  link.append(thumbnail(diagram));
  const body = document.createElement("div");
  body.className = "card-body";
  const nameRow = Object.assign(document.createElement("span"), { className: "card-name", textContent: baseName(diagram.name) });
  if (folderOf(diagram.name)) nameRow.prepend(Object.assign(document.createElement("span"), { className: "card-folder", textContent: `${folderOf(diagram.name)}/` }));
  body.append(nameRow);
  if (diagram.title) body.append(Object.assign(document.createElement("span"), { className: "card-title", textContent: diagram.title }));
  const meta = document.createElement("span");
  meta.className = "card-meta";
  const edited = Object.assign(document.createElement("span"), { textContent: `Edited ${timeAgo(diagram.updatedAt)}`, title: exactTime(diagram.updatedAt) });
  meta.append(Object.assign(document.createElement("span"), { className: "pill", textContent: kindName(diagram.kind) }), edited);
  if (diagram.shared) meta.append(Object.assign(document.createElement("span"), { className: "pill pill-done", textContent: "Shared" }));
  body.append(meta);
  link.append(body);
  const actions = document.createElement("div");
  actions.className = "card-actions";
  const more = actionButton(`More for ${diagram.name}`, MORE_ICON, () => openCardMenu(diagram, more));
  if (canEdit) actions.append(actionButton(`Share ${diagram.name}`, SHARE_ICON, () => void share(diagram)), more);
  item.append(link, actions);
  return item;
}

function openCardMenu(diagram: RemoteDiagram, anchor: HTMLElement): void {
  menuDiagram = diagram;
  const rect = anchor.getBoundingClientRect();
  cardMenu.style.left = `${Math.max(8, rect.right - 200)}px`;
  cardMenu.style.top = `${rect.bottom + 4}px`;
  cardMenu.showPopover();
}

async function rename(diagram: RemoteDiagram): Promise<void> {
  const raw = await promptDialog({ title: `Rename ${baseName(diagram.name)}`, label: "Name", value: diagram.name, action: "Rename", hint: "Put it in a folder with a slash, like billing/invoice.dg." });
  if (!raw) return;
  const name = raw.endsWith(".dg") ? raw : `${raw}.dg`;
  if (name === diagram.name) return;
  try {
    const result = await renameRemote(diagram.id, name);
    await reload();
    show();
    const others = result.updated.filter((item) => item !== name).length;
    toast(`Renamed to ${name}${others ? `; updated the use line in ${others} other file${others === 1 ? "" : "s"}` : ""}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not rename", "error");
  }
}

async function duplicate(diagram: RemoteDiagram): Promise<void> {
  try {
    const { source } = await readRemote(diagram.id);
    const name = copyName(diagram.name, new Set(diagrams.map((item) => item.name)));
    await createRemote(name, source, space);
    await reload();
    show();
    toast(`Made ${name}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not duplicate", "error");
  }
}

function renderFolders(): void {
  const folders = [...new Set(diagrams.map((diagram) => folderOf(diagram.name)))].filter((name) => name !== NO_FOLDER).sort();
  folderBar.hidden = folders.length === 0;
  if (folder !== ALL_FOLDERS && folder !== NO_FOLDER && !folders.includes(folder)) folder = ALL_FOLDERS;
  const chip = (value: string, label: string, total: number) => {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "folder-chip", textContent: label });
    button.append(Object.assign(document.createElement("span"), { textContent: String(total) }));
    button.setAttribute("aria-pressed", String(folder === value));
    button.addEventListener("click", () => {
      folder = value;
      show();
    });
    return button;
  };
  folderBar.replaceChildren(
    chip(ALL_FOLDERS, "All", diagrams.length),
    chip(NO_FOLDER, "No folder", diagrams.filter((diagram) => folderOf(diagram.name) === NO_FOLDER).length),
    ...folders.map((name) => chip(name, name, diagrams.filter((diagram) => folderOf(diagram.name) === name).length)),
  );
}

function ordered(list: RemoteDiagram[]): RemoteDiagram[] {
  const by = sort.value;
  return [...list].sort((a, b) => {
    if (by === "name") return a.name.localeCompare(b.name);
    if (by === "kind") return kindName(a.kind).localeCompare(kindName(b.kind)) || a.name.localeCompare(b.name);
    return b.updatedAt - a.updatedAt;
  });
}

function matches(diagram: RemoteDiagram, query: string): boolean {
  if (query === "") return true;
  return [diagram.name, diagram.title ?? "", kindName(diagram.kind)].some((text) => text.toLowerCase().includes(query));
}

function emptyState(title: string, text: string, action?: { label: string; href: string }): void {
  const heading = Object.assign(document.createElement("h2"), { textContent: title });
  const paragraph = Object.assign(document.createElement("p"), { textContent: text });
  empty.replaceChildren(heading, paragraph);
  if (action) empty.append(Object.assign(document.createElement("a"), { className: "btn btn-primary", href: action.href, textContent: action.label }));
  empty.hidden = false;
}

function show(): void {
  const query = search.value.trim().toLowerCase();
  renderFolders();
  const inFolder = (diagram: RemoteDiagram) => folder === ALL_FOLDERS || folderOf(diagram.name) === folder;
  const visible = ordered(diagrams).filter((diagram) => inFolder(diagram) && matches(diagram, query));
  grid.replaceChildren(...visible.map(card));
  const filtered = query !== "" || folder !== ALL_FOLDERS;
  count.textContent = diagrams.length === 0 ? "" : filtered ? `${visible.length} of ${diagrams.length}` : `${diagrams.length} diagram${diagrams.length === 1 ? "" : "s"}`;
  tools.hidden = diagrams.length === 0;
  if (diagrams.length === 0) emptyState("No diagrams yet", "Start one in the editor; it's saved to your account as you type.", { label: "New diagram", href: "/editor.html?new=1" });
  else if (visible.length === 0) emptyState("Nothing matches", query ? `No diagram here has “${search.value.trim()}” in its name, title or kind.` : "This folder is empty.");
  else empty.hidden = true;
}

async function start(): Promise<void> {
  sort.value = readStorage<string>(SORT_KEY, "recent");
  sort.addEventListener("change", () => {
    writeStorage(SORT_KEY, sort.value);
    show();
  });
  search.addEventListener("input", show);
  for (const button of cardMenu.querySelectorAll<HTMLButtonElement>("[data-card-action]")) {
    button.addEventListener("click", () => {
      cardMenu.hidePopover();
      const target = menuDiagram;
      if (!target) return;
      const action = button.dataset.cardAction;
      if (action === "rename") void rename(target);
      if (action === "duplicate") void duplicate(target);
      if (action === "delete") void remove(target);
    });
  }
  const status = await cloudStatus();
  if (!status.available) {
    emptyState("Saved diagrams need the cloud version", "This copy of dg runs only on your machine, so diagrams are kept in the editor's browser storage. Run pnpm dev:cloud to try accounts and saving.", { label: "Open the editor", href: "/editor.html" });
    return;
  }
  if (!status.user) {
    emptyState("Sign in to see your diagrams", "Your diagrams are saved to your account, with their history and share links.", { label: "Sign in", href: signInUrl() });
    return;
  }
  try {
    const { teams, current } = await workspaces();
    space = current.space === PERSONAL ? undefined : current.space;
    const heading = document.querySelector<HTMLElement>(".dashboard-head h1")!;
    heading.textContent = space ? current.name : "My diagrams";
    const switcher = spaceSelect(teams, current.space, () => {
      location.href = location.pathname;
    });
    heading.after(switcher);
    const newLink = document.querySelector<HTMLAnchorElement>('.dashboard-head a[href^="/editor.html"]')!;
    newLink.href = `/editor.html?new=1${space ? `&space=${encodeURIComponent(space)}` : ""}`;
    await reload();
    newLink.hidden = !canEdit;
    show();
  } catch (error) {
    emptyState("Could not load your diagrams", error instanceof Error ? error.message : "Try again in a moment.");
  }
}

void start();
