import { exportSourceBundle } from "../shared/deps.ts";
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
import { EditorLifetime } from "../features/editor/lifetime.ts";
import { OPEN_IN_EDITOR_KEY, download, loadPolyfills, readStorage, toast, writeStorage } from "../shared/ui.ts";
import type { ExportApplyHandler, ExportApplyRequest, ExportApplyResult, ExportSnapshot } from "../features/editor/ExportDialog.tsx";

const WORKSPACE_KEY = "dg:workspace";
const DEFAULT_FILE = "place-order.dg";
const COLLAPSED_KEY = "dg:collapsed-folders";
const SPLIT_KEY = "dg:split";
const PREVIEW_THEME_KEY = "dg:preview-theme";
const FALLBACK_DB = "dg-local-storage";
const FALLBACK_STORE = "workspace";
const FILE_NAME = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const MORE_ICON =
  '<svg class="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
const CHEVRON_ICON =
  '<svg class="folder-chevron flex-none w-[14px] h-[14px] transition-[rotate] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none [.folder-toggle[aria-expanded=true]_&]:rotate-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const FOLDER_ICON =
  '<svg class="folder-icon flex-none w-[14px] h-[14px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const FILE_ICON =
  '<svg class="w-full h-full" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const RENDER_DELAY_MS = 220;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const SPLIT_MIN = 20;
const SPLIT_MAX = 80;

type Workspace = { files: Files; active: string };

type SaveView =
  | { state: "saved"; text: string }
  | { state: "fallback"; text: string; retry?: boolean }
  | { state: "error"; text: string; retry?: boolean; replace?: boolean; rawBackup?: boolean };

const STANDALONE_ARCHITECTURE =
  'architecture "New view"\ndirection right\n\nperson user "User"\nservice api "API"\nstore db "Database"\n\nuser -> api "HTTPS"\napi -> db "SQL"\n';

function template(kind: string, files: Files): string {
  if (kind === "architecture" && !("system.dg" in files)) return STANDALONE_ARCHITECTURE;
  const spec = KINDS[kind as keyof typeof KINDS] ?? KINDS.sequence;
  return `${spec.example}\n`;
}

function serializeWorkspace(workspace: Workspace): string {
  return JSON.stringify({ files: workspace.files, active: workspace.active });
}

function parseWorkspace(value: unknown): Workspace | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const candidate = value as { files?: unknown; active?: unknown };
  if (typeof candidate.files !== "object" || candidate.files === null || Array.isArray(candidate.files)) return undefined;
  const entries = Object.entries(candidate.files);
  if (entries.length === 0 || entries.some(([, source]) => typeof source !== "string")) return undefined;
  const files: Files = Object.fromEntries(entries) as Files;
  const active = typeof candidate.active === "string" && Object.hasOwn(files, candidate.active) ? candidate.active : Object.keys(files)[0]!;
  return { files, active };
}

function isQuotaError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED" || error.code === 22 || error.code === 1014;
  }
  return error instanceof Error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
}

function openFallbackDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(FALLBACK_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FALLBACK_STORE)) db.createObjectStore(FALLBACK_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

async function readFallbackWorkspace(): Promise<Workspace | undefined> {
  let db: IDBDatabase | undefined;
  try {
    db = await openFallbackDb();
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(FALLBACK_STORE, "readonly");
      const request = tx.objectStore(FALLBACK_STORE).get(WORKSPACE_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB read failed"));
    });
    return parseWorkspace(value);
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}

async function writeFallbackWorkspace(snapshot: Workspace): Promise<boolean> {
  let db: IDBDatabase | undefined;
  try {
    db = await openFallbackDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(FALLBACK_STORE, "readwrite");
      tx.objectStore(FALLBACK_STORE).put(snapshot, WORKSPACE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

async function clearFallbackWorkspace(): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await openFallbackDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(FALLBACK_STORE, "readwrite");
      tx.objectStore(FALLBACK_STORE).delete(WORKSPACE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete aborted"));
    });
  } catch {
    return;
  } finally {
    db?.close();
  }
}

export type EditorOptions = {
  onPresetExport: (snapshot: Omit<ExportSnapshot, "id">, returnFocus: HTMLElement, applyDirection?: ExportApplyHandler) => void;
};

/** One local workbench instance. No DOM or subscriptions are acquired at import time. */
export function mountEditor(root: HTMLElement, options: EditorOptions): { ready: Promise<void>; dispose: () => void } {
  const lifetime = new EditorLifetime();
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
  const listen = lifetime.listen.bind(lifetime);
  const later = lifetime.later.bind(lifetime);
  const ignore = (promise: Promise<unknown> | undefined): void => {
    promise?.catch((error: unknown) => {
      if (lifetime.active) notify(error instanceof Error ? error.message : "Could not complete the action", "error");
    });
  };
  const notify = (message: string, kind?: "error") => {
    if (lifetime.active) toast(message, kind);
  };
  const $ = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;

  const fileList = $<HTMLUListElement>(".file-list");
  const fileSelect = $<HTMLSelectElement>(".file-select");
  const fileName = $<HTMLElement>(".file-name");
  const kindBadge = $<HTMLElement>(".kind-badge");
  const statusBar = $<HTMLElement>(".status-bar");
  const saveState = $<HTMLElement>(".save-state");
  const saveBackupButton = $<HTMLButtonElement>(".save-backup");
  const saveRawBackupButton = $<HTMLButtonElement>(".save-raw-backup");
  const saveReplaceButton = $<HTMLButtonElement>(".save-replace-storage");
  const saveRestoreButton = $<HTMLButtonElement>(".save-restore-fallback");
  const saveRetryButton = $<HTMLButtonElement>(".save-retry");
  const fileMenu = $<HTMLElement>("#file-menu");
  const collapsedFolders = new Set<string>(readStorage<string[]>(COLLAPSED_KEY, []));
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

  let clearAllColors = false;
  let initialized = false;
  let protectedRaw = false;
  let protectedRawValue: string | undefined;
  let fallbackCandidate: Workspace | undefined;
  let lastWrittenRaw: string | null = null;
  let editedWhileUnsaved = false;
  let fallbackSeq = 0;
  let otherTabWarned = false;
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

  function renderSaveStatus(view: SaveView): void {
    if (!lifetime.active) return;
    const isError = view.state === "error";
    const isFallback = view.state === "fallback";
    statusBar.toggleAttribute("data-save-error", isError || isFallback);
    saveState.hidden = false;
    saveState.dataset.state = view.state;
    saveState.textContent = view.text;
    saveState.title = view.text;
    if (isError) saveState.setAttribute("role", "alert");
    else if (isFallback) saveState.setAttribute("role", "status");
    else saveState.removeAttribute("role");
    saveBackupButton.hidden = !(isError || isFallback);
    saveRawBackupButton.hidden = !(isError && view.rawBackup);
    saveReplaceButton.hidden = !(isError && view.replace);
    saveRestoreButton.hidden = fallbackCandidate === undefined;
    saveRetryButton.hidden = !((isError || isFallback) && view.retry);
  }

  function replaceActive(next: string, userEvent = "move.pin"): void {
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
          draftVersion += 1;
          workspace.files[workspace.active] = update.state.doc.toString();
          saveWorkspace(true);
          scheduleRender();
        }),
        EditorState.tabSize.of(2),
        EditorState.readOnly.of(!initialized),
        EditorView.editable.of(initialized),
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

  function readLocalWorkspace():
    | { kind: "empty" }
    | { kind: "valid"; raw: string; workspace: Workspace }
    | { kind: "corrupt"; raw: string }
    | { kind: "blocked" } {
    let raw: string | null;
    try {
      raw = localStorage.getItem(WORKSPACE_KEY);
    } catch {
      return { kind: "blocked" };
    }
    if (raw === null) return { kind: "empty" };
    try {
      const parsed = parseWorkspace(JSON.parse(raw));
      return parsed ? { kind: "valid", raw, workspace: parsed } : { kind: "corrupt", raw };
    } catch {
      return { kind: "corrupt", raw };
    }
  }

  function persistFallback(snapshot: Workspace, reason: "quota" | "blocked" | "unreadable", immediateText: string, savedText: string): void {
    const seq = ++fallbackSeq;
    renderSaveStatus({ state: "error", text: immediateText, retry: reason !== "unreadable", replace: reason === "unreadable", rawBackup: reason === "unreadable" });
    void writeFallbackWorkspace(snapshot).then((stored) => {
      if (!lifetime.active || seq !== fallbackSeq) return;
      if (stored) {
        editedWhileUnsaved = false;
        if (reason === "unreadable") {
          renderSaveStatus({ state: "error", text: savedText, replace: true, rawBackup: true });
        } else {
          renderSaveStatus({ state: "fallback", text: savedText, retry: true });
        }
      }
    });
  }

  function pauseForExternalChange(): void {
    ++fallbackSeq;
    const text = "Another tab changed this workspace. Download a backup, then reload.";
    if (!otherTabWarned) notify(text, "error");
    otherTabWarned = true;
    renderSaveStatus({ state: "error", text });
  }

  function saveWorkspace(mutated = false): boolean {
    if (!lifetime.active || !workspace.active) return false;
    const snapshot: Workspace = { files: { ...workspace.files }, active: workspace.active };
    if (protectedRaw) {
      if (mutated) {
        editedWhileUnsaved = true;
        persistFallback(
          snapshot,
          "unreadable",
          "Not saved: existing local data could not be read and was kept untouched. Download a backup to keep these edits.",
          "Kept in backup storage — unreadable saved data was left untouched.",
        );
      } else {
        renderSaveStatus({
          state: "error",
          text: "Existing saved data could not be read and was kept untouched.",
          replace: true,
          rawBackup: true,
        });
      }
      return false;
    }

    const serialized = serializeWorkspace(snapshot);
    try {
      // A storage event may still be queued. Compare with the exact version we
      // opened or last saved, including deletion by another tab. Do not touch
      // the shared IndexedDB backup on conflict either.
      if (otherTabWarned || localStorage.getItem(WORKSPACE_KEY) !== lastWrittenRaw) {
        if (mutated) editedWhileUnsaved = true;
        pauseForExternalChange();
        return false;
      }
      localStorage.setItem(WORKSPACE_KEY, serialized);
      fallbackSeq += 1;
      lastWrittenRaw = serialized;
      fallbackCandidate = undefined;
      editedWhileUnsaved = false;
      otherTabWarned = false;
      void clearFallbackWorkspace();
      renderSaveStatus({ state: "saved", text: "Saved on device" });
      return true;
    } catch (error) {
      const quota = isQuotaError(error);
      if (mutated) editedWhileUnsaved = true;
      const reason = quota ? "quota" : "blocked";
      persistFallback(
        snapshot,
        reason,
        quota
          ? "Not saved on device: browser storage is full. Keep this tab open or download a backup."
          : "Not saved on device: browser storage is unavailable. Keep this tab open or download a backup.",
        quota
          ? "Saved in backup storage (browser storage full). Download a backup to keep a copy."
          : "Saved in backup storage (browser storage unavailable). Download a backup to keep a copy.",
      );
      return false;
    }
  }

  function downloadBackup(): void {
    download(new Blob([JSON.stringify({ files: workspace.files, active: workspace.active }, null, 2)], { type: "application/json" }), "dg-workspace-backup.json");
    notify("Backup downloaded");
  }

  function downloadRawBackup(): void {
    if (protectedRawValue === undefined) return;
    download(new Blob([protectedRawValue], { type: "text/plain" }), "dg-workspace-raw-backup.txt");
    notify("Raw backup downloaded");
  }

  async function replaceProtectedStorage(): Promise<void> {
    if (!protectedRaw) return;
    const sure = await lifetime.wait(confirmDialog({
      title: "Replace unreadable saved data?",
      message: "Your current files will overwrite the unreadable data stored under dg:workspace on this device. Download the raw backup first if you want to keep it.",
      action: "Replace saved data",
      danger: true,
    }));
    if (!sure) return;
    protectedRaw = false;
    protectedRawValue = undefined;
    if (saveWorkspace(true)) notify("Saved on device");
  }

  async function restoreFallback(): Promise<void> {
    if (!fallbackCandidate) return;
    const candidate = fallbackCandidate;
    const sure = await lifetime.wait(confirmDialog({
      title: "Restore backup?",
      message: "Replace the files currently open with the backup saved when browser storage was full or unavailable?",
      action: "Restore backup",
    }));
    if (!sure) return;
    fallbackCandidate = undefined;
    workspace = { files: { ...candidate.files }, active: candidate.active };
    fileStates.clear();
    saveWorkspace(true);
    openFile(workspace.active, { persist: false });
    notify("Restored backup");
  }

  function retrySave(): void {
    if (saveWorkspace(editedWhileUnsaved)) notify("Saved on device");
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
    more.className = "icon-btn file-more flex-none w-[26px] h-[26px] me-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-aria-[current=true]:opacity-100 " + (active ? "opacity-100" : "");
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
    toggle.append(
      Object.assign(document.createElement("span"), { className: "folder-name overflow-hidden text-ellipsis whitespace-nowrap", textContent: folder }),
      Object.assign(document.createElement("span"), { className: "folder-count ms-auto text-[color:var(--text-faint)] text-[11.5px] font-normal", textContent: String(count) }),
    );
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

  function openFile(name: string, options: { persist?: boolean } = {}): void {
    if (!(name in workspace.files)) return;
    if (initialized && view.state.doc.toString() === workspace.files[workspace.active]) fileStates.set(workspace.active, view.state);
    if (initialized && name !== workspace.active) draftVersion += 1;
    workspace.active = name;
    if (options.persist !== false) saveWorkspace(false);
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
    const item = fileList.querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`);
    const label = item?.querySelector(".file-label");
    if (!item || !label) return;
    const input = Object.assign(document.createElement("input"), {
      type: "text",
      value: name,
      className: "file-rename flex-1 min-w-0 h-6 px-1.5 border border-[var(--accent)] rounded-[var(--radius-sm)] bg-[var(--surface)] text-[color:var(--text)] font-inherit text-[13px]",
    });
    input.setAttribute("aria-label", `New name for ${name}`);
    label.replaceWith(input);
    input.focus();
    input.setSelectionRange(name.lastIndexOf("/") + 1, name.length - 3);
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      if (commit) renameFile(name, input.value.trim());
      else renderFileList();
    };
    listen(input, "keydown", (event) => {
      if (event.key === "Enter") finish(true);
      if (event.key === "Escape") finish(false);
    });
    listen(input, "blur", () => finish(true));
    listen(input, "click", (event) => event.stopPropagation());
  }

  function renameFile(from: string, raw: string): void {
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
      const moved = moveFile(workspace.files, from, to);
      workspace.files = moved.files;
      const updated = moved.changed.filter((name) => name !== to);
      fileStates.delete(from);
      if (workspace.active === from) workspace.active = to;
      saveWorkspace(true);
      openFile(workspace.active, { persist: false });
      const others = updated.length;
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
    workspace.active = copy;
    saveWorkspace(true);
    openFile(copy, { persist: false });
    notify(`Made ${copy}`);
  }

  async function deleteFile(name: string): Promise<void> {
    if (Object.keys(workspace.files).length === 1) {
      notify("Keep at least one file", "error");
      return;
    }
    const sure = await lifetime.wait(confirmDialog({
      title: `Delete ${name}?`,
      message: "The file is removed from this browser. This can't be undone.",
      action: "Delete",
      danger: true,
    }));
    if (!sure) return;
    delete workspace.files[name];
    fileStates.delete(name);
    if (workspace.active === name) workspace.active = Object.keys(workspace.files).sort()[0]!;
    saveWorkspace(true);
    openFile(workspace.active, { persist: false });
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
      const result = await lifetime.wait(renderDiagram(workspace.files, entry, previewTheme(), controller.signal));
      if (controller.signal.aborted || entry !== workspace.active) return;
      showDiagnostics(result.diagnostics);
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
        canvas.show(result);
        showLayoutNotes(result.diagnostics.length, result.notes ?? []);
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
      if (!lifetime.active || controller.signal.aborted) return;
      setStatus("error", error instanceof Error ? error.message : "Could not render this diagram.");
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
        text.append(
          Object.assign(document.createElement("span"), { className: "problem-code font-[var(--font-mono)] text-[12px] font-semibold text-[color:var(--danger)]", textContent: "Layout" }),
          Object.assign(document.createElement("span"), { textContent: note }),
        );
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
        const code = Object.assign(document.createElement("span"), {
          className: `problem-code font-[var(--font-mono)] text-[12px] font-semibold ${item.severity === "warning" ? "text-[color:var(--amber)]" : "text-[color:var(--danger)]"}`,
          textContent: item.code,
        });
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
    if (!initialized) return;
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
    } catch (error) {
      if (!lifetime.active) return;
      notify(error instanceof Error ? error.message : "Could not format this diagram", "error");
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
   * Every guard is re-checked at click time; saving stays with the local editor flow.
   */
  async function applyDirection(request: ExportApplyRequest): Promise<ExportApplyResult> {
    if (!lifetime.active) return { ok: false, message: "This editor has closed." };
    if (!initialized) return { ok: false, message: "The editor is still loading." };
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
    notify(`Direction set to ${request.direction}. Review the updated diagram; saving follows the on-device status.`);
    return { ok: true };
  }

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
    try {
      await lifetime.wait(runQuickExport(kind));
    } catch (error) {
      if (!lifetime.active) return;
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
    listen(
      viewport,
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
    if (!initialized) return;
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
      workspace.active = name;
      saveWorkspace(true);
      openFile(name, { persist: false });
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
    const target = `${folder}${embedded.entry}`;
    workspace.active = target;
    saveWorkspace(true);
    openFile(target, { persist: false });
    notify(`Opened ${target} from ${file.name}`);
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
      workspace.active = name;
      newFileForm.reset();
      saveWorkspace(true);
      openFile(name, { persist: false });
      notify(`Created ${name}`);
    });
  }

  async function importText(text: string, format: ImportFormat | undefined, requested: string): Promise<void> {
    try {
      const result = await lifetime.wait(importDiagram(text, format));
      const name = uniqueName(requested || `imported-${result.kind}`);
      const notes = result.warnings.map((warning) => `# not imported, ${warning}`);
      workspace.files[name] = [...notes, ...(notes.length > 0 ? [""] : []), result.source].join("\n");
      workspace.active = name;
      importForm.reset();
      saveWorkspace(true);
      openFile(name, { persist: false });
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
    const sure = await lifetime.wait(confirmDialog({
      title: "Reset to the examples?",
      message: "Every file is replaced with the built-in examples. Your edits and your own files will be lost.",
      action: "Reset",
      danger: true,
    }));
    if (!sure) return;
    const files = await lifetime.wait(loadExamples());
    const active = DEFAULT_FILE in files ? DEFAULT_FILE : (Object.keys(files).sort()[0] ?? DEFAULT_FILE);
    workspace = { files, active };
    fileStates.clear();
    saveWorkspace(true);
    openFile(workspace.active, { persist: false });
  }

  function takeHandoff(): boolean {
    try {
      const raw = sessionStorage.getItem(OPEN_IN_EDITOR_KEY);
      if (!raw) return false;
      sessionStorage.removeItem(OPEN_IN_EDITOR_KEY);
      const parsed = JSON.parse(raw) as { name?: unknown; source?: unknown; extra?: unknown };
      if (typeof parsed.name !== "string" || typeof parsed.source !== "string") return false;
      if (typeof parsed.extra === "object" && parsed.extra !== null && !Array.isArray(parsed.extra)) {
        for (const [path, text] of Object.entries(parsed.extra)) {
          if (typeof text === "string") workspace.files[path] ??= text;
        }
      }
      const existing = workspace.files[parsed.name];
      const target = existing === undefined || existing === parsed.source ? parsed.name : uniqueName(parsed.name);
      workspace.files[target] = parsed.source;
      workspace.active = target;
      return true;
    } catch {
      return false;
    }
  }

  function takeUrlRequest(): boolean {
    const params = new URLSearchParams(location.search);
    const file = params.get("file");
    let changed = false;
    if (file !== null && file in workspace.files && workspace.active !== file) {
      workspace.active = file;
      changed = true;
    }
    if (params.has("new")) later(() => $<HTMLDialogElement>("#new-file-dialog").showModal(), 0);
    if (params.has("file") || params.has("new")) {
      params.delete("file");
      params.delete("new");
      const query = params.toString();
      window.history.replaceState(window.history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
    }
    return changed;
  }

  async function loadDefaultWorkspace(): Promise<Workspace> {
    const files = await lifetime.wait(loadExamples());
    const active = DEFAULT_FILE in files ? DEFAULT_FILE : (Object.keys(files).sort()[0] ?? DEFAULT_FILE);
    return { files, active };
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
    listen(saveBackupButton, "click", () => downloadBackup());
    listen(saveRawBackupButton, "click", () => downloadRawBackup());
    listen(saveReplaceButton, "click", () => ignore(replaceProtectedStorage()));
    listen(saveRestoreButton, "click", () => ignore(restoreFallback()));
    listen(saveRetryButton, "click", () => retrySave());
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!editedWhileUnsaved) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onStorage = (event: StorageEvent): void => {
      if (!initialized || protectedRaw || otherTabWarned) return;
      if (event.key !== WORKSPACE_KEY && event.key !== null) return;
      if (event.storageArea === localStorage && localStorage.getItem(WORKSPACE_KEY) !== lastWrittenRaw) {
        pauseForExternalChange();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("storage", onStorage);
    lifetime.own(() => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("storage", onStorage);
    });
    for (const button of fileMenu.querySelectorAll<HTMLButtonElement>("[data-file-action]")) {
      listen(button, "click", () => {
        fileMenu.hidePopover();
        const action = button.dataset.fileAction;
        if (action === "rename") startRename(menuTarget);
        if (action === "duplicate") duplicateFile(menuTarget);
        if (action === "delete") ignore(deleteFile(menuTarget));
      });
    }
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
          const files = Object.freeze({ ...workspace.files });
          const entry = workspace.active;
          ignore(exportSourceBundle(files, entry).then((bundled) => {
            if (!lifetime.active) return;
            options.onPresetExport({
              files: bundled.files,
              entry: bundled.entry,
              diagnostics: bundled.diagnostics,
              valid: bundled.valid,
              revision: draftVersion,
            }, exportButton, applyDirection);
          }));
          return;
        }
        ignore(exportAs(button.dataset.export!));
      });
    }

    const stored = readLocalWorkspace();
    const fallback = await lifetime.wait(readFallbackWorkspace());
    if (stored.kind === "valid") {
      workspace = stored.workspace;
      lastWrittenRaw = stored.raw;
      if (fallback && serializeWorkspace(fallback) !== stored.raw) {
        fallbackCandidate = fallback;
      }
    } else if (stored.kind === "corrupt") {
      protectedRaw = true;
      protectedRawValue = stored.raw;
      lastWrittenRaw = stored.raw;
      workspace = fallback ?? (await lifetime.wait(loadDefaultWorkspace()));
    } else if (stored.kind === "blocked") {
      workspace = fallback ?? (await lifetime.wait(loadDefaultWorkspace()));
    } else {
      workspace = fallback ?? (await lifetime.wait(loadDefaultWorkspace()));
    }

    const hadHandoff = takeHandoff();
    initialized = true;
    const hadUrlChange = takeUrlRequest();

    if (stored.kind === "valid" && !hadHandoff && !hadUrlChange) {
      renderSaveStatus(
        fallbackCandidate
          ? { state: "fallback", text: "Saved on device · backup available" }
          : { state: "saved", text: "Saved on device" },
      );
    } else if (stored.kind === "corrupt") {
      renderSaveStatus({
        state: "error",
        text: "Existing saved data could not be read and was kept untouched.",
        replace: true,
        rawBackup: true,
      });
    } else if (stored.kind === "blocked") {
      if (fallback) {
        renderSaveStatus({
          state: "fallback",
          text: "Saved in backup storage (browser storage unavailable).",
          retry: true,
        });
      } else {
        renderSaveStatus({
          state: "error",
          text: "Browser storage is unavailable. Download a backup to keep your changes.",
          retry: true,
        });
      }
    } else {
      saveWorkspace(hadHandoff);
    }

    openFile(workspace.active, { persist: false });
  }

  const ready = start().catch((error: unknown) => {
    if (!lifetime.active) return;
    setStatus("error", error instanceof Error ? error.message : "Could not load this workspace");
    root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button, select").forEach((control) => {
      control.disabled = true;
    });
    const retry = $<HTMLButtonElement>(".editor-retry");
    retry.disabled = false;
    retry.hidden = false;
  });

  return {
    ready,
    dispose() {
      if (!lifetime.active) return;
      lifetime.dispose();
      inflight?.abort();
      canvas.dispose();
      view.destroy();
      fileStates.clear();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      root.querySelectorAll("dialog").forEach((dialog) => dialog.close());
      delete root.dataset.dropping;
    },
  };
}
