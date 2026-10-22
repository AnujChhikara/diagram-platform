function linkRow(label: string, url: string): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "share-field";
  const caption = Object.assign(document.createElement("span"), { className: "share-field-label", textContent: label });
  const row = document.createElement("div");
  row.className = "share-row";
  const field = Object.assign(document.createElement("input"), { type: "text", readOnly: true, value: url, className: "share-url" });
  field.setAttribute("aria-label", label);
  field.addEventListener("focus", () => field.select());
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Copy" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
    } catch {
      field.focus();
      copy.textContent = "Press ⌘C";
    }
  });
  row.append(field, copy);
  wrapper.append(caption, row);
  return wrapper;
}

export function shareDialog(url: string): void {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog share-dialog";
  dialog.setAttribute("aria-labelledby", "share-title");
  const body = document.createElement("div");
  body.className = "dialog-body";
  const heading = Object.assign(document.createElement("h2"), { id: "share-title", textContent: "Share link" });
  const text = Object.assign(document.createElement("p"), {
    className: "confirm-message",
    textContent: "Anyone with the link can view the diagram and make their own copy; they can't change yours. Stop sharing turns both links off.",
  });
  const page = linkRow("Page", url);
  const image = linkRow("Image for docs and READMEs", `${url}.svg`);
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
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
