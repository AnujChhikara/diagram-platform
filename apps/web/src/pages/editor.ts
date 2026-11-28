import { exportSourceBundle, starterFiles } from "../shared/deps.ts";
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
import { onSchemeChange, renderedScheme } from "../shared/theme.ts";
import { clearPins, readPins } from "@dg/dsl/pins";
import { readColors } from "@dg/dsl/colors";
import { COLOR_SLOTS, applyColors, colorsOf } from "../features/editor/colors.ts";
import { createCanvas } from "./canvas.ts";
import { readEmbeddedSource } from "../shared/embedded.ts";
import { confirmDialog as showConfirmDialog } from "../shared/confirm.ts";
import { copyName, moveFile } from "@dg/core/moves";
import { editSource } from "@dg/core/edit";
import { shareDialog as showShareDialog } from "../shared/share-dialog.ts";
import { CloudSync, listRemote, listVersions, readVersion, shareRemote, type SyncState, type Version } from "../shared/cloud.ts";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { keys } from "../app/keys.ts";
import { EditorLifetime } from "../features/editor/lifetime.ts";
import { PERSONAL, spaceSelect, workspaces } from "../shared/workspace.ts";
import { exactTime, sizeLabel, timeAgo } from "../shared/time.ts";
import { OPEN_IN_EDITOR_KEY, download, loadPolyfills, readStorage, toast, writeStorage } from "../shared/ui.ts";
import type { ExportSnapshot } from "../features/editor/ExportDialog.tsx";
import type { ExportApplyHandler, ExportApplyRequest, ExportApplyResult } from "../features/editor/ExportDialog.tsx";
import { exportFormat, trackEditorOpened, trackExportFailed, trackExportStarted, trackExportSucceeded } from "../shared/journey.ts";

const WORKSPACE_KEY = "dg:workspace";
const CLOUD_ACTIVE_KEY = "dg:cloud-active";
const DEFAULT_FILE = "place-order.dg";
const COLLAPSED_KEY = "dg:collapsed-folders";
const FILE_NAME = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const MORE_ICON =
  '<svg class="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
const CHEVRON_ICON =
  '<svg class="folder-chevron flex-none w-[14px] h-[14px] transition-[rotate] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none [.folder-toggle[aria-expanded=true]_&]:rotate-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const FOLDER_ICON =
  '<svg class="folder-icon flex-none w-[14px] h-[14px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const FILE_ICON =
  '<svg class="w-full h-full" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const RETIRED_EXAMPLES = ["takeover.dg", "admit.dg", "call-path.dg", "eval-turn.dg"];
const RETIRED_MODEL = /^model sai\b/m;
const SPLIT_KEY = "dg:split";
const PREVIEW_THEME_KEY = "dg:preview-theme";
const RENDER_DELAY_MS = 220;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const SPLIT_MIN = 20;
const SPLIT_MAX = 80;

type Workspace = { files: Files; active: string; base?: Files };

const STANDALONE_ARCHITECTURE =
  'architecture "New view"\ndirection right\n\nperson user "User"\nservice api "API"\nstore db "Database"\n\nuser -> api "HTTPS"\napi -> db "SQL"\n';

function template(kind: string, files: Files): string {
  if (kind === "architecture" && !("system.dg" in files)) return STANDALONE_ARCHITECTURE;
  const spec = KINDS[kind as keyof typeof KINDS] ?? KINDS.sequence;
  return `${spec.example}\n`;
}

export type EditorOptions = {
  userId: string | null;
  presetExportEnabled: boolean;
  onPresetExport: (snapshot: Omit<ExportSnapshot, "id">, returnFocus: HTMLElement, applyDirection?: ExportApplyHandler) => void;
  queryClient: QueryClient;
  navigate: (path: string) => void;
  restart: () => void;
};

/** One workbench instance. No DOM or subscriptions are acquired at import time. */
export function mountEditor(root: HTMLElement, options: EditorOptions): { ready: Promise<void>; dispose: () => void } {
  const lifetime = new EditorLifetime();
  const ownedQueries = new Set<QueryKey>();
  const ownedKey = (key: QueryKey): QueryKey => { ownedQueries.add(key); return key; };
  const journalKey = options.userId ? `dg:cloud-draft:${options.userId}:` : WORKSPACE_KEY;
  let draftKey = journalKey;
  // Shared dialogs are appended synchronously; retain ownership through route teardown.
  function ownDialog<T>(open: () => T): T {
    const before = new Set(document.querySelectorAll("dialog"));
    const result = open();
    for (const dialog of document.querySelectorAll("dialog")) {
      if (!before.has(dialog)) lifetime.own(() => { dialog.close(); dialog.remove(); });
    }
    return result;
  }
  const confirmDialog = (settings: Parameters<typeof showConfirmDialog>[0]) => ownDialog(() => showConfirmDialog(settings));
  const shareDialog = (url: string) => ownDialog(() => showShareDialog(url));
  const listen = lifetime.listen.bind(lifetime);
  const later = lifetime.later.bind(lifetime);
  const ignore = (promise: Promise<unknown> | undefined): void => { promise?.catch((error: unknown) => { if (lifetime.active) notify(error instanceof Error ? error.message : "Could not complete the action", "error"); }); };
  const notify = (message: string, kind?: "error") => { if (lifetime.active) toast(message, kind); };
  const $ = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;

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
  const colorsDialog = $<HTMLDialogElement>("#colors-dialog");
  const colorsButton = $<HTMLButtonElement>(".colors-button");

  let sync: CloudSync | undefined;
  let viewOnly = false;
  let clearAllColors = false;
  let activeKey = CLOUD_ACTIVE_KEY;
  let initialized = false;
  let cloudConflict = false;
  let remoteBase: Files | undefined;
  const fileStates = new Map<string, EditorState>();
  let workspace: Workspace = { files: {}, active: "" };
  let lastGood: { width: number; height: number; title?: string } | undefined;
  let imageUrl: string | undefined;
  let zoom: number | "fit" = "fit";
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let inflight: AbortController | undefined;
  let switching = false;
  let draftVersion = 0;

  const handleLayer = $<HTMLElement>(".handle-layer");
  const resetPins = $<HTMLButtonElement>(".reset-pins");

  function currentScale(): number {
    return zoom === "fit" ? fitZoom() : zoom;
  }

  function replaceActive(next: string, userEvent = "move.pin"): void {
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
    view.dispatch({ changes: { from, to: currentEnd, insert: next.slice(from, nextEnd) }, userEvent });
  }

  /** The colours the file sets, shown in the palette dialog. */
  function paintColorsDialog(): void {
    const colors = colorsOf(view.state.doc.toString());
    for (const slot of COLOR_SLOTS) {
      const input = colorsDialog.querySelector<HTMLInputElement>(`[data-color-slot="${slot.slot}"]`);
      if (input === null) continue;
      const set = colors.get(slot.slot);
      input.value = set ?? slot.fallback;
      input.dataset.overridden = set === undefined ? "false" : "true";
      const clear = colorsDialog.querySelector<HTMLButtonElement>(`[data-color-clear="${slot.slot}"]`);
      if (clear !== null) clear.disabled = set === undefined;
    }
  }

  function markColor(input: HTMLInputElement, overridden: boolean): void {
    const slot = input.dataset.colorSlot;
    if (slot === undefined) return;
    input.dataset.overridden = overridden ? "true" : "false";
    const clear = colorsDialog.querySelector<HTMLButtonElement>(`[data-color-clear="${slot}"]`);
    if (clear !== null) clear.disabled = !overridden;
  }

  function applyColorsDialog(): void {
    const source = view.state.doc.toString();
    const changes = new Map<string, string | undefined>();
    if (clearAllColors) {
      for (const slot of readColors(source)) changes.set(slot.slot, undefined);
    } else {
      for (const slot of COLOR_SLOTS) {
        const input = colorsDialog.querySelector<HTMLInputElement>(`[data-color-slot="${slot.slot}"]`);
        if (input === null) continue;
        if (input.dataset.overridden === "true") changes.set(slot.slot, input.value.toLowerCase());
        else changes.set(slot.slot, undefined);
      }
    }
    clearAllColors = false;
    const next = applyColors(source, changes);
    if (next === source) return;
    replaceActive(next);
    notify("Colours updated");
  }

  function initColors(): void {
    listen(colorsButton, "click", () => paintColorsDialog());
    for (const input of colorsDialog.querySelectorAll<HTMLInputElement>("[data-color-slot]")) {
      listen(input, "input", () => markColor(input, true));
    }
    for (const button of colorsDialog.querySelectorAll<HTMLButtonElement>("[data-color-clear]")) {
      listen(button, "click", () => {
        const slot = button.dataset.colorClear;
        const input = slot === undefined ? null : colorsDialog.querySelector<HTMLInputElement>(`[data-color-slot="${slot}"]`);
        if (input === null) return;
        const fallback = COLOR_SLOTS.find((entry) => entry.slot === slot)?.fallback;
        if (fallback !== undefined) input.value = fallback;
        markColor(input, false);
      });
    }
    listen($("[data-colors-clear]"), "click", () => {
      clearAllColors = true;
      for (const input of colorsDialog.querySelectorAll<HTMLInputElement>("[data-color-slot]")) {
        const fallback = COLOR_SLOTS.find((entry) => entry.slot === input.dataset.colorSlot)?.fallback;
        if (fallback !== undefined) input.value = fallback;
        markColor(input, false);
      }
    });
    listen(colorsDialog, "close", () => {
      if (colorsDialog.returnValue !== "apply") return;
      applyColorsDialog();
    });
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
      if (message) notify(message);
    },
    preview: async (next) => {
      try {
        return await lifetime.wait(renderDiagram({ ...workspace.files, [workspace.active]: next }, workspace.active, previewTheme(), lifetime.controller.signal));
      } catch {
      if (!lifetime.active) return;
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
          { key: "Mod-s", preventDefault: true, run: () => (ignore(formatActive()), true) },
          { key: "Mod-Enter", preventDefault: true, run: () => (ignore(renderNow()), true) },
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || switching) return;
          if (viewing) leaveVersion();
          draftVersion += 1;
          workspace.files[workspace.active] = update.state.doc.toString();
          saveWorkspace();
          scheduleRender();
        }),
        EditorState.tabSize.of(2),
        EditorState.readOnly.of(viewOnly || !initialized),
        EditorView.editable.of(!viewOnly && initialized),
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
    const stored = readStorage<Workspace | null>(draftKey, null);
    if (!stored || !stored.files || typeof stored.files !== "object" || Object.keys(stored.files).length === 0 ||
        Object.values(stored.files).some((source) => typeof source !== "string")) return undefined;
    return stored.active in stored.files ? stored : { files: stored.files, active: Object.keys(stored.files)[0]! };
  }

  async function retireOldExamples(stored: Workspace): Promise<Workspace> {
    const retired = RETIRED_EXAMPLES.filter((name) => name in stored.files);
    const oldModel = RETIRED_MODEL.test(stored.files["system.dg"] ?? "");
    if (retired.length === 0 && !oldModel) return stored;
    const examples = await lifetime.wait(loadExamples());
    const files: Files = { ...examples };
    for (const [name, source] of Object.entries(stored.files)) {
      if (RETIRED_EXAMPLES.includes(name) || (name === "system.dg" && oldModel)) continue;
      files[name] = source;
    }
    return { files, active: stored.active in files ? stored.active : DEFAULT_FILE };
  }

  function saveWorkspace(): void {
    if (!lifetime.active || !workspace.active || viewOnly) return;
    writeStorage(draftKey, { ...workspace, ...(remoteBase ? { base: remoteBase } : {}) });
    if (!sync) return;
    writeStorage(activeKey, workspace.active);
    if (!cloudConflict) sync.schedule(workspace.files);
  }

  function showSyncState(state: SyncState, detail?: string): void {
    if (!lifetime.active) return;
    saveState.hidden = false;
    $(".status-bar").toggleAttribute("data-sync-error",state === "error");
    const allowanceLink = root.querySelector<HTMLElement>(".allowance-link");
    if (allowanceLink) allowanceLink.hidden = state !== "error";
    if (state === "error") saveState.setAttribute("role","alert");
    else saveState.removeAttribute("role");
    if (viewOnly) {
      saveState.dataset.state = "local";
      saveState.textContent = "View only";
      return;
    }
    if (state === "error" && options.userId) ignore(options.queryClient.invalidateQueries({ queryKey: keys.private.forUser(options.userId) }));
    if (state === "saved" && sync?.isSaved(workspace.files)) {
      remoteBase = { ...workspace.files };
      try { localStorage.removeItem(draftKey); } catch { /* storage may be unavailable */ }
      ignore(options.queryClient.invalidateQueries({ queryKey: keys.private.forUser(options.userId!) }));
    }
    saveState.dataset.state = state;
    saveState.textContent = state === "saving" ? "Saving…" : state === "saved" ? "Saved" : `Not saved: ${detail ?? "try again"}. Your unsaved text is kept on this device.`;
    saveState.title = saveState.textContent;
  }

  function reloadAfterConflict(): void {
    cloudConflict = true;
    sync?.dispose();
    notify("This diagram changed elsewhere. Your unsaved draft is kept in this browser. Reopen the editor to retry.", "error");
    setStatus("error", "Cloud conflict. Your draft is preserved; saving is paused.");
    showSyncState("error", "Changed elsewhere; your draft is preserved and saving is paused");
  }

  async function cloudWorkspace(): Promise<Workspace> {
    const { teams, current } = await lifetime.wait(options.queryClient.fetchQuery({
      queryKey: ownedKey([...keys.private.teams(options.userId!), "editor-workspace", location.search]),
      queryFn: ({ signal }) => workspaces(AbortSignal.any([signal, lifetime.controller.signal])), staleTime: 0, retry: false,
    }));
    const space = current.space === PERSONAL ? undefined : current.space;
    const initial = await lifetime.wait(options.queryClient.fetchQuery({
      queryKey: ownedKey([...keys.private.diagrams(options.userId!, current.space), "sources"]),
      queryFn: ({ signal }) => listRemote(space, AbortSignal.any([signal, lifetime.controller.signal])), staleTime: 0, retry: false,
    }));
    draftKey = `${journalKey}${current.space}`;
    const draft = loadWorkspace();
    remoteBase = draft?.base ?? { ...initial.sources };
    viewOnly = initial.role === "viewer";
    activeKey = `${CLOUD_ACTIVE_KEY}:${options.userId}:${current.space}`;
    sync = new CloudSync(space, initial, showSyncState, reloadAfterConflict);
    const switcher = spaceSelect(teams, current.space, (nextSpace) => {
      ignore((async () => {
        await lifetime.wait(sync?.flush());
        if (lifetime.active) options.navigate(`/editor${nextSpace ? `?space=${encodeURIComponent(nextSpace)}` : ""}`);
      })());
    }, options.navigate);
    switcher.title = current.name;
    const spaceBar = Object.assign(document.createElement("div"), { className: "space-bar p-[10px_10px_2px]" });
    $(".files-pane").prepend(spaceBar);
    switcher.classList.add("w-full", "h-8", "font-semibold");
    spaceBar.append(switcher);
    historyButton.hidden = false;
    for (const element of root.querySelectorAll<HTMLElement>("[data-local-only]")) element.hidden = true;
    if (viewOnly) {
      root.dataset.viewOnly = "";
      showSyncState("saved");
      for (const element of root.querySelectorAll<HTMLElement>("[data-editor-command=new-file-dialog], [data-editor-command=import-dialog], .reset-examples, .format-button, .colors-button")) element.hidden = true;
    } else {
      for (const element of root.querySelectorAll<HTMLElement>(".share-only")) element.hidden = false;
      $(".reset-examples").textContent = "Browse examples";
    }
    listen(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") ignore(sync?.flush());
    });
    if (draft && !viewOnly) {
      const names = new Set([...Object.keys(remoteBase), ...Object.keys(initial.sources), ...Object.keys(draft.files)]);
      const conflicts = [...names].some((name) => draft.files[name] !== remoteBase![name] && initial.sources[name] !== remoteBase![name] && draft.files[name] !== initial.sources[name]);
      if (conflicts) reloadAfterConflict();
      else {
        // Keep remote changes to files that this draft did not touch.
        for (const name of names) if (draft.files[name] === remoteBase[name]) {
          if (initial.sources[name] === undefined) delete draft.files[name];
          else draft.files[name] = initial.sources[name]!;
        }
        remoteBase = { ...initial.sources };
      }
      if (!(draft.active in draft.files)) draft.active = Object.keys(draft.files)[0] ?? "untitled.dg";
      if (!Object.keys(draft.files).length) draft.files[draft.active] = template("sequence", {});
      return draft;
    }
    const names = Object.keys(initial.sources).sort();
    if (names.length > 0) {
      const remembered = readStorage<string>(activeKey, "");
      return { files: { ...initial.sources }, active: names.includes(remembered) ? remembered : names[0]! };
    }
    if (viewOnly) return { files: { "empty.dg": "# This workspace has no diagrams yet.\nflow\n" }, active: "empty.dg" };
    if (space !== undefined) return { files: { "untitled.dg": template("sequence", {}) }, active: "untitled.dg" };
    const local = readStorage<Workspace | null>(WORKSPACE_KEY, null);
    const files = local?.files ?? starterFiles(await lifetime.wait(loadExamples().catch(() => ({}))));
    const count = Object.keys(files).length;
    const copy =
      count > 0 &&
      (await lifetime.wait(confirmDialog({
        title: "Start your account with these files?",
        message: `Copy the ${count} file${count === 1 ? "" : "s"} from this browser into your account, so they're saved and you can open them anywhere.`,
        action: "Copy files",
      })));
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
      ignore(renderNow());
      return;
    }
    try {
      const source = await lifetime.wait(options.queryClient.fetchQuery({
        queryKey: ownedKey([...keys.private.versions(options.userId!, id), version.version]),
        queryFn: ({ signal }) => readVersion(id, version.version, AbortSignal.any([signal, lifetime.controller.signal])), staleTime: 60_000, retry: false,
      }));
      viewing = { version: version.version, source };
      for (const item of versionList.querySelectorAll("[aria-current]")) item.removeAttribute("aria-current");
      button.setAttribute("aria-current", "true");
      versionBannerText.textContent = `Previewing version ${version.version} from ${timeAgo(version.createdAt)}`;
      versionBanner.hidden = false;
      ignore(renderNow());
    } catch (error) {
      if (!lifetime.active) return;
      notify(error instanceof Error ? error.message : "Could not load that version", "error");
    }
  }

  function versionRow(id: string, version: Version, latest: boolean): HTMLLIElement {
    const item = document.createElement("li");
    const button = Object.assign(document.createElement("button"), { type: "button", className: "version-item grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 w-full p-[8px_10px] border-0 rounded-[var(--radius)] bg-transparent text-[color:var(--text)] font-inherit text-start cursor-pointer hover:bg-[var(--surface-2)] [&[aria-current=true]]:bg-[var(--accent-soft)]" });
    button.title = exactTime(version.createdAt);
    const name = Object.assign(document.createElement("span"), { className: "version-name text-[13.5px] font-[560]", textContent: `Version ${version.version}` });
    if (latest) name.append(Object.assign(document.createElement("span"), { className: "version-tag ms-1.5 px-1.5 py-px rounded-full bg-[var(--teal-soft)] text-[color:var(--teal)] text-[11px] font-semibold", textContent: "Current" }));
    const when = Object.assign(document.createElement("span"), { className: "version-when text-[12.5px] text-[color:var(--text-muted)]", textContent: timeAgo(version.createdAt) });
    const size = Object.assign(document.createElement("span"), { className: "version-size row-span-2 col-start-2 self-center font-[var(--font-mono)] text-[11.5px] text-[color:var(--text-faint)]", textContent: sizeLabel(version.size) });
    button.append(name, when, size);
    listen(button, "click", () => ignore(viewVersion(id, version, button, latest)));
    item.append(button);
    return item;
  }

  async function loadHistory(name: string): Promise<void> {
    if (!sync) return;
    await lifetime.wait(sync.flush());
    const id = sync.idOf(name);
    if (!id) {
      versionList.replaceChildren(Object.assign(document.createElement("li"), { className: "history-empty p-4 text-[color:var(--text-faint)] text-[13px]", textContent: "This file hasn't been saved yet." }));
      return;
    }
    const versions = await lifetime.wait(options.queryClient.fetchQuery({
      queryKey: ownedKey(keys.private.versions(options.userId!, id)),
      queryFn: ({ signal }) => listVersions(id, AbortSignal.any([signal, lifetime.controller.signal])), staleTime: 10_000, retry: false,
    }));
    if (name !== workspace.active) return;
    versionList.replaceChildren(...versions.map((version, index) => versionRow(id, version, index === 0)));
  }

  function setHistoryOpen(open: boolean): void {
    historyPanel.hidden = !open;
    historyButton.setAttribute("aria-expanded", String(open));
    if (open) ignore(loadHistory(workspace.active).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not load the history", "error")));
    else if (viewing) {
      leaveVersion();
      ignore(renderNow());
    }
  }

  function restoreVersion(): void {
    if (viewOnly || !viewing || !sync) return;
    const { version, source } = viewing;
    leaveVersion();
    sync.checkpoint(workspace.active);
    replaceActive(source);
    notify(`Restored version ${version}. The text it replaced is kept in the history.`);
    later(() => ignore(loadHistory(workspace.active)), 2500);
  }

  async function shareActive(on: boolean): Promise<void> {
    if (!sync) return;
    if (cloudConflict) { notify("Saving is paused while this draft conflicts with cloud changes", "error"); return; }
    await lifetime.wait(sync.flush());
    if (!sync.isSaved(workspace.files)) { notify("Save your latest changes before sharing. Your unsaved text is kept on this device.", "error"); return; }
    const id = sync.idOf(workspace.active);
    if (!id) {
      notify("Save the diagram first", "error");
      return;
    }
    const { url } = await lifetime.wait(shareRemote(id, on));
    sync.markShared(workspace.active, on);
    if (on && url) {
      shareDialog(url);
    } else {
      notify("Sharing stopped. The old link no longer works.");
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
    item.className = "file-item flex items-center rounded-[var(--radius)] transition-colors duration-120 [&+&]:mt-px hover:bg-[var(--surface-2)] [&[aria-current=true]]:bg-[var(--surface-3)] group";
    item.dataset.name = name;
    if (nested) item.classList.add("file-nested");
    if (name === workspace.active) item.setAttribute("aria-current", "true");
    const active = name === workspace.active;
    const open = document.createElement("button");
    open.type = "button";
    open.className = active
      ? "file-open flex flex-1 items-center gap-[9px] min-w-0 py-1.5 px-2.5 border-0 bg-transparent text-[color:var(--text)] font-inherit text-[13.5px] text-start cursor-pointer font-[560] " + (nested ? "ps-[26px]" : "")
      : "file-open flex flex-1 items-center gap-[9px] min-w-0 py-1.5 px-2.5 border-0 bg-transparent text-[color:var(--text-muted)] font-inherit text-[13.5px] text-start cursor-pointer " + (nested ? "ps-[26px]" : "");
    const icon = document.createElement("span");
    icon.className = active
      ? "file-icon flex-none grid w-[15px] h-[15px] text-[color:var(--text)] [&_svg]:w-full [&_svg]:h-full"
      : "file-icon flex-none grid w-[15px] h-[15px] text-[color:var(--text-faint)] [&_svg]:w-full [&_svg]:h-full";
    icon.innerHTML = FILE_ICON;
    const label = Object.assign(document.createElement("span"), { className: "file-label overflow-hidden text-ellipsis whitespace-nowrap", textContent: baseName(name) });
    open.title = `${name} · ${kindOf(workspace.files[name]!)} · double-click to rename`;
    open.append(icon, label);
    listen(open, "click", () => openFile(name));
    listen(open, "dblclick", () => startRename(name));
    const more = document.createElement("button");
    more.type = "button";
    const viewOnly = root.dataset.viewOnly !== undefined;
    more.className = viewOnly
      ? "icon-btn file-more flex-none w-[26px] h-[26px] me-1 opacity-0 hidden group-hover:opacity-100 group-focus-within:opacity-100 group-aria-[current=true]:opacity-100"
      : "icon-btn file-more flex-none w-[26px] h-[26px] me-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-aria-[current=true]:opacity-100 " + (active ? "opacity-100" : "");
    more.title = `More for ${name}`;
    more.innerHTML = MORE_ICON;
    more.append(Object.assign(document.createElement("span"), { className: "visually-hidden", textContent: `More actions for ${name}` }));
    listen(more, "click", () => openFileMenu(name, more));
    item.append(open, more);
    return item;
  }

  function folderRow(folder: string, count: number): HTMLLIElement {
    const item = document.createElement("li");
    item.className = "folder-item [&+&]:mt-1 [.file-item+&]:mt-1";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "folder-toggle flex items-center gap-1.5 w-full py-1.5 px-2 border-0 rounded-[var(--radius)] bg-transparent text-[color:var(--text-muted)] font-inherit text-[13px] font-[560] text-start cursor-pointer hover:bg-[var(--surface-2)] hover:text-[color:var(--text)]";
    const open = !collapsedFolders.has(folder);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.innerHTML = `${CHEVRON_ICON}${FOLDER_ICON}`;
    toggle.append(Object.assign(document.createElement("span"), { className: "folder-name overflow-hidden text-ellipsis whitespace-nowrap", textContent: folder }), Object.assign(document.createElement("span"), { className: "folder-count ms-auto text-[color:var(--text-faint)] text-[11.5px] font-normal", textContent: String(count) }));
    listen(toggle, "click", () => {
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
    if (!historyPanel.hidden) ignore(loadHistory(name));
    if (initialized && view.state.doc.toString() === workspace.files[workspace.active]) fileStates.set(workspace.active, view.state);
    if (initialized) draftVersion += 1;
    workspace.active = name;
    saveWorkspace();
    switching = true;
    const remembered = fileStates.get(name);
    view.setState(remembered && remembered.doc.toString() === workspace.files[name] ? remembered : createState(workspace.files[name]!));
    switching = false;
    zoom = "fit";
    renderFileList();
    ignore(renderNow());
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
    const input = Object.assign(document.createElement("input"), { type: "text", value: name, className: "file-rename flex-1 min-w-0 h-6 px-1.5 border border-[var(--accent)] rounded-[var(--radius-sm)] bg-[var(--surface)] text-[color:var(--text)] font-inherit text-[13px]" });
    input.setAttribute("aria-label", `New name for ${name}`);
    label.replaceWith(input);
    input.focus();
    input.setSelectionRange(name.lastIndexOf("/") + 1, name.length - 3);
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      if (commit) ignore(renameFile(name, input.value.trim()));
      else renderFileList();
    };
    listen(input, "keydown", (event) => {
      if (event.key === "Enter") finish(true);
      if (event.key === "Escape") finish(false);
    });
    listen(input, "blur", () => finish(true));
    listen(input, "click", (event) => event.stopPropagation());
  }

  async function renameFile(from: string, raw: string): Promise<void> {
    if (cloudConflict) { notify("Saving is paused while this draft conflicts with cloud changes", "error"); return; }
    const to = raw.endsWith(".dg") ? raw : `${raw}.dg`;
    if (raw === "" || to === from) {
      renderFileList();
      return;
    }
    if (!FILE_NAME.test(to) || to.split("/").some((part) => part.startsWith("."))) {
      notify("Use letters, digits, dot, dash or underscore, with / between folders, like billing/invoice.dg", "error");
      renderFileList();
      return;
    }
    if (to in workspace.files) {
      notify(`${to} already exists`, "error");
      renderFileList();
      return;
    }
    try {
      let updated: string[];
      if (sync) {
        const result = await lifetime.wait(sync.rename(from, to));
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
      notify(`Renamed to ${to}${others ? `; updated the use line in ${others} other file${others === 1 ? "" : "s"}` : ""}`);
    } catch (error) {
      if (!lifetime.active) return;
      notify(error instanceof Error ? error.message : "Could not rename", "error");
      renderFileList();
    }
  }

  function duplicateFile(name: string): void {
    const copy = copyName(name, new Set(Object.keys(workspace.files)));
    workspace.files[copy] = workspace.files[name] ?? "";
    saveWorkspace();
    openFile(copy);
    notify(`Made ${copy}`);
  }

  async function deleteFile(name: string): Promise<void> {
    if (Object.keys(workspace.files).length === 1) {
      notify("Keep at least one file", "error");
      return;
    }
    const sure = await lifetime.wait(confirmDialog({ title: `Delete ${name}?`, message: "The file is removed from this browser. This can't be undone.", action: "Delete", danger: true }));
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
    lifetime.cancel(renderTimer);
    setStatus("busy", "Rendering…");
    renderTimer = later(() => ignore(renderNow()), RENDER_DELAY_MS);
  }

  async function renderNow(): Promise<void> {
    lifetime.cancel(renderTimer);
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;
    const entry = workspace.active;
    const started = performance.now();
    try {
      const shown = viewing;
      const files = shown ? { ...workspace.files, [entry]: shown.source } : workspace.files;
      const result = await lifetime.wait(renderDiagram(files, entry, previewTheme(), controller.signal));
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
      if (!lifetime.active) return;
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
        row.className = "problem flex items-center gap-2 rounded-[var(--radius-sm)] hover:bg-[var(--surface-2)]";
        row.dataset.severity = "note";
        const text = document.createElement("span");
        text.className = "problem-jump flex-1 grid grid-cols-[auto_auto_1fr] gap-2.5 items-baseline py-1.5 px-2 border-0 bg-transparent text-[color:var(--text)] font-inherit text-[13px] text-start";
        text.append(Object.assign(document.createElement("span"), { className: "problem-code font-[var(--font-mono)] text-[12px] font-semibold text-[color:var(--danger)]", textContent: "Layout" }), Object.assign(document.createElement("span"), { textContent: note }));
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
        row.className = "problem flex items-center gap-2 rounded-[var(--radius-sm)] hover:bg-[var(--surface-2)]";
        row.dataset.severity = item.severity;
        const jump = document.createElement("button");
        jump.type = "button";
        jump.className = "problem-jump flex-1 grid grid-cols-[auto_auto_1fr] gap-2.5 items-baseline py-1.5 px-2 border-0 bg-transparent text-[color:var(--text)] font-inherit text-[13px] text-start cursor-pointer";
        const code = Object.assign(document.createElement("span"), { className: `problem-code font-[var(--font-mono)] text-[12px] font-semibold ${item.severity === "warning" ? "text-[color:var(--amber)]" : "text-[color:var(--danger)]"}`, textContent: item.code });
        const position = Object.assign(document.createElement("span"), { className: "problem-position font-[var(--font-mono)] text-[12px] text-[color:var(--text-faint)]", textContent: `${item.line}:${item.column}` });
        const message = Object.assign(document.createElement("span"), { textContent: item.message });
        jump.append(code, position, message);
        listen(jump, "click", () => jumpTo(item));
        row.append(jump);
        if (item.fix) {
          const fix = Object.assign(document.createElement("button"), {
            type: "button",
            className: "btn problem-fix h-7 text-[12.5px] me-1",
            textContent: `Use "${item.fix.text}"`,
          });
          listen(fix, "click", () => applyFix(item));
          row.append(fix);
        }
        return row;
      }),
    );
  }

  async function formatActive(): Promise<void> {
    if (viewOnly || !initialized) return;
    try {
      const result = await lifetime.wait(formatDiagram(workspace.files, workspace.active));
      if (result.text === undefined) {
        notify("Fix the errors before formatting", "error");
        return;
      }
      if (result.text === view.state.doc.toString()) {
        notify("Already formatted");
        return;
      }
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: result.text } });
      notify("Formatted");
    } catch {
      if (!lifetime.active) return;
      notify("The local render API isn't reachable", "error");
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

  async function copyForDocs(): Promise<boolean> {
    try {
      const blob = pngDiagram(workspace.files, workspace.active, { theme: "light", docs: true });
      await lifetime.wait(navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]));
      if (lifetime.active) notify("Copied. Paste it into Google Docs.");
      return true;
    } catch (error) {
      if (!lifetime.active) return false;
      notify(error instanceof ApiError ? error.message : "Couldn't copy. Try Download PNG instead.", "error");
      return false;
    }
  }

  /**
   * Apply one explicitly chosen optimizer direction to the canonical source.
   * Every guard is re-checked at click time; the result is never drawn from a
   * separate optimized scene, and saving stays with the normal editor flow.
   */
  async function applyDirection(request: ExportApplyRequest): Promise<ExportApplyResult> {
    if (!lifetime.active) return { ok: false, message: "This editor has closed." };
    if (!initialized) return { ok: false, message: "The editor is still loading." };
    if (viewOnly) return { ok: false, message: "This workspace is read-only, so the direction cannot be applied." };
    if (viewing) return { ok: false, message: "Return to the current version before applying a direction." };
    if (cloudConflict) return { ok: false, message: "Saving is paused while this draft conflicts with cloud changes." };
    if (options.userId && !sync) return { ok: false, message: "This cloud session is not available for a source change." };
    if (workspace.active !== request.entry) return { ok: false, message: "The active file changed. Run the layout check again." };
    if (draftVersion !== request.revision) return { ok: false, message: "The draft changed since the layout check. Run it again before applying." };
    const current = view.state.doc.toString();
    if (current !== request.source) return { ok: false, message: "The source changed since the layout check. Run it again before applying." };
    for (const [name, source] of Object.entries(request.files)) {
      if (workspace.files[name] !== source) return { ok: false, message: "A source file changed since the layout check. Run it again before applying." };
    }
    let next: string;
    try {
      next = editSource(current, [{ op: "set_direction", direction: request.direction }]);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Could not apply this direction." };
    }
    if (next === current) return { ok: false, message: "The source already has this direction. Run the layout check again." };
    replaceActive(next, "set.direction");
    notify(`Direction set to ${request.direction}. Review the updated diagram; saving follows the editor's save status.`);
    return { ok: true };
  }

  /**
   * One quick export action, resolving to `true` only when a file or clipboard
   * artifact was actually produced. Unsuccessful branches notify in the same
   * words they always did and answer `false`, so the wrapper can tell a real
   * outcome from an initiation without changing any message.
   */
  async function runQuickExport(kind: string): Promise<boolean> {
    const name = stem();
    if (kind === "docs") return await lifetime.wait(copyForDocs());
    if (kind === "png" || kind === "png-dark") {
      const theme = kind === "png" ? "light" : "dark";
      download(await lifetime.wait(pngDiagram(workspace.files, workspace.active, { theme, scale: 2 })), `${name}${theme === "dark" ? ".dark" : ""}.png`);
      return true;
    }
    if (kind === "jpeg" || kind === "pdf") {
      download(await lifetime.wait(pngDiagram(workspace.files, workspace.active, { theme: "light", scale: 2, format: kind })), `${name}.${kind === "jpeg" ? "jpg" : "pdf"}`);
      return true;
    }
    if (kind === "mermaid" || kind === "mermaid-file") {
      const result = await lifetime.wait(mermaidExport(workspace.files, workspace.active));
      if (!result.mermaid) {
        notify("Fix the errors in the diagram first", "error");
        return false;
      }
      if (kind === "mermaid") await lifetime.wait(navigator.clipboard.writeText(`\`\`\`mermaid\n${result.mermaid}\`\`\`\n`));
      else download(new Blob([result.mermaid], { type: "text/plain" }), `${name}.mmd`);
      const notes = result.warnings.length;
      notify(`${kind === "mermaid" ? "Mermaid copied" : "Mermaid downloaded"}${notes ? ` (${notes} note${notes === 1 ? "" : "s"}: ${result.warnings[0]})` : ""}`);
      return true;
    }
    if (kind === "source") {
      download(new Blob([workspace.files[workspace.active] ?? ""], { type: "text/plain" }), `${name}.dg`);
      return true;
    }
    const result = await lifetime.wait(renderDiagram(workspace.files, workspace.active, "auto", undefined, true, kind !== "copy-svg", true));
    if (!result.svg) {
      notify("Fix the errors in the diagram first", "error");
      return false;
    }
    if (kind === "svg") {
      download(new Blob([result.svg], { type: "image/svg+xml" }), `${name}.svg`);
      return true;
    }
    if (kind === "copy-svg") {
      await lifetime.wait(navigator.clipboard.writeText(result.svg));
      notify("SVG markup copied");
      return true;
    }
    if (kind === "markdown") {
      await lifetime.wait(navigator.clipboard.writeText(`![${result.title ?? name}](diagrams/${name}.svg)\n`));
      notify("Markdown copied. Commit the SVG to diagrams/.");
      return true;
    }
    return false;
  }

  async function exportAs(kind: string): Promise<void> {
    exportMenu.hidePopover();
    if (kind === "share" || kind === "unshare") {
      try {
        await lifetime.wait(shareActive(kind === "share"));
      } catch (error) {
        if (!lifetime.active) return;
        notify(error instanceof ApiError ? error.message : "Export failed", "error");
      }
      return;
    }
    const format = exportFormat(kind);
    if (format !== null) trackExportStarted(format);
    try {
      const produced = await lifetime.wait(runQuickExport(kind));
      if (!lifetime.active) return;
      if (format !== null) {
        if (produced) trackExportSucceeded(format);
        else trackExportFailed(format);
      }
    } catch (error) {
      if (!lifetime.active) return;
      if (format !== null) trackExportFailed(format);
      notify(error instanceof ApiError ? error.message : "Export failed", "error");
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
    listen(splitter, "pointerdown", (event) => {
      splitter.setPointerCapture(event.pointerId);
      splitter.dataset.dragging = "";
    });
    listen(splitter, "pointermove", (event) => {
      if (!splitter.hasPointerCapture(event.pointerId)) return;
      const files = root.querySelector<HTMLElement>(".files-pane");
      const left = workbench.getBoundingClientRect().left + (files && files.offsetParent ? files.offsetWidth : 0);
      const width = workbench.getBoundingClientRect().right - left;
      setSplit(((event.clientX - left) / width) * 100);
    });
    const stop = (): void => {
      delete splitter.dataset.dragging;
    };
    listen(splitter, "pointerup", stop);
    listen(splitter, "pointercancel", stop);
    listen(splitter, "keydown", (event) => {
      const current = Number(splitter.getAttribute("aria-valuenow"));
      if (event.key === "ArrowLeft") setSplit(current - 4);
      else if (event.key === "ArrowRight") setSplit(current + 4);
      else return;
      event.preventDefault();
    });
  }

  function initPanning(): void {
    let last: { x: number; y: number } | undefined;
    listen(viewport, "pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
      last = { x: event.clientX, y: event.clientY };
      viewport.setPointerCapture(event.pointerId);
      viewport.dataset.panning = "";
    });
    listen(viewport, "pointermove", (event) => {
      if (!last) return;
      viewport.scrollLeft -= event.clientX - last.x;
      viewport.scrollTop -= event.clientY - last.y;
      last = { x: event.clientX, y: event.clientY };
    });
    const end = (): void => {
      last = undefined;
      delete viewport.dataset.panning;
    };
    listen(viewport, "pointerup", end);
    listen(viewport, "pointercancel", end);
    listen(viewport,
      "wheel",
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        stepZoom(event.deltaY < 0 ? 1 : -1);
      },
      { passive: false },
    );
    listen(viewport, "keydown", (event) => {
      if (event.key === "+" || event.key === "=") stepZoom(1);
      else if (event.key === "-") stepZoom(-1);
      else if (event.key === "0") {
        zoom = "fit";
        applyZoom();
      }
    });
    const observer = new ResizeObserver(() => {
      if (zoom === "fit") applyZoom();
    });
    observer.observe(viewport);
    lifetime.own(() => observer.disconnect());
  }

  async function openDropped(file: File): Promise<void> {
    if (viewOnly || !initialized) return;
    if (importDialog.open) {
      await lifetime.wait(loadImportFile(file));
      return;
    }
    const format = importFormatForFile(file.name);
    if (format) {
      await lifetime.wait(importText(await lifetime.wait(file.text()), format, file.name.replace(/\.[^.]+$/, "")));
      return;
    }
    if (file.name.endsWith(".dg")) {
      const name = uniqueName(file.name);
      workspace.files[name] = await lifetime.wait(file.text());
      saveWorkspace();
      openFile(name);
      notify(`Opened ${name}`);
      return;
    }
    const embedded = await lifetime.wait(readEmbeddedSource(file));
    if (!embedded) {
      notify(`${file.name} has no dg source in it. Only SVG and PNG files exported by dg carry it.`, "error");
      return;
    }
    const clashes = Object.entries(embedded.files).some(([name, text]) => name in workspace.files && workspace.files[name] !== text);
    const folder = clashes ? `${embedded.entry.replace(/\.dg$/, "").split("/").pop()}-from-image/` : "";
    for (const [name, text] of Object.entries(embedded.files)) workspace.files[`${folder}${name}`] = text;
    saveWorkspace();
    openFile(`${folder}${embedded.entry}`);
    notify(`Opened ${folder}${embedded.entry} from ${file.name}`);
  }

  function initDropToOpen(): void {
    const accepts = (event: DragEvent): boolean => [...(event.dataTransfer?.types ?? [])].includes("Files");
    let depth = 0;
    listen(window, "dragenter", (event) => {
      if (!accepts(event)) return;
      depth++;
      root.dataset.dropping = "";
    });
    listen(window, "dragleave", () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) delete root.dataset.dropping;
    });
    listen(window, "dragover", (event) => {
      if (accepts(event)) event.preventDefault();
    });
    listen(window, "drop", (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      depth = 0;
      delete root.dataset.dropping;
      const file = event.dataTransfer?.files[0];
      if (file) ignore(openDropped(file));
    });
  }

  function uniqueName(raw: string): string {
    const base = raw.trim().replace(/\.dg$/, "") || "untitled";
    let name = `${base}.dg`;
    for (let counter = 2; name in workspace.files; counter++) name = `${base}-${counter}.dg`;
    return name;
  }

  function initNewFile(): void {
    listen(newFileDialog, "close", () => {
      if (newFileDialog.returnValue !== "create") return;
      const data = new FormData(newFileForm);
      const name = uniqueName(String(data.get("name") ?? ""));
      const kind = String(data.get("kind") ?? "sequence");
      workspace.files[name] = template(kind, workspace.files);
      newFileForm.reset();
      openFile(name);
      notify(`Created ${name}`);
    });
  }

  async function importText(text: string, format: ImportFormat | undefined, requested: string): Promise<void> {
    try {
      const result = await lifetime.wait(importDiagram(text, format));
      const name = uniqueName(requested || `imported-${result.kind}`);
      const notes = result.warnings.map((warning) => `# not imported, ${warning}`);
      workspace.files[name] = [...notes, ...(notes.length > 0 ? [""] : []), result.source].join("\n");
      importForm.reset();
      openFile(name);
      notify(result.warnings.length === 0 ? `Imported ${name}` : `Imported ${name} with ${result.warnings.length} note${result.warnings.length === 1 ? "" : "s"}`);
    } catch (error) {
      if (!lifetime.active) return;
      notify(error instanceof ApiError ? error.message : "Import failed", "error");
    }
  }

  async function loadImportFile(file: File): Promise<void> {
    const textArea = importForm.elements.namedItem("text") as HTMLTextAreaElement;
    const select = importForm.elements.namedItem("format") as HTMLSelectElement;
    const nameInput = importForm.elements.namedItem("name") as HTMLInputElement;
    textArea.value = await lifetime.wait(file.text());
    select.value = importFormatForFile(file.name) ?? "";
    if (nameInput.value === "") nameInput.value = file.name.replace(/\.[^.]+$/, "");
  }

  function initImport(): void {
    const fileInput = importForm.elements.namedItem("file") as HTMLInputElement;
    listen(fileInput, "change", () => {
      const file = fileInput.files?.[0];
      if (file) ignore(loadImportFile(file));
    });
    listen(importDialog, "close", () => {
      if (importDialog.returnValue !== "import") return;
      const data = new FormData(importForm);
      const format = String(data.get("format") ?? "");
      ignore(importText(String(data.get("text") ?? ""), format === "" ? undefined : (format as ImportFormat), String(data.get("name") ?? "").trim()));
    });
  }

  async function resetExamples(): Promise<void> {
    if (sync) { options.navigate("/docs#usecase"); return; }
    const sure = await lifetime.wait(confirmDialog({
      title: "Reset to the examples?",
      message: "Every file is replaced with the built-in examples. Your edits and your own files will be lost.",
      action: "Reset",
      danger: true,
    }));
    if (!sure) return;
    workspace = { files: await lifetime.wait(loadExamples()), active: DEFAULT_FILE };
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
      if (!lifetime.active) return;
      return;
    }
  }

  function takeUrlRequest(): void {
    const params = new URLSearchParams(location.search);
    const file = params.get("file");
    if (file !== null && file in workspace.files) workspace.active = file;
    if (params.has("new") && !viewOnly) later(() => $<HTMLDialogElement>("#new-file-dialog").showModal(), 0);
    if (params.has("file") || params.has("new")) {
      params.delete("file"); params.delete("new");
      const query = params.toString();
      window.history.replaceState(window.history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
    }
  }

  async function start(): Promise<void> {
    ignore(loadPolyfills());
    initSplitter();
    initPanning();
    initDropToOpen();
    listen(resetPins, "click", () => {
      replaceActive(clearPins(view.state.doc.toString()));
      notify("Positions reset");
    });
    initNewFile();
    initImport();
    initColors();
    previewThemeSelect.value = readStorage<string>(PREVIEW_THEME_KEY, "page");
    listen(previewThemeSelect, "change", () => {
      writeStorage(PREVIEW_THEME_KEY, previewThemeSelect.value);
      ignore(renderNow());
    });
    lifetime.own(onSchemeChange(() => {
      if (previewThemeSelect.value === "page") ignore(renderNow());
    }));
    listen(fileSelect, "change", () => openFile(fileSelect.value));
    listen($(".format-button"), "click", () => ignore(formatActive()));
    listen(historyButton, "click", () => setHistoryOpen(Boolean(historyPanel.hidden)));
    for (const button of fileMenu.querySelectorAll<HTMLButtonElement>("[data-file-action]")) {
      listen(button, "click", () => {
        fileMenu.hidePopover();
        const action = button.dataset.fileAction;
        if (action === "rename") startRename(menuTarget);
        if (action === "duplicate") duplicateFile(menuTarget);
        if (action === "delete") ignore(deleteFile(menuTarget));
      });
    }
    listen($(".history-close"), "click", () => setHistoryOpen(false));
    listen($(".version-back"), "click", () => {
      leaveVersion();
      ignore(renderNow());
    });
    listen($(".version-restore"), "click", () => restoreVersion());
    listen($(".reset-examples"), "click", () => ignore(resetExamples()));
    listen($(".copy-docs"), "click", () => ignore(exportAs("docs")));
    listen($(".zoom-in"), "click", () => stepZoom(1));
    listen($(".zoom-out"), "click", () => stepZoom(-1));
    listen(zoomLabel, "click", () => {
      zoom = zoom === "fit" ? 1 : "fit";
      applyZoom();
    });
    listen(exportMenu, "toggle", (event) => {
      if ((event as ToggleEvent).newState === "open") positionMenu();
    });
    for (const button of exportMenu.querySelectorAll<HTMLButtonElement>("[data-export]")) {
      listen(button, "click", () => {
        if (button.dataset.export === "preset") {
          exportMenu.hidePopover();
          if (!options.presetExportEnabled) return;
          const files = Object.freeze({ ...workspace.files });
          const entry = workspace.active;
          ignore(exportSourceBundle(files, entry).then((bundled) => {
            if (!lifetime.active) return;
            const apply = !viewOnly && !viewing && !cloudConflict ? applyDirection : undefined;
            options.onPresetExport({
              files: bundled.files,
              entry: bundled.entry,
              diagnostics: bundled.diagnostics,
              valid: bundled.valid,
              revision: draftVersion,
            }, exportButton, apply);
          }));
          return;
        }
        ignore(exportAs(button.dataset.export!));
      });
    }

    if (options.userId) {
      workspace = await lifetime.wait(cloudWorkspace());
    } else {
      const stored = loadWorkspace();
      if (stored) workspace = await lifetime.wait(retireOldExamples(stored));
      else workspace = { files: await lifetime.wait(loadExamples()), active: DEFAULT_FILE };
    }
    if (!viewOnly) takeHandoff();
    initialized = true;
    takeUrlRequest();
    saveWorkspace();
    openFile(workspace.active);
    trackEditorOpened();
  }

  const ready = start().catch((error: unknown) => {
    if (!lifetime.active) return;
    setStatus("error", error instanceof Error ? error.message : "Could not load this workspace");
    root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button, select").forEach((control) => { control.disabled = true; });
    const retry = $<HTMLButtonElement>(".editor-retry");
    retry.disabled = false;
    retry.hidden = false;
  });
  return {
    ready,
    dispose() {
      if (!lifetime.active) return;
      // The journal is written synchronously on each edit; never flush under a new account.
      // Query cancellation reverts the shared query synchronously. Clear its in-flight
      // promise before a StrictMode replay or immediate navigation reuses the key.
      for (const queryKey of ownedQueries) ignore(options.queryClient.cancelQueries({ queryKey, exact: true }));
      ownedQueries.clear();
      lifetime.dispose();
      sync?.dispose();
      inflight?.abort();
      canvas.dispose();
      view.destroy();
      fileStates.clear();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      root.querySelectorAll("dialog").forEach((dialog) => dialog.close());
      delete root.dataset.dropping;
      delete root.dataset.viewOnly;
    },
  };
}
