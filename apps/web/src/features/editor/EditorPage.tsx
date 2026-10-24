import { EditorLoading } from "../../components/Loading.tsx";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { usePageMeta } from "../../app/meta.ts";
import { useSessionState } from "../../app/session.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { mountEditor } from "../../pages/editor.ts";
import { COLOR_SLOTS } from "./colors.ts";
import type { ExportApplyHandler, ExportRuntime, ExportSnapshot } from "./ExportDialog.tsx";

const ExportDialog = lazy(() => import("./ExportDialog.tsx").then((module) => ({ default: module.ExportDialog })));

const COLOR_GROUPS = [...new Set(COLOR_SLOTS.map((slot) => slot.group))];

function Workbench({ userId, exportRuntime, layoutOptimizer }: { userId: string | null; exportRuntime: ExportRuntime | null; layoutOptimizer: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [entry, restart] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exportSnapshot, setExportSnapshot] = useState<ExportSnapshot | null>(null);
  const [exportReturnFocus, setExportReturnFocus] = useState<HTMLElement | null>(null);
  const [exportApply, setExportApply] = useState<ExportApplyHandler | null>(null);
  const exportEnabled = exportRuntime !== null;
  const onPresetExport = useCallback((source: Omit<ExportSnapshot, "id">, returnFocus: HTMLElement, applyDirection?: ExportApplyHandler) => {
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    setExportSnapshot(Object.freeze({ ...source, id }));
    setExportReturnFocus(returnFocus);
    setExportApply(() => applyDirection ?? null);
  }, []);

  useEffect(() => {
    if (!exportEnabled) {
      setExportSnapshot(null);
      setExportReturnFocus(null);
      setExportApply(null);
    }
  }, [exportEnabled]);
  useEffect(() => {
    setExportSnapshot(null);
    setExportReturnFocus(null);
    setExportApply(null);
  }, [location.key]);

  useEffect(() => {
    if (!root.current) return;
    let active = true;
    setLoading(true);
    const editor = mountEditor(root.current, { userId, presetExportEnabled: exportEnabled, onPresetExport, queryClient: client, navigate, restart: () => restart((value) => value + 1) });
    void editor.ready.then(() => { if (active) setLoading(false); });
    return () => { active = false; editor.dispose(); };
  }, [userId, client, navigate, entry, location.key, exportEnabled, onPresetExport]);
  const command = (id: string, action: string): void => {
    const target = root.current?.querySelector<HTMLElement>(`#${id}`);
    if (action === "show-modal") (target as HTMLDialogElement)?.showModal();
    else if (action === "close") (target as HTMLDialogElement)?.close();
    else target?.togglePopover();
  };
  return <><div key={`${entry}:${location.key}`} ref={root} className="editor-workbench">
    {loading ? <EditorLoading /> : null}
    <main id="main" className="workbench" aria-busy={loading} style={{ visibility: loading ? "hidden" : undefined }}>
      <aside className="files-pane" aria-label="Files">
        <div className="pane-header">
          <h2>Files</h2>
          <span className="toolbar-spacer"></span>
          <button className="icon-btn" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "show-modal")} title="Import Mermaid, PlantUML, draw.io or D2">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            <span className="visually-hidden">Import a diagram</span>
          </button>
          <button className="icon-btn" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "show-modal")} title="New file">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span className="visually-hidden">New file</span>
          </button>
        </div>
        <ul className="file-list" role="list"></ul>
        <div className="files-footer">
          <button className="btn btn-ghost reset-examples" type="button">Reset to examples</button>
        </div>
      </aside>

      <section className="editor-pane" aria-label="Source">
        <div className="pane-toolbar">
          <label className="visually-hidden" htmlFor="file-select">File</label>
          <select id="file-select" className="select file-select"></select>
          <button className="icon-btn narrow-only" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "show-modal")} title="New file">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span className="visually-hidden">New file</span>
          </button>
          <button className="icon-btn narrow-only" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "show-modal")} title="Import Mermaid, PlantUML, draw.io or D2">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            <span className="visually-hidden">Import a diagram</span>
          </button>
          <span className="file-name"></span>
          <span className="kind-badge pill"></span>
          <span className="toolbar-spacer"></span>
          <button className="btn btn-ghost history-button" type="button" title="Version history" aria-expanded="false" aria-controls="history-panel" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
            <span className="format-label">History</span>
          </button>
          <button className="btn btn-ghost format-button" type="button" title="Format (⌘S / Ctrl+S)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h13" /></svg>
            <span className="format-label">Format</span>
          </button>
        </div>
        <div className="code-host"></div>
        <div className="problems" aria-live="polite">
          <div className="problems-header">
            <h2>Problems</h2>
            <span className="problems-count pill">0</span>
          </div>
          <ul className="problems-list" role="list"></ul>
        </div>
      </section>

      <div className="splitter" role="separator" aria-orientation="vertical" aria-label="Resize editor and preview" tabIndex={0} aria-valuemin={20} aria-valuemax={80} aria-valuenow={45}></div>

      <section className="preview-pane" aria-label="Preview">
        <div className="pane-toolbar">
          <label className="visually-hidden" htmlFor="preview-theme">Diagram theme</label>
          <select id="preview-theme" className="select">
            <option value="page">Match page</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <button className="btn btn-ghost colors-button" type="button" data-editor-command="colors-dialog" onClick={() => command("colors-dialog", "show-modal")} title="Change the diagram's colours">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h2a7 7 0 0 0 0-14Z" /><circle cx="7.5" cy="11" r="1.1" fill="currentColor" stroke="none" /><circle cx="10.5" cy="7" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="8" r="1.1" fill="currentColor" stroke="none" /></svg>
            <span className="format-label">Colours</span>
          </button>
          <div className="zoom-controls" role="group" aria-label="Zoom">
            <button className="icon-btn zoom-out" type="button" title="Zoom out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg><span className="visually-hidden">Zoom out</span></button>
            <button className="btn btn-ghost zoom-level" type="button" title="Fit to view">Fit</button>
            <button className="icon-btn zoom-in" type="button" title="Zoom in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span className="visually-hidden">Zoom in</span></button>
          </div>
          <button className="btn btn-ghost reset-pins" type="button" title="Remove every pinned position and lay the diagram out again" hidden>Reset positions</button>
          <span className="toolbar-spacer"></span>
          <button className="btn btn-ghost copy-docs" type="button" title="Copy a page-width PNG for Google Docs">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
            <span className="copy-docs-label">Copy for Docs</span>
          </button>
          <button className="btn btn-primary export-button" type="button" data-editor-command="export-menu" onClick={() => command("export-menu", "toggle-popover")}>
            Export
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <div id="file-menu" className="menu file-menu" popover="auto">
            <button type="button" data-file-action="rename">Rename or move…</button>
            <button type="button" data-file-action="duplicate">Duplicate</button>
            <hr />
            <button type="button" data-file-action="delete" className="menu-danger">Delete…</button>
          </div>
          <div id="export-menu" className="menu" popover="auto">
            <button type="button" data-export="preset" hidden={!exportEnabled}>Export for… <span>choose a destination</span></button>
            <hr hidden={!exportEnabled} />
            <button type="button" data-export="png">Download PNG <span>2× · light</span></button>
            <button type="button" data-export="png-dark">Download PNG <span>2× · dark</span></button>
            <button type="button" data-export="svg">Download SVG <span>follows reader's theme</span></button>
            <button type="button" data-export="pdf">Download PDF <span>vector · light</span></button>
            <button type="button" data-export="jpeg">Download JPEG <span>2× · light</span></button>
            <button type="button" data-export="docs">Copy for Google Docs <span>page-width PNG</span></button>
            <hr />
            <button type="button" data-export="copy-svg">Copy SVG markup</button>
            <button type="button" data-export="markdown">Copy Markdown snippet</button>
            <button type="button" data-export="mermaid">Copy as Mermaid <span>for GitHub, GitLab, Notion</span></button>
            <button type="button" data-export="mermaid-file">Download .mmd</button>
            <button type="button" data-export="source">Download .dg source</button>
            <hr className="share-only" hidden />
            <button type="button" data-export="share" className="share-only" hidden>Share link… <span>view only</span></button>
            <button type="button" data-export="unshare" className="share-only" hidden>Stop sharing</button>
          </div>
        </div>
        <aside className="history-panel" id="history-panel" aria-label="Version history" hidden>
          <div className="history-head">
            <h2>Version history</h2>
            <button className="icon-btn history-close" type="button" title="Close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              <span className="visually-hidden">Close version history</span>
            </button>
          </div>
          <ol className="version-list"></ol>
          <div className="version-banner" hidden>
            <span className="version-banner-text"></span>
            <div className="version-actions">
              <button className="btn version-back" type="button">Back to current</button>
              <button className="btn btn-primary version-restore" type="button">Restore</button>
            </div>
          </div>
          <p className="history-note">Saves within two minutes of each other become one version. The last 50 are kept.</p>
        </aside>
        <div className="preview-viewport" tabIndex={0} role="region" aria-label="Diagram preview">
          <div className="preview-surface">
            <div className="preview-canvas">
              <img className="preview-image" alt="" draggable={false} />
              <div className="handle-layer" role="group" aria-label="Move nodes: drag, or focus one and use the arrow keys"></div>
            </div>
          </div>
          <div className="preview-empty" hidden>
            <p>Nothing to show yet. Start typing, or pick an example from the files list.</p>
          </div>
        </div>
        <div className="status-bar">
          <span className="status-dot" data-state="idle"></span>
          <span className="status-text">Loading…</span>
          <span className="toolbar-spacer"></span>
          <span className="save-state" hidden></span>
          <AppLink className="allowance-link" href="/account" hidden>View daily allowance</AppLink>
          <button className="btn editor-retry" type="button" hidden onClick={() => restart((value) => value + 1)}>Retry loading workspace</button>
          <span className="status-hint">Drag nodes to move · double-click to unpin · <kbd>⌘</kbd><kbd>S</kbd> format · <kbd>Ctrl</kbd>+scroll zoom</span>
        </div>
      </section>
    </main>

    <dialog id="new-file-dialog" aria-labelledby="new-file-title">
      <form method="dialog" className="dialog-body new-file-form">
        <h2 id="new-file-title">New diagram</h2>
        <label className="field">
          File name
          <input name="name" required pattern="[A-Za-z0-9_\-./]+" placeholder="checkout-flow" autoComplete="off" />
          <span className="field-hint">Letters, numbers, dashes. <code>.dg</code> is added for you.</span>
        </label>
        <label className="field">
          Kind
          <select name="kind" className="kind-select"></select>
        </label>
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "close")}>Cancel</button>
          <button className="btn btn-primary" type="submit" value="create">Create</button>
        </div>
      </form>
    </dialog>
    <dialog id="colors-dialog" aria-labelledby="colors-title">
      <form method="dialog" className="dialog-body colors-form">
        <h2 id="colors-title">Colours</h2>
        <p className="field-hint">
          These go into the file as a <code>colors</code> block, so they travel with the diagram. Clear a colour to fall back to the theme.
        </p>
        {COLOR_GROUPS.map((group) => (
          <fieldset className="color-group" key={group}>
            <legend>{group}</legend>
            {COLOR_SLOTS.filter((slot) => slot.group === group).map((slot) => (
              <label className="color-slot" key={slot.slot}>
                <span className="color-slot-label">{slot.label}</span>
                <input className="color-input" type="color" data-color-slot={slot.slot} defaultValue={slot.fallback} aria-label={slot.label} />
                <button className="icon-btn color-clear" type="button" data-color-clear={slot.slot} title={`Use the theme's ${slot.label.toLowerCase()}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  <span className="visually-hidden">Use the theme's {slot.label.toLowerCase()}</span>
                </button>
              </label>
            ))}
          </fieldset>
        ))}
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="colors-dialog" onClick={() => command("colors-dialog", "close")}>Cancel</button>
          <button className="btn" type="button" data-colors-clear>Use theme colours</button>
          <button className="btn btn-primary" type="submit" value="apply">Apply</button>
        </div>
      </form>
    </dialog>
    <dialog id="import-dialog" aria-labelledby="import-title" className="wide-dialog">
      <form method="dialog" className="dialog-body import-form">
        <h2 id="import-title">Import a diagram</h2>
        <p className="field-hint">Paste or choose Mermaid, PlantUML, a draw.io file or D2. Anything that can’t be carried over is listed at the top of the new file; draw.io positions are kept as pins.</p>
        <label className="field">
          Format
          <select name="format" className="select import-format">
            <option value="">Detect automatically</option>
            <option value="mermaid">Mermaid</option>
            <option value="plantuml">PlantUML</option>
            <option value="drawio">draw.io</option>
            <option value="d2">D2</option>
          </select>
        </label>
        <label className="field">
          Diagram
          <textarea name="text" rows={12} required spellCheck={false} placeholder="sequenceDiagram&#10;  Alice->>Bob: Hello…"></textarea>
        </label>
        <label className="field">
          Or choose a file
          <input name="file" type="file" className="import-file" accept=".mmd,.mermaid,.md,.puml,.plantuml,.pu,.iuml,.wsd,.drawio,.dio,.xml,.d2,.txt" />
        </label>
        <label className="field">
          File name
          <input name="name" placeholder="imported" autoComplete="off" pattern="[A-Za-z0-9_\-./]*" />
        </label>
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "close")}>Cancel</button>
          <button className="btn btn-primary" type="submit" value="import">Import</button>
        </div>
      </form>
    </dialog>
  </div>
  {exportSnapshot && exportRuntime ? <Suspense fallback={<p className="export-lazy-status" role="status">Opening export options…</p>}>
    <ExportDialog
      snapshot={exportSnapshot}
      accountId={userId ?? "local-node"}
      runtime={exportRuntime}
      layoutOptimizer={layoutOptimizer}
      applyDirection={exportApply ?? undefined}
      returnFocus={exportReturnFocus}
      onDismiss={() => { setExportSnapshot(null); setExportReturnFocus(null); setExportApply(null); }}
    />
  </Suspense> : null}</>;
}

export function EditorPage() {
  usePageMeta("Editor · dg");
  const session = useSessionState();
  return <AuthGate allowLocal>{(user) => {
    const exportRuntime: ExportRuntime | null = session.status === "local"
      ? "local"
      : session.status === "signed-in" && session.user.id === user.id && session.v1 === true
        ? "cloud"
        : null;
    const layoutOptimizer = session.status === "local"
      ? true
      : session.status === "signed-in" && session.layoutOptimizer === true;
    return <Workbench key={user.id || "local"} userId={user.id || null} exportRuntime={exportRuntime} layoutOptimizer={layoutOptimizer} />;
  }}</AuthGate>;
}
export default EditorPage;
