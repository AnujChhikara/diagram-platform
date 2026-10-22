import { KINDS } from "@dg/model/kinds";
import { initAccount } from "../shared/account.ts";
import { CloudError, cloudStatus, copyShared, sharedDiagram } from "../shared/cloud.ts";
import { highlightToHtml } from "../shared/dg-language.ts";
import { initThemeToggle } from "../shared/theme.ts";
import { exactTime, timeAgo } from "../shared/time.ts";
import { toast } from "../shared/ui.ts";

initThemeToggle();
void initAccount();

const main = document.querySelector<HTMLElement>(".share")!;
const head = document.querySelector<HTMLElement>(".share-head")!;
const canvas = document.querySelector<HTMLElement>(".share-canvas")!;
const image = document.querySelector<HTMLImageElement>(".share-image")!;
const source = document.querySelector<HTMLDetailsElement>(".share-source")!;
const cta = document.querySelector<HTMLElement>(".share-cta")!;
const missing = document.querySelector<HTMLElement>(".share-missing")!;
const copyButton = document.querySelector<HTMLButtonElement>(".share-copy")!;
const copyLabel = document.querySelector<HTMLElement>(".share-copy-label")!;
const openLink = document.querySelector<HTMLAnchorElement>(".share-open")!;

const token = location.pathname.split("/").filter(Boolean)[1] ?? "";

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

function signInToCopy(): void {
  location.href = `/auth/google?return=${encodeURIComponent(`/s/${token}?copy=1`)}`;
}

async function makeCopy(): Promise<void> {
  const status = await cloudStatus();
  if (!status.user) {
    signInToCopy();
    return;
  }
  copyButton.disabled = true;
  copyLabel.textContent = "Copying…";
  try {
    const { name } = await copyShared(token);
    location.href = `/editor.html?file=${encodeURIComponent(name)}`;
  } catch (error) {
    if (error instanceof CloudError && error.status === 401) {
      signInToCopy();
      return;
    }
    toast(error instanceof Error ? error.message : "Could not make a copy", "error");
    copyButton.disabled = false;
    copyLabel.textContent = "Make a copy";
  }
}

async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Could not copy; select the text instead", "error");
  }
}

function fileName(name: string, extension: string): string {
  return name.replace(/\.dg$/, extension);
}

async function start(): Promise<void> {
  try {
    const info = await sharedDiagram(token);
    const heading = info.title ?? info.name;
    document.querySelector(".share-kind")!.textContent = kindName(info.kind);
    document.querySelector(".share-title")!.textContent = heading;
    const meta = document.querySelector<HTMLElement>(".share-meta")!;
    meta.textContent = `${info.name} · updated ${timeAgo(info.updatedAt)}`;
    meta.title = exactTime(info.updatedAt);
    image.src = info.image;
    image.alt = `${kindName(info.kind)}: ${heading}`;
    const svg = document.querySelector<HTMLAnchorElement>(".share-svg")!;
    svg.href = info.image;
    svg.download = fileName(info.name, ".svg");
    const png = document.querySelector<HTMLAnchorElement>(".share-png")!;
    png.href = info.png;
    png.download = fileName(info.name, ".png");
    document.querySelector(".share-source code")!.innerHTML = highlightToHtml(info.source);
    document.querySelector(".share-copy-source")!.addEventListener("click", () => void copyText(info.source, "Source copied"));
    document.querySelector(".share-link")!.addEventListener("click", () => void copyText(location.origin + location.pathname, "Link copied"));
    if (info.owned) {
      copyButton.hidden = true;
      openLink.hidden = false;
      openLink.href = `/editor.html?file=${encodeURIComponent(info.name)}`;
    } else {
      copyButton.addEventListener("click", () => void makeCopy());
    }
    head.hidden = false;
    canvas.hidden = false;
    source.hidden = false;
    cta.hidden = false;
    if (new URLSearchParams(location.search).has("copy") && !info.owned) {
      history.replaceState(null, "", location.pathname);
      if ((await cloudStatus()).user) await makeCopy();
    }
  } catch {
    missing.hidden = false;
  } finally {
    main.removeAttribute("aria-busy");
  }
}

void start();
