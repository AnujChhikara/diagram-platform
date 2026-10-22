import { autocompletion, completionKeymap, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic as EditorDiagnostic } from "@codemirror/lint";
import { EditorState, type Text } from "@codemirror/state";
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import {
  ApiError,
  formatDiagram,
  importDiagram,
  importFormatForFile,
  mermaidExport,
  loadExamples,
  pngDiagram,
  renderDiagram,
  svgUrl,
  type Diagnostic,
  type DiagramTheme,
  type Files,
  type ImportFormat,
} from "../shared/api.ts";
import { KINDS } from "@dg/model/kinds";
import { DIAGRAM_KINDS, KEYWORDS, NODE_TYPES, dgHighlightStyle, dgLanguage } from "../shared/dg-language.ts";
import { initThemeToggle, onSchemeChange, renderedScheme } from "../shared/theme.ts";
import { clearPins, readPins } from "@dg/dsl/pins";
import { createCanvas } from "./canvas.ts";
import { readEmbeddedSource } from "../shared/embedded.ts";
import { confirmDialog } from "../shared/confirm.ts";
import { copyName, moveFile } from "@dg/core/moves";
import { shareDialog } from "../shared/share-dialog.ts";
import { initAccount } from "../shared/account.ts";
import { CloudSync, cloudStatus, listRemote, listVersions, readVersion, shareRemote, signInUrl, type SyncState, type Version } from "../shared/cloud.ts";
import { PERSONAL, spaceSelect, workspaces } from "../shared/workspace.ts";
import { exactTime, sizeLabel, timeAgo } from "../shared/time.ts";
import { OPEN_IN_EDITOR_KEY, download, loadPolyfills, readStorage, toast, writeStorage } from "../shared/ui.ts";

const WORKSPACE_KEY = "dg:workspace";
const CLOUD_ACTIVE_KEY = "dg:cloud-active";
const CONFLICT_RELOAD_MS = 1500;
const DEFAULT_FILE = "place-order.dg";
const COLLAPSED_KEY = "dg:collapsed-folders";
const FILE_NAME = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const MORE_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
const CHEVRON_ICON =
  '<svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const FOLDER_ICON =
  '<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const FILE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const RETIRED_EXAMPLES = ["takeover.dg", "admit.dg", "call-path.dg", "eval-turn.dg"];
const RETIRED_MODEL = /^model sai\b/m;
const SPLIT_KEY = "dg:split";
const PREVIEW_THEME_KEY = "dg:preview-theme";
const RENDER_DELAY_MS = 220;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const SPLIT_MIN = 20;
const SPLIT_MAX = 80;

type Workspace = { files: Files; active: string };

const STANDALONE_ARCHITECTURE =
  'architecture "New view"\ndirection right\n\nperson user "User"\nservice api "API"\nstore db "Database"\n\nuser -> api "HTTPS"\napi -> db "SQL"\n';

function template(kind: string, files: Files): string {
  if (kind === "architecture" && !("system.dg" in files)) return STANDALONE_ARCHITECTURE;
  const spec = KINDS[kind as keyof typeof KINDS] ?? KINDS.sequence;
  return `${spec.example}\n`;
}

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!;

const fileList = $<HTMLUListElement>(".file-list");
const fileSelect = $<HTMLSelectElement>(".file-select");
const fileName = $<HTMLElement>(".file-name");
const kindBadge = $<HTMLElement>(".kind-badge");
const saveState = $<HTMLElement>(".save-state");
const fileMenu = $<HTMLElement>("#file-menu");
const collapsedFolders = new Set<string>(readStorage<string[]>(COLLAPSED_KEY, []));
const historyButton = $<HTMLButtonElement>(".history-button");
const historyPanel = $<HTMLElement>(".history-panel");
const versionList = $<HTMLOListElement>(".version-list");
const versionBanner = $<HTMLElement>(".version-banner");
const versionBannerText = $<HTMLElement>(".version-banner-text");
const problemsList = $<HTMLUListElement>(".problems-list");
const problemsCount = $<HTMLElement>(".problems-count");
const previewPane = $<HTMLElement>(".preview-pane");
const viewport = $<HTMLElement>(".preview-viewport");
const image = $<HTMLImageElement>(".preview-image");
const empty = $<HTMLElement>(".preview-empty");
const statusDot = $<HTMLElement>(".status-dot");
const statusText = $<HTMLElement>(".status-text");
const zoomLabel = $<HTMLButtonElement>(".zoom-level");
const previewThemeSelect = $<HTMLSelectElement>("#preview-theme");
const workbench = $<HTMLElement>(".workbench");
const splitter = $<HTMLElement>(".splitter");
const exportMenu = $<HTMLElement>("#export-menu");
const exportButton = $<HTMLButtonElement>(".export-button");
const newFileDialog = $<HTMLDialogElement>("#new-file-dialog");
const newFileForm = $<HTMLFormElement>(".new-file-form");
const importDialog = $<HTMLDialogElement>("#import-dialog");
const importForm = $<HTMLFormElement>(".import-form");
const kindSelect = $<HTMLSelectElement>(".kind-select");

let workspace: Workspace = { files: {}, active: "" };
let lastGood: { width: number; height: number; title?: string } | undefined;
let imageUrl: string | undefined;
let zoom: number | "fit" = "fit";
let renderTimer: ReturnType<typeof setTimeout> | undefined;
let inflight: AbortController | undefined;
let switching = false;

const handleLayer = $<HTMLElement>(".handle-layer");
const resetPins = $<HTMLButtonElement>(".reset-pins");

function currentScale(): number {
  return zoom === "fit" ? fitZoom() : zoom;
}

function replaceActive(next: string): void {
  if (viewOnly) return;
  const current = view.state.doc.toString();
  if (next === current) return;
  let from = 0;
  while (from < current.length && from < next.length && current[from] === next[from]) from++;
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (currentEnd > from && nextEnd > from && current[currentEnd - 1] === next[nextEnd - 1]) {
    currentEnd--;
    nextEnd--;
  }
  view.dispatch({ changes: { from, to: currentEnd, insert: next.slice(from, nextEnd) }, userEvent: "move.pin" });
}

function showImage(svg: string, width: number, height: number): void {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = svgUrl(svg);
  image.src = imageUrl;
  const scale = currentScale();
  image.style.width = `${Math.round(width * scale)}px`;
  image.style.height = `${Math.round(height * scale)}px`;
}

const canvas = createCanvas({
  layer: handleLayer,
  image,
  scale: currentScale,
  source: () => view.state.doc.toString(),
  commit: (next, message) => {
    replaceActive(next);
    if (message) toast(message);
  },
  preview: async (next) => {
    try {
      return await renderDiagram({ ...workspace.files, [workspace.active]: next }, workspace.active, previewTheme());
    } catch {
      return undefined;
    }
  },
  showLive: (result) => {
    if (result.svg && result.width && result.height) showImage(result.svg, result.width, result.height);
  },
});

function updateResetPins(): void {
  resetPins.hidden = readPins(view.state.doc.toString()).size === 0;
}

const view = new EditorView({
  parent: $(".code-host"),
  state: createState(""),
});

function createState(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      bracketMatching(),
      dgLanguage,
      syntaxHighlighting(dgHighlightStyle),
      lintGutter(),
      autocompletion({ override: [complete] }),
      keymap.of([
        { key: "Mod-s", preventDefault: true, run: () => (void formatActive(), true) },
        { key: "Mod-Enter", preventDefault: true, run: () => (void renderNow(), true) },
        ...completionKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged || switching) return;
        if (viewing) leaveVersion();
        workspace.files[workspace.active] = update.state.doc.toString();
        saveWorkspace();
        scheduleRender();
      }),
      EditorState.tabSize.of(2),
      EditorState.readOnly.of(viewOnly),
      EditorView.editable.of(!viewOnly),
    ],
  });
}

function declaredIds(): string[] {
  const ids = new Set<string>();
  const declaration = new RegExp(`^\\s*(?:${NODE_TYPES.join("|")})\\s+([A-Za-z_]\\w*)`, "gm");
  for (const source of Object.values(workspace.files)) {
    for (const match of source.matchAll(declaration)) ids.add(match[1]!);
  }
  return [...ids].sort();
}

function complete(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/[A-Za-z_]\w*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const line = context.state.doc.lineAt(context.pos);
  const atLineStart = line.text.slice(0, word.from - line.from).trim() === "";
  const options = [
    ...declaredIds().map((label) => ({ label, type: "variable", boost: 2 })),
    ...(atLineStart ? NODE_TYPES.map((label) => ({ label, type: "type", detail: "node" })) : []),
    ...(atLineStart ? KEYWORDS.map((label) => ({ label, type: "keyword" })) : []),
    ...(context.pos <= context.state.doc.line(1).to ? DIAGRAM_KINDS.map((label) => ({ label, type: "keyword", detail: "header" })) : []),
  ];
  return { from: word.from, options, validFor: /^\w*$/ };
}

function loadWorkspace(): Workspace | undefined {
  const stored = readStorage<Workspace | null>(WORKSPACE_KEY, null);
  if (!stored || typeof stored.files !== "object" || Object.keys(stored.files).length === 0) return undefined;
  return stored.active in stored.files ? stored : { files: stored.files, active: Object.keys(stored.files)[0]! };
}

async function retireOldExamples(stored: Workspace): Promise<Workspace> {
  const retired = RETIRED_EXAMPLES.filter((name) => name in stored.files);
  const oldModel = RETIRED_MODEL.test(stored.files["system.dg"] ?? "");
  if (retired.length === 0 && !oldModel) return stored;
  const examples = await loadExamples();
  const files: Files = { ...examples };
  for (const [name, source] of Object.entries(stored.files)) {
    if (RETIRED_EXAMPLES.includes(name) || (name === "system.dg" && oldModel)) continue;
    files[name] = source;
  }
  return { files, active: stored.active in files ? stored.active : DEFAULT_FILE };
}

let sync: CloudSync | undefined;
let viewOnly = false;
let activeKey = CLOUD_ACTIVE_KEY;

function saveWorkspace(): void {
  if (!sync) {
    writeStorage(WORKSPACE_KEY, workspace);
    return;
  }
  writeStorage(activeKey, workspace.active);
  if (!viewOnly) sync.schedule(workspace.files);
}

function showSyncState(state: SyncState, detail?: string): void {
  saveState.hidden = false;
  if (viewOnly) {
    saveState.dataset.state = "local";
    saveState.textContent = "View only";
    return;
  }
  saveState.dataset.state = state;
  saveState.textContent = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : `Not saved: ${detail ?? "try again"}`;
}

function showSignInNudge(): void {
  saveState.hidden = false;
  saveState.dataset.state = "local";
  const link = Object.assign(document.createElement("a"), { href: signInUrl(), textContent: "Sign in to save" });
  saveState.replaceChildren("Only in this browser · ", link);
}

function reloadAfterConflict(): void {
  toast("This diagram changed in another tab or device. Loading the latest version.", "error");
  setTimeout(() => location.reload(), CONFLICT_RELOAD_MS);
}

async function cloudWorkspace(): Promise<Workspace> {
  const { teams, current } = await workspaces();
  const space = current.space === PERSONAL ? undefined : current.space;
  const initial = await listRemote(space);
  viewOnly = initial.role === "viewer";
  activeKey = `${CLOUD_ACTIVE_KEY}:${current.space}`;
  sync = new CloudSync(space, initial, showSyncState, reloadAfterConflict);
  const switcher = spaceSelect(teams, current.space, () => {
    void (async () => {
      await sync?.flush();
      location.href = location.pathname;
    })();
  });
  switcher.title = current.name;
  $(".files-pane").prepend(Object.assign(document.createElement("div"), { className: "space-bar" }));
  $(".space-bar").append(switcher);
  historyButton.hidden = false;
  if (viewOnly) {
    document.body.dataset.viewOnly = "";
    showSyncState("saved");
    for (const element of document.querySelectorAll<HTMLElement>("[commandfor=new-file-dialog], [commandfor=import-dialog], .reset-examples, .format-button")) element.hidden = true;
  } else {
    for (const element of document.querySelectorAll<HTMLElement>(".share-only")) element.hidden = false;
    $(".reset-examples").textContent = "Add the examples";
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void sync?.flush();
  });
  const names = Object.keys(initial.sources).sort();
  if (names.length > 0) {
    const remembered = readStorage<string>(activeKey, "");
    return { files: { ...initial.sources }, active: names.includes(remembered) ? remembered : names[0]! };
  }
  if (viewOnly) return { files: { "empty.dg": "# This workspace has no diagrams yet.\nflow\n" }, active: "empty.dg" };
  if (space !== undefined) return { files: { "untitled.dg": template("sequence", {}) }, active: "untitled.dg" };
  const local = loadWorkspace();
  const files = local?.files ?? (await loadExamples().catch(() => ({})));
  const count = Object.keys(files).length;
  const copy =
    count > 0 &&
    (await confirmDialog({
      title: "Start your account with these files?",
      message: `Copy the ${count} file${count === 1 ? "" : "s"} from this browser into your account, so they're saved and you can open them anywhere.`,
      action: "Copy files",
    }));
  if (copy) return { files: { ...files }, active: local?.active && local.active in files ? local.active : Object.keys(files).sort()[0]! };
  return { files: { "untitled.dg": template("sequence", {}) }, active: "untitled.dg" };
}

let viewing: { version: number; source: string } | undefined;

function leaveVersion(): void {
  viewing = undefined;
  versionBanner.hidden = true;
  for (const item of versionList.querySelectorAll("[aria-current]")) item.removeAttribute("aria-current");
}

async function viewVersion(id: string, version: Version, button: HTMLButtonElement, latest: boolean): Promise<void> {
  if (latest) {
    leaveVersion();
    button.setAttribute("aria-current", "true");
    void renderNow();
    return;
  }
  try {
    const source = await readVersion(id, version.version);
    viewing = { version: version.version, source };
    for (const item of versionList.querySelectorAll("[aria-current]")) item.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    versionBannerText.textContent = `Previewing version ${version.version} from ${timeAgo(version.createdAt)}`;
    versionBanner.hidden = false;
    void renderNow();
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not load that version", "error");
  }
}

function versionRow(id: string, version: Version, latest: boolean): HTMLLIElement {
  const item = document.createElement("li");
  const button = Object.assign(document.createElement("button"), { type: "button", className: "version-item" });
  button.title = exactTime(version.createdAt);
  const name = Object.assign(document.createElement("span"), { className: "version-name", textContent: `Version ${version.version}` });
  if (latest) name.append(Object.assign(document.createElement("span"), { className: "version-tag", textContent: "Current" }));
  const when = Object.assign(document.createElement("span"), { className: "version-when", textContent: timeAgo(version.createdAt) });
  const size = Object.assign(document.createElement("span"), { className: "version-size", textContent: sizeLabel(version.size) });
  button.append(name, when, size);
  button.addEventListener("click", () => void viewVersion(id, version, button, latest));
  item.append(button);
  return item;
}

async function loadHistory(name: string): Promise<void> {
  if (!sync) return;
  await sync.flush();
  const id = sync.idOf(name);
  if (!id) {
    versionList.replaceChildren(Object.assign(document.createElement("li"), { className: "history-empty", textContent: "This file hasn't been saved yet." }));
    return;
  }
  const versions = await listVersions(id);
  if (name !== workspace.active) return;
  versionList.replaceChildren(...versions.map((version, index) => versionRow(id, version, index === 0)));
}

function setHistoryOpen(open: boolean): void {
  historyPanel.hidden = !open;
  historyButton.setAttribute("aria-expanded", String(open));
  if (open) void loadHistory(workspace.active).catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not load the history", "error"));
  else if (viewing) {
    leaveVersion();
    void renderNow();
  }
}

function restoreVersion(): void {
  if (!viewing || !sync) return;
  const { version, source } = viewing;
  leaveVersion();
  sync.checkpoint(workspace.active);
  replaceActive(source);
  toast(`Restored version ${version}. The text it replaced is kept in the history.`);
  setTimeout(() => void loadHistory(workspace.active), 2500);
}

async function shareActive(on: boolean): Promise<void> {
  if (!sync) return;
  await sync.flush();
  const id = sync.idOf(workspace.active);
  if (!id) {
    toast("Save the diagram first", "error");
    return;
  }
  const { url } = await shareRemote(id, on);
  sync.markShared(workspace.active, on);
  if (on && url) {
    shareDialog(url);
  } else {
    toast("Sharing stopped. The old link no longer works.");
  }
}

function kindOf(source: string): string {
  const header = source.split("\n").find((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const word = header?.trim().split(/\s+/)[0] ?? "";
  return DIAGRAM_KINDS.includes(word) ? word : "";
}

function folderOf(name: string): string {
  return name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
}

function baseName(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}

function fileRow(name: string, nested: boolean): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "file-item";
  item.dataset.name = name;
  if (nested) item.classList.add("file-nested");
  if (name === workspace.active) item.setAttribute("aria-current", "true");
  const open = document.createElement("button");
  open.type = "button";
  open.className = "file-open";
  const icon = document.createElement("span");
  icon.className = "file-icon";
  icon.innerHTML = FILE_ICON;
  const label = Object.assign(document.createElement("span"), { className: "file-label", textContent: baseName(name) });
  open.title = `${name} · ${kindOf(workspace.files[name]!)} · double-click to rename`;
  open.append(icon, label);
  open.addEventListener("click", () => openFile(name));
  open.addEventListener("dblclick", () => startRename(name));
  const more = document.createElement("button");
  more.type = "button";
  more.className = "icon-btn file-more";
  more.title = `More for ${name}`;
  more.innerHTML = MORE_ICON;
  more.append(Object.assign(document.createElement("span"), { className: "visually-hidden", textContent: `More actions for ${name}` }));
  more.addEventListener("click", () => openFileMenu(name, more));
  item.append(open, more);
  return item;
}

function folderRow(folder: string, count: number): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "folder-item";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "folder-toggle";
  const open = !collapsedFolders.has(folder);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.innerHTML = `${CHEVRON_ICON}${FOLDER_ICON}`;
  toggle.append(Object.assign(document.createElement("span"), { className: "folder-name", textContent: folder }), Object.assign(document.createElement("span"), { className: "folder-count", textContent: String(count) }));
  toggle.addEventListener("click", () => {
    if (collapsedFolders.has(folder)) collapsedFolders.delete(folder);
    else collapsedFolders.add(folder);
    writeStorage(COLLAPSED_KEY, [...collapsedFolders]);
    renderFileList();
  });
  item.append(toggle);
  return item;
}

function renderFileList(): void {
  const names = Object.keys(workspace.files).sort();
  const folders = [...new Set(names.map(folderOf).filter((folder) => folder !== ""))].sort();
  const rows: HTMLLIElement[] = [];
  for (const folder of folders) {
    const inside = names.filter((name) => folderOf(name) === folder);
    rows.push(folderRow(folder, inside.length));
    if (!collapsedFolders.has(folder) || inside.includes(workspace.active)) rows.push(...inside.map((name) => fileRow(name, true)));
  }
  rows.push(...names.filter((name) => folderOf(name) === "").map((name) => fileRow(name, false)));
  fileList.replaceChildren(...rows);
  fileSelect.replaceChildren(...names.map((name) => new Option(name, name, false, name === workspace.active)));
  fileName.textContent = workspace.active;
  const kind = kindOf(workspace.files[workspace.active] ?? "");
  kindBadge.textContent = kind ? KINDS[kind as keyof typeof KINDS].name : "";
  document.title = `${workspace.active} · dg`;
}

function openFile(name: string): void {
  if (!(name in workspace.files)) return;
  if (viewing) leaveVersion();
  if (!historyPanel.hidden) void loadHistory(name);
  workspace.active = name;
  saveWorkspace();
  switching = true;
  view.setState(createState(workspace.files[name]!));
  switching = false;
  zoom = "fit";
  renderFileList();
  void renderNow();
}

let menuTarget = "";

function openFileMenu(name: string, anchor: HTMLElement): void {
  menuTarget = name;
  const rect = anchor.getBoundingClientRect();
  fileMenu.style.left = `${Math.max(8, rect.right - 200)}px`;
  fileMenu.style.top = `${rect.bottom + 4}px`;
  fileMenu.showPopover();
}

function startRename(name: string): void {
  if (viewOnly) return;
  const item = fileList.querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`);
  const label = item?.querySelector(".file-label");
  if (!item || !label) return;
  const input = Object.assign(document.createElement("input"), { type: "text", value: name, className: "file-rename" });
  input.setAttribute("aria-label", `New name for ${name}`);
  label.replaceWith(input);
  input.focus();
  input.setSelectionRange(name.lastIndexOf("/") + 1, name.length - 3);
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    if (commit) void renameFile(name, input.value.trim());
    else renderFileList();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("click", (event) => event.stopPropagation());
}

async function renameFile(from: string, raw: string): Promise<void> {
  const to = raw.endsWith(".dg") ? raw : `${raw}.dg`;
  if (raw === "" || to === from) {
    renderFileList();
    return;
  }
  if (!FILE_NAME.test(to) || to.split("/").some((part) => part.startsWith("."))) {
    toast("Use letters, digits, dot, dash or underscore, with / between folders, like billing/invoice.dg", "error");
    renderFileList();
    return;
  }
  if (to in workspace.files) {
    toast(`${to} already exists`, "error");
    renderFileList();
    return;
  }
  try {
    let updated: string[];
    if (sync) {
      const result = await sync.rename(from, to);
      workspace.files = result.files;
      updated = result.updated;
    } else {
      const moved = moveFile(workspace.files, from, to);
      workspace.files = moved.files;
      updated = moved.changed.filter((name) => name !== to);
    }
    if (workspace.active === from) workspace.active = to;
    saveWorkspace();
    openFile(workspace.active);
    const others = updated.filter((name) => name !== to).length;
    toast(`Renamed to ${to}${others ? `; updated the use line in ${others} other file${others === 1 ? "" : "s"}` : ""}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not rename", "error");
    renderFileList();
  }
}

function duplicateFile(name: string): void {
  const copy = copyName(name, new Set(Object.keys(workspace.files)));
  workspace.files[copy] = workspace.files[name] ?? "";
  saveWorkspace();
  openFile(copy);
  toast(`Made ${copy}`);
}

async function deleteFile(name: string): Promise<void> {
  if (Object.keys(workspace.files).length === 1) {
    toast("Keep at least one file", "error");
    return;
  }
  const sure = await confirmDialog({ title: `Delete ${name}?`, message: "The file is removed from this browser. This can't be undone.", action: "Delete", danger: true });
  if (!sure) return;
  delete workspace.files[name];
  if (workspace.active === name) workspace.active = Object.keys(workspace.files).sort()[0]!;
  saveWorkspace();
  openFile(workspace.active);
}

function previewTheme(): DiagramTheme {
  const choice = previewThemeSelect.value;
  if (choice === "light" || choice === "dark") return choice;
  return renderedScheme();
}

function setStatus(state: "idle" | "busy" | "ok" | "error", text: string): void {
  statusDot.dataset.state = state;
  statusText.textContent = text;
}

function scheduleRender(): void {
  clearTimeout(renderTimer);
  setStatus("busy", "Rendering…");
  renderTimer = setTimeout(() => void renderNow(), RENDER_DELAY_MS);
}

async function renderNow(): Promise<void> {
  clearTimeout(renderTimer);
  inflight?.abort();
  const controller = new AbortController();
  inflight = controller;
  const entry = workspace.active;
  const started = performance.now();
  try {
    const shown = viewing;
    const files = shown ? { ...workspace.files, [entry]: shown.source } : workspace.files;
    const result = await renderDiagram(files, entry, previewTheme(), controller.signal);
    if (controller.signal.aborted || entry !== workspace.active) return;
    if (!shown) showDiagnostics(result.diagnostics);
    renderFileList();
    updateResetPins();
    if (result.svg && result.width && result.height) {
      if (canvas.dragging()) return;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = svgUrl(result.svg);
      image.src = imageUrl;
      image.alt = `${result.kind} diagram${result.title ? `: ${result.title}` : ""}`;
      lastGood = result.title === undefined ? { width: result.width, height: result.height } : { width: result.width, height: result.height, title: result.title };
      previewPane.removeAttribute("data-stale");
      empty.hidden = true;
      applyZoom();
      canvas.show(shown ? { ...result, handles: [] } : result);
      if (!shown) showLayoutNotes(result.diagnostics.length, result.notes ?? []);
      const elapsed = Math.round(performance.now() - started);
      const warnings = result.diagnostics.length;
      setStatus("ok", `Rendered in ${elapsed} ms · ${result.width} × ${result.height}${warnings ? ` · ${warnings} warning${warnings > 1 ? "s" : ""}` : ""}`);
    } else {
      previewPane.toggleAttribute("data-stale", Boolean(lastGood));
      empty.hidden = Boolean(lastGood);
      const errors = result.diagnostics.filter((item) => item.severity === "error").length;
      setStatus("error", `${errors} error${errors === 1 ? "" : "s"}${lastGood ? " · showing the last good render" : ""}`);
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    setStatus("error", error instanceof ApiError ? error.message : "The local render API isn't reachable. Run pnpm dev.");
  }
}

function offsetOf(doc: Text, line: number, column: number): number {
  const target = doc.line(Math.min(Math.max(line, 1), doc.lines));
  return Math.min(target.from + Math.max(column - 1, 0), target.to);
}

function applyFix(item: Diagnostic): void {
  if (!item.fix) return;
  const doc = view.state.doc;
  const from = offsetOf(doc, item.fix.line, item.fix.column);
  const to = offsetOf(doc, item.fix.line, item.fix.endColumn);
  view.dispatch({ changes: { from, to, insert: item.fix.text }, selection: { anchor: from + item.fix.text.length } });
  view.focus();
}

function jumpTo(item: Diagnostic): void {
  const position = offsetOf(view.state.doc, item.line, item.column);
  view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
  view.focus();
}

function showLayoutNotes(diagnostics: number, notes: readonly string[]): void {
  problemsCount.textContent = String(diagnostics + notes.length);
  problemsList.append(
    ...notes.map((note) => {
      const row = document.createElement("li");
      row.className = "problem";
      row.dataset.severity = "note";
      const text = document.createElement("span");
      text.className = "problem-jump";
      text.append(Object.assign(document.createElement("span"), { className: "problem-code", textContent: "Layout" }), Object.assign(document.createElement("span"), { textContent: note }));
      row.append(text);
      return row;
    }),
  );
}

function showDiagnostics(items: Diagnostic[]): void {
  const doc = view.state.doc;
  const editorItems: EditorDiagnostic[] = items.map((item) => {
    const from = offsetOf(doc, item.line, item.column);
    const end = item.fix ? offsetOf(doc, item.fix.line, item.fix.endColumn) : doc.lineAt(from).to;
    const fix = item.fix;
    return {
      from,
      to: Math.max(end, from),
      severity: item.severity,
      message: `${item.code} ${item.message}`,
      actions: fix ? [{ name: `Change to "${fix.text}"`, apply: () => applyFix(item) }] : [],
    };
  });
  view.dispatch(setDiagnostics(view.state, editorItems));
  problemsCount.textContent = String(items.length);
  const ordered = [...items].sort((a, b) => a.line - b.line || a.column - b.column);
  problemsList.replaceChildren(
    ...ordered.map((item) => {
      const row = document.createElement("li");
      row.className = "problem";
      row.dataset.severity = item.severity;
      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "problem-jump";
      const code = Object.assign(document.createElement("span"), { className: "problem-code", textContent: item.code });
      const position = Object.assign(document.createElement("span"), { className: "problem-position", textContent: `${item.line}:${item.column}` });
      const message = Object.assign(document.createElement("span"), { textContent: item.message });
      jump.append(code, position, message);
      jump.addEventListener("click", () => jumpTo(item));
      row.append(jump);
      if (item.fix) {
        const fix = Object.assign(document.createElement("button"), {
          type: "button",
          className: "btn problem-fix",
          textContent: `Use "${item.fix.text}"`,
        });
        fix.addEventListener("click", () => applyFix(item));
        row.append(fix);
      }
      return row;
    }),
  );
}

async function formatActive(): Promise<void> {
  try {
    const result = await formatDiagram(workspace.files, workspace.active);
    if (result.text === undefined) {
      toast("Fix the errors before formatting", "error");
      return;
    }
    if (result.text === view.state.doc.toString()) {
      toast("Already formatted");
      return;
    }
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: result.text } });
    toast("Formatted");
  } catch {
    toast("The local render API isn't reachable", "error");
  }
}

function fitZoom(): number {
  if (!lastGood) return 1;
  const availableWidth = viewport.clientWidth - 64;
  const availableHeight = viewport.clientHeight - 64;
  return Math.min(1.5, availableWidth / lastGood.width, availableHeight / lastGood.height);
}

function applyZoom(): void {
  if (!lastGood) return;
  const scale = zoom === "fit" ? fitZoom() : zoom;
  image.style.width = `${Math.round(lastGood.width * scale)}px`;
  image.style.height = `${Math.round(lastGood.height * scale)}px`;
  zoomLabel.textContent = zoom === "fit" ? "Fit" : `${Math.round(scale * 100)}%`;
  canvas.layout();
}

function stepZoom(direction: 1 | -1): void {
  const current = zoom === "fit" ? fitZoom() : zoom;
  const next =
    direction > 0 ? (ZOOM_STEPS.find((step) => step > current + 0.001) ?? ZOOM_STEPS.at(-1)!) : ([...ZOOM_STEPS].reverse().find((step) => step < current - 0.001) ?? ZOOM_STEPS[0]!);
  zoom = next;
  applyZoom();
}

function stem(): string {
  return workspace.active.replace(/\.dg$/, "").split("/").pop() || "diagram";
}

async function copyForDocs(): Promise<void> {
  const blob = pngDiagram(workspace.files, workspace.active, { theme: "light", docs: true });
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    toast("Copied. Paste it into Google Docs.");
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "Couldn't copy. Try Download PNG instead.", "error");
  }
}

async function exportAs(kind: string): Promise<void> {
  exportMenu.hidePopover();
  const name = stem();
  try {
    if (kind === "docs") return await copyForDocs();
    if (kind === "share" || kind === "unshare") return await shareActive(kind === "share");
    if (kind === "png" || kind === "png-dark") {
      const theme = kind === "png" ? "light" : "dark";
      download(await pngDiagram(workspace.files, workspace.active, { theme, scale: 2 }), `${name}${theme === "dark" ? ".dark" : ""}.png`);
      return;
    }
    if (kind === "jpeg" || kind === "pdf") {
      download(await pngDiagram(workspace.files, workspace.active, { theme: "light", scale: 2, format: kind }), `${name}.${kind === "jpeg" ? "jpg" : "pdf"}`);
      return;
    }
    if (kind === "mermaid" || kind === "mermaid-file") {
      const result = await mermaidExport(workspace.files, workspace.active);
      if (!result.mermaid) {
        toast("Fix the errors in the diagram first", "error");
        return;
      }
      if (kind === "mermaid") await navigator.clipboard.writeText(`\`\`\`mermaid\n${result.mermaid}\`\`\`\n`);
      else download(new Blob([result.mermaid], { type: "text/plain" }), `${name}.mmd`);
      const notes = result.warnings.length;
      toast(`${kind === "mermaid" ? "Mermaid copied" : "Mermaid downloaded"}${notes ? ` (${notes} note${notes === 1 ? "" : "s"}: ${result.warnings[0]})` : ""}`);
      return;
    }
    if (kind === "source") {
      download(new Blob([workspace.files[workspace.active] ?? ""], { type: "text/plain" }), `${name}.dg`);
      return;
    }
    const result = await renderDiagram(workspace.files, workspace.active, "auto", undefined, true, kind !== "copy-svg", true);
    if (!result.svg) {
      toast("Fix the errors in the diagram first", "error");
      return;
    }
    if (kind === "svg") download(new Blob([result.svg], { type: "image/svg+xml" }), `${name}.svg`);
    if (kind === "copy-svg") {
      await navigator.clipboard.writeText(result.svg);
      toast("SVG markup copied");
    }
    if (kind === "markdown") {
      await navigator.clipboard.writeText(`![${result.title ?? name}](diagrams/${name}.svg)\n`);
      toast("Markdown copied. Commit the SVG to diagrams/.");
    }
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "Export failed", "error");
  }
}

function positionMenu(): void {
  const rect = exportButton.getBoundingClientRect();
  exportMenu.style.top = `${rect.bottom + 6}px`;
  exportMenu.style.left = `${Math.max(8, rect.right - exportMenu.offsetWidth)}px`;
}

function setSplit(percent: number): void {
  const clamped = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent));
  workbench.style.setProperty("--left", `${clamped}%`);
  splitter.setAttribute("aria-valuenow", String(Math.round(clamped)));
  writeStorage(SPLIT_KEY, clamped);
  if (zoom === "fit") applyZoom();
}

function initSplitter(): void {
  setSplit(readStorage<number>(SPLIT_KEY, 46));
  splitter.addEventListener("pointerdown", (event) => {
    splitter.setPointerCapture(event.pointerId);
    splitter.dataset.dragging = "";
  });
  splitter.addEventListener("pointermove", (event) => {
    if (!splitter.hasPointerCapture(event.pointerId)) return;
    const files = document.querySelector<HTMLElement>(".files-pane");
    const left = workbench.getBoundingClientRect().left + (files && files.offsetParent ? files.offsetWidth : 0);
    const width = workbench.getBoundingClientRect().right - left;
    setSplit(((event.clientX - left) / width) * 100);
  });
  const stop = (): void => {
    delete splitter.dataset.dragging;
  };
  splitter.addEventListener("pointerup", stop);
  splitter.addEventListener("pointercancel", stop);
  splitter.addEventListener("keydown", (event) => {
    const current = Number(splitter.getAttribute("aria-valuenow"));
    if (event.key === "ArrowLeft") setSplit(current - 4);
    else if (event.key === "ArrowRight") setSplit(current + 4);
    else return;
    event.preventDefault();
  });
}

function initPanning(): void {
  let last: { x: number; y: number } | undefined;
  viewport.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
    last = { x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
    viewport.dataset.panning = "";
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!last) return;
    viewport.scrollLeft -= event.clientX - last.x;
    viewport.scrollTop -= event.clientY - last.y;
    last = { x: event.clientX, y: event.clientY };
  });
  const end = (): void => {
    last = undefined;
    delete viewport.dataset.panning;
  };
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", end);
  viewport.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      stepZoom(event.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );
  viewport.addEventListener("keydown", (event) => {
    if (event.key === "+" || event.key === "=") stepZoom(1);
    else if (event.key === "-") stepZoom(-1);
    else if (event.key === "0") {
      zoom = "fit";
      applyZoom();
    }
  });
  new ResizeObserver(() => {
    if (zoom === "fit") applyZoom();
  }).observe(viewport);
}

async function openDropped(file: File): Promise<void> {
  if (importDialog.open) {
    await loadImportFile(file);
    return;
  }
  const format = importFormatForFile(file.name);
  if (format) {
    await importText(await file.text(), format, file.name.replace(/\.[^.]+$/, ""));
    return;
  }
  if (file.name.endsWith(".dg")) {
    const name = uniqueName(file.name);
    workspace.files[name] = await file.text();
    saveWorkspace();
    openFile(name);
    toast(`Opened ${name}`);
    return;
  }
  const embedded = await readEmbeddedSource(file);
  if (!embedded) {
    toast(`${file.name} has no dg source in it. Only SVG and PNG files exported by dg carry it.`, "error");
    return;
  }
  const clashes = Object.entries(embedded.files).some(([name, text]) => name in workspace.files && workspace.files[name] !== text);
  const folder = clashes ? `${embedded.entry.replace(/\.dg$/, "").split("/").pop()}-from-image/` : "";
  for (const [name, text] of Object.entries(embedded.files)) workspace.files[`${folder}${name}`] = text;
  saveWorkspace();
  openFile(`${folder}${embedded.entry}`);
  toast(`Opened ${folder}${embedded.entry} from ${file.name}`);
}

function initDropToOpen(): void {
  const accepts = (event: DragEvent): boolean => [...(event.dataTransfer?.types ?? [])].includes("Files");
  let depth = 0;
  window.addEventListener("dragenter", (event) => {
    if (!accepts(event)) return;
    depth++;
    document.body.dataset.dropping = "";
  });
  window.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) delete document.body.dataset.dropping;
  });
  window.addEventListener("dragover", (event) => {
    if (accepts(event)) event.preventDefault();
  });
  window.addEventListener("drop", (event) => {
    if (!accepts(event)) return;
    event.preventDefault();
    depth = 0;
    delete document.body.dataset.dropping;
    const file = event.dataTransfer?.files[0];
    if (file) void openDropped(file);
  });
}

function uniqueName(raw: string): string {
  const base = raw.trim().replace(/\.dg$/, "") || "untitled";
  let name = `${base}.dg`;
  for (let counter = 2; name in workspace.files; counter++) name = `${base}-${counter}.dg`;
  return name;
}

function initNewFile(): void {
  newFileDialog.addEventListener("close", () => {
    if (newFileDialog.returnValue !== "create") return;
    const data = new FormData(newFileForm);
    const name = uniqueName(String(data.get("name") ?? ""));
    const kind = String(data.get("kind") ?? "sequence");
    workspace.files[name] = template(kind, workspace.files);
    newFileForm.reset();
    openFile(name);
    toast(`Created ${name}`);
  });
}

async function importText(text: string, format: ImportFormat | undefined, requested: string): Promise<void> {
  try {
    const result = await importDiagram(text, format);
    const name = uniqueName(requested || `imported-${result.kind}`);
    const notes = result.warnings.map((warning) => `# not imported, ${warning}`);
    workspace.files[name] = [...notes, ...(notes.length > 0 ? [""] : []), result.source].join("\n");
    importForm.reset();
    openFile(name);
    toast(result.warnings.length === 0 ? `Imported ${name}` : `Imported ${name} with ${result.warnings.length} note${result.warnings.length === 1 ? "" : "s"}`);
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "Import failed", "error");
  }
}

async function loadImportFile(file: File): Promise<void> {
  const textArea = importForm.elements.namedItem("text") as HTMLTextAreaElement;
  const select = importForm.elements.namedItem("format") as HTMLSelectElement;
  const nameInput = importForm.elements.namedItem("name") as HTMLInputElement;
  textArea.value = await file.text();
  select.value = importFormatForFile(file.name) ?? "";
  if (nameInput.value === "") nameInput.value = file.name.replace(/\.[^.]+$/, "");
}

function initImport(): void {
  const fileInput = importForm.elements.namedItem("file") as HTMLInputElement;
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void loadImportFile(file);
  });
  importDialog.addEventListener("close", () => {
    if (importDialog.returnValue !== "import") return;
    const data = new FormData(importForm);
    const format = String(data.get("format") ?? "");
    void importText(String(data.get("text") ?? ""), format === "" ? undefined : (format as ImportFormat), String(data.get("name") ?? "").trim());
  });
}

async function resetExamples(): Promise<void> {
  if (sync) {
    const examples = await loadExamples();
    const added = Object.keys(examples).filter((name) => !(name in workspace.files));
    for (const name of added) workspace.files[name] = examples[name]!;
    saveWorkspace();
    renderFileList();
    toast(added.length === 0 ? "You already have every example" : `Added ${added.length} example${added.length === 1 ? "" : "s"}`);
    return;
  }
  const sure = await confirmDialog({
    title: "Reset to the examples?",
    message: "Every file is replaced with the built-in examples. Your edits and your own files will be lost.",
    action: "Reset",
    danger: true,
  });
  if (!sure) return;
  workspace = { files: await loadExamples(), active: DEFAULT_FILE };
  saveWorkspace();
  openFile(workspace.active);
}

function takeHandoff(): void {
  try {
    const raw = sessionStorage.getItem(OPEN_IN_EDITOR_KEY);
    if (!raw) return;
    sessionStorage.removeItem(OPEN_IN_EDITOR_KEY);
    const { name, source, extra = {} } = JSON.parse(raw) as { name: string; source: string; extra?: Files };
    for (const [path, text] of Object.entries(extra)) workspace.files[path] ??= text;
    const existing = workspace.files[name];
    const target = existing === undefined || existing === source ? name : uniqueName(name);
    workspace.files[target] = source;
    workspace.active = target;
  } catch {
    return;
  }
}

function takeUrlRequest(): void {
  const params = new URLSearchParams(location.search);
  const file = params.get("file");
  if (file !== null && file in workspace.files) workspace.active = file;
  if (params.has("new")) queueMicrotask(() => $<HTMLDialogElement>("#new-file-dialog").showModal());
  if (params.has("file") || params.has("new")) window.history.replaceState(null, "", location.pathname);
}

async function start(): Promise<void> {
  initThemeToggle();
  void loadPolyfills();
  initSplitter();
  initPanning();
  initDropToOpen();
  resetPins.addEventListener("click", () => {
    replaceActive(clearPins(view.state.doc.toString()));
    toast("Positions reset");
  });
  initNewFile();
  initImport();
  kindSelect.replaceChildren(...Object.values(KINDS).map((spec) => new Option(spec.name, spec.kind, spec.kind === "sequence", spec.kind === "sequence")));
  previewThemeSelect.value = readStorage<string>(PREVIEW_THEME_KEY, "page");
  previewThemeSelect.addEventListener("change", () => {
    writeStorage(PREVIEW_THEME_KEY, previewThemeSelect.value);
    void renderNow();
  });
  onSchemeChange(() => {
    if (previewThemeSelect.value === "page") void renderNow();
  });
  fileSelect.addEventListener("change", () => openFile(fileSelect.value));
  $(".format-button").addEventListener("click", () => void formatActive());
  historyButton.addEventListener("click", () => setHistoryOpen(Boolean(historyPanel.hidden)));
  for (const button of fileMenu.querySelectorAll<HTMLButtonElement>("[data-file-action]")) {
    button.addEventListener("click", () => {
      fileMenu.hidePopover();
      const action = button.dataset.fileAction;
      if (action === "rename") startRename(menuTarget);
      if (action === "duplicate") duplicateFile(menuTarget);
      if (action === "delete") void deleteFile(menuTarget);
    });
  }
  $(".history-close").addEventListener("click", () => setHistoryOpen(false));
  $(".version-back").addEventListener("click", () => {
    leaveVersion();
    void renderNow();
  });
  $(".version-restore").addEventListener("click", () => restoreVersion());
  $(".reset-examples").addEventListener("click", () => void resetExamples());
  $(".copy-docs").addEventListener("click", () => void copyForDocs());
  $(".zoom-in").addEventListener("click", () => stepZoom(1));
  $(".zoom-out").addEventListener("click", () => stepZoom(-1));
  zoomLabel.addEventListener("click", () => {
    zoom = zoom === "fit" ? 1 : "fit";
    applyZoom();
  });
  exportMenu.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "open") positionMenu();
  });
  for (const button of exportMenu.querySelectorAll<HTMLButtonElement>("[data-export]")) {
    button.addEventListener("click", () => void exportAs(button.dataset.export!));
  }

  void initAccount();
  const cloud = await cloudStatus();
  const stored = loadWorkspace();
  if (cloud.user) {
    try {
      workspace = await cloudWorkspace();
    } catch {
      sync = undefined;
      workspace = stored ?? { files: { "untitled.dg": template("sequence", {}) }, active: "untitled.dg" };
      toast("Could not load your diagrams; working in this browser for now", "error");
    }
  } else if (stored) {
    workspace = await retireOldExamples(stored).catch(() => stored);
  } else {
    try {
      workspace = { files: await loadExamples(), active: DEFAULT_FILE };
    } catch {
      workspace = { files: { "untitled.dg": template("sequence", {}) }, active: "untitled.dg" };
      setStatus("error", "The local render API isn't reachable. Run pnpm dev.");
    }
  }
  if (cloud.available && !cloud.user) showSignInNudge();
  takeHandoff();
  takeUrlRequest();
  saveWorkspace();
  openFile(workspace.active);
}

void start();
