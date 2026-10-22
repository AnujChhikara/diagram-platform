export type Scheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";

const SYSTEM_DARK: MediaQueryList | null =
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function meta(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

function stored(): Scheme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function store(value: Scheme | null): void {
  try {
    if (value === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, value);
  } catch {
    return;
  }
}

export function systemScheme(): Scheme {
  return SYSTEM_DARK?.matches ? "dark" : "light";
}

export function renderedScheme(): Scheme {
  const content = meta()?.content;
  if (content === "light" || content === "dark") return content;
  return systemScheme();
}

const listeners = new Set<(scheme: Scheme) => void>();

/** Subscribe to theme changes. The returned function removes the listener. */
export function onSchemeChange(listener: (scheme: Scheme) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function apply(value: Scheme | null): void {
  const element = meta();
  if (element) element.content = value ?? "light dark";
  for (const listener of listeners) listener(renderedScheme());
}

export function toggleScheme(): void {
  const target: Scheme = renderedScheme() === "dark" ? "light" : "dark";
  const next = target === systemScheme() ? null : target;
  store(next);
  apply(next);
}

/**
 * Wire the theme to the browser. Called once, from the app root, so the
 * toggle, the storage event and the system preference stay in step without
 * every route adding its own listeners.
 */
export function initTheme(): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) apply(stored());
  };
  const onSystem = (): void => {
    apply(stored());
  };
  window.addEventListener("storage", onStorage);
  SYSTEM_DARK?.addEventListener("change", onSystem);
  return () => {
    window.removeEventListener("storage", onStorage);
    SYSTEM_DARK?.removeEventListener("change", onSystem);
  };
}
