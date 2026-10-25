const TOAST_MS = 2600;

export function toast(message: string, tone: "info" | "error" = "info"): void {
  let region = document.querySelector<HTMLElement>(".toast-region");
  if (!region) {
    region = document.createElement("div");
    region.className = "toast-region fixed inset-x-0 bottom-5 grid justify-items-center gap-2 pointer-events-none z-[100]";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    document.body.append(region);
  }
  const item = document.createElement("div");
  item.className = tone === "error"
    ? "toast pointer-events-auto px-4 py-2.5 rounded-[var(--radius)] bg-[var(--pencil)] text-[color:light-dark(#fff,#2a0f0c)] text-[14px] font-[520] shadow-[var(--shadow)] transition-[opacity,transform] duration-200 ease-[var(--ease-out)] starting:opacity-0 starting:translate-y-full motion-reduce:transition-opacity motion-reduce:duration-200 motion-reduce:ease-[ease] motion-reduce:starting:transform-none"
    : "toast pointer-events-auto px-4 py-2.5 rounded-[var(--radius)] bg-[var(--text)] text-[var(--bg)] text-[14px] font-[520] shadow-[var(--shadow)] transition-[opacity,transform] duration-200 ease-[var(--ease-out)] starting:opacity-0 starting:translate-y-full motion-reduce:transition-opacity motion-reduce:duration-200 motion-reduce:ease-[ease] motion-reduce:starting:transform-none";
  item.dataset.tone = tone;
  item.textContent = message;
  region.append(item);
  setTimeout(() => item.remove(), TOAST_MS);
}

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function loadPolyfills(): Promise<void> {
  const tasks: Promise<unknown>[] = [];
  if (!("commandForElement" in HTMLButtonElement.prototype)) tasks.push(import("invokers-polyfill"));
  if (!("popover" in HTMLElement.prototype)) tasks.push(import("@oddbird/popover-polyfill"));
  await Promise.all(tasks).catch((error) => console.error("polyfill failed to load", error));
}

export function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export const OPEN_IN_EDITOR_KEY = "dg:open-in-editor";

/**
 * Put a diagram in the editor's hand-off slot. The caller navigates with the
 * router, so the page is never reloaded and the hand-off survives the trip.
 */
export function stageEditorHandoff(name: string, source: string, extra: Record<string, string> = {}): void {
  try {
    sessionStorage.setItem(OPEN_IN_EDITOR_KEY, JSON.stringify({ name, source, extra }));
  } catch {
    return;
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
