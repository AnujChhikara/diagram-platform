export type Scheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";
const SYSTEM_DARK = window.matchMedia("(prefers-color-scheme: dark)");

function meta(): HTMLMetaElement {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!;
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
  return SYSTEM_DARK.matches ? "dark" : "light";
}

export function renderedScheme(): Scheme {
  const content = meta().content;
  if (content === "light" || content === "dark") return content;
  return systemScheme();
}

const listeners = new Set<(scheme: Scheme) => void>();

export function onSchemeChange(listener: (scheme: Scheme) => void): void {
  listeners.add(listener);
}

function apply(value: Scheme | null): void {
  meta().content = value ?? "light dark";
  for (const listener of listeners) listener(renderedScheme());
}

export function toggleScheme(): void {
  const target: Scheme = renderedScheme() === "dark" ? "light" : "dark";
  const next = target === systemScheme() ? null : target;
  store(next);
  apply(next);
}

export function initThemeToggle(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".theme-toggle")) {
    button.addEventListener("click", toggleScheme);
  }
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) apply(stored());
  });
  SYSTEM_DARK.addEventListener("change", () => apply(stored()));
}
