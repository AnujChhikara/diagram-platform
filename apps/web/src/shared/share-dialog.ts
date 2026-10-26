import { toast } from "./ui.ts";

function linkRow(label: string, url: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "share-field grid gap-1.5";
  const caption = Object.assign(document.createElement("span"), { className: "share-field-label text-[color:var(--text-muted)] text-[12.5px] font-[560]", textContent: label });
  const row = document.createElement("div");
  row.className = "share-row flex gap-2";
  const field = Object.assign(document.createElement("input"), { type: "text", readOnly: true, value: url, className: "share-url flex-1 min-w-0 h-11 px-3.5 border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface-2)] text-[color:var(--text)] font-mono text-[12.5px]" });
  field.setAttribute("aria-label", label);
  field.addEventListener("focus", () => field.select());
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Copy" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
      toast("Copied", "success");
    } catch {
      field.focus();
      copy.textContent = "Press ⌘C";
      toast("Could not copy; select the link and copy it manually.", "error");
    }
  });
  row.append(field, copy);
  wrapper.append(caption, row);
  return wrapper;
}

export function shareDialog(url: string): void {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog share-dialog w-[min(480px,calc(100%-32px))]";
  dialog.setAttribute("aria-labelledby", "share-title");
  const body = document.createElement("div");
  body.className = "dialog-body grid gap-4 p-6";
  const heading = Object.assign(document.createElement("h2"), { id: "share-title", className: "text-[17px]", textContent: "Share link" });
  const text = Object.assign(document.createElement("p"), {
    className: "confirm-message text-[color:var(--text-muted)] text-[14.5px]",
    textContent: "Anyone with the link can view the diagram and make their own copy; they can't change yours. Stop sharing turns both links off.",
  });
  const page = linkRow("Page", url);
  const image = linkRow("Image for docs and READMEs", `${url}.svg`);
  const actions = document.createElement("div");
  actions.className = "dialog-actions flex justify-end gap-2 mt-[10px]";
  const done = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Done" });
  done.addEventListener("click", () => dialog.close());
  actions.append(done);
  body.append(heading, text, page, image, actions);
  dialog.append(body);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  page.querySelector("input")?.focus();
}
