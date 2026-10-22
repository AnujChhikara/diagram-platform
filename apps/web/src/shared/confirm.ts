type ConfirmOptions = { title: string; message: string; action: string; danger?: boolean };

export function confirmDialog({ title, message, action, danger = false }: ConfirmOptions): Promise<boolean> {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("role", "alertdialog");
  const body = document.createElement("div");
  body.className = "dialog-body";
  const heading = Object.assign(document.createElement("h2"), { id: "confirm-title", textContent: title });
  const text = Object.assign(document.createElement("p"), { id: "confirm-message", className: "confirm-message", textContent: message });
  dialog.setAttribute("aria-labelledby", heading.id);
  dialog.setAttribute("aria-describedby", text.id);
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const cancel = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Cancel" });
  const confirm = Object.assign(document.createElement("button"), { type: "button", className: danger ? "btn btn-danger" : "btn btn-primary", textContent: action });
  actions.append(cancel, confirm);
  body.append(heading, text, actions);
  dialog.append(body);
  document.body.append(dialog);
  return new Promise((resolve) => {
    let answer = false;
    cancel.addEventListener("click", () => dialog.close());
    confirm.addEventListener("click", () => {
      answer = true;
      dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(answer);
    });
    dialog.showModal();
    cancel.focus();
  });
}

type PromptOptions = { title: string; label: string; value: string; action: string; hint?: string };

export function promptDialog({ title, label, value, action, hint }: PromptOptions): Promise<string | undefined> {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("aria-labelledby", "prompt-title");
  const form = document.createElement("form");
  form.method = "dialog";
  form.className = "dialog-body";
  const heading = Object.assign(document.createElement("h2"), { id: "prompt-title", textContent: title });
  const field = document.createElement("label");
  field.className = "field";
  const input = Object.assign(document.createElement("input"), { type: "text", value, required: true, autocomplete: "off", spellcheck: false });
  field.append(label, input);
  if (hint) field.append(Object.assign(document.createElement("span"), { className: "field-hint", textContent: hint }));
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const cancel = Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Cancel" });
  const confirm = Object.assign(document.createElement("button"), { type: "submit", className: "btn btn-primary", textContent: action });
  actions.append(cancel, confirm);
  form.append(heading, field, actions);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    let answer: string | undefined;
    cancel.addEventListener("click", () => dialog.close());
    form.addEventListener("submit", () => {
      answer = input.value.trim();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(answer || undefined);
    });
    dialog.showModal();
    input.focus();
    input.setSelectionRange(value.lastIndexOf("/") + 1, value.endsWith(".dg") ? value.length - 3 : value.length);
  });
}
