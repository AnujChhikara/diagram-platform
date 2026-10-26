// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NewDiagramDialog } from "../src/features/editor/NewDiagramDialog.tsx";

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function openDialog() {
  render(<NewDiagramDialog />);
  const dialog = document.querySelector<HTMLDialogElement>("#new-file-dialog")!;
  dialog.open = true;
  return dialog;
}

it("keeps the kind dropdown inside the modal and submits the selected kind", async () => {
  const dialog = openDialog();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Kind" }), { key: "ArrowDown" });
  const flow = await screen.findByRole("option", { name: "Flow chart" });
  expect(dialog.contains(flow)).toBe(true);
  fireEvent.click(flow);
  const form = dialog.querySelector("form")!;
  expect(new FormData(form).get("kind")).toBe("flow");
  fireEvent.reset(form);
  expect(new FormData(form).get("kind")).toBe("sequence");
});

it("clears the previous create result when cancelled or escaped", () => {
  const dialog = openDialog();
  dialog.close = vi.fn();
  dialog.returnValue = "create";
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(dialog.returnValue).toBe("cancel");
  expect(dialog.close).toHaveBeenCalledOnce();
  dialog.returnValue = "create";
  fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
  expect(dialog.returnValue).toBe("cancel");
});

it("validates filenames with the current HTML pattern syntax", () => {
  openDialog();
  const input = screen.getByRole("textbox", { name: /File name/ }) as HTMLInputElement;
  const pattern = new RegExp(`^(?:${input.pattern})$`, "v");
  expect(pattern.test("billing/checkout-flow.dg")).toBe(true);
  expect(pattern.test("checkout_with_123" )).toBe(true);
  expect(pattern.test("invalid name" )).toBe(false);
  expect(pattern.test("<script>" )).toBe(false);
});
