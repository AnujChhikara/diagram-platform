// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Notifications } from "../src/components/Notifications.tsx";
import { toast } from "../src/shared/ui.ts";

const methods = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({
  toast: methods,
  Toaster: ({ position, theme }: { position: string; theme: string }) => <div data-testid="toaster" data-position={position} data-theme={theme} />,
}));
vi.mock("../src/app/use-scheme.ts", () => ({ useScheme: () => "dark" }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("routes every notification tone through Sonner and preserves error messages", () => {
  toast("Copied");
  expect(methods.success).toHaveBeenCalledWith("Copied", { duration: 4000 });
  toast("Could not save", "error");
  expect(methods.error).toHaveBeenCalledWith("Could not save", { duration: 6000 });
  toast("Working offline", "info");
  expect(methods.info).toHaveBeenCalledWith("Working offline", { duration: 4000 });
  toast("Check the source", "warning");
  expect(methods.warning).toHaveBeenCalledWith("Check the source", { duration: 4000 });
});

it("keeps one themed top-right host across renders", () => {
  const view = render(<Notifications />);
  const host = screen.getByTestId("toaster");
  expect(host.dataset.position).toBe("top-right");
  expect(host.dataset.theme).toBe("dark");
  view.rerender(<Notifications />);
  expect(screen.getAllByTestId("toaster")).toHaveLength(1);
  expect(screen.getByTestId("toaster")).toBe(host);
  view.unmount();
  expect(host.isConnected).toBe(false);
});

it("preserves the same host inside a modal and restores it when the modal is removed", async () => {
  const matches = Element.prototype.matches;
  vi.spyOn(HTMLDialogElement.prototype, "matches").mockImplementation(function (this: HTMLDialogElement, selector: string) {
    return selector === ":modal" ? this.open : matches.call(this, selector);
  });
  render(<Notifications />);
  const host = screen.getByTestId("toaster");
  const dialog = document.createElement("dialog");
  dialog.open = true;
  document.body.append(dialog);
  await waitFor(() => expect(dialog.contains(host)).toBe(true));
  expect(screen.getAllByTestId("toaster")).toHaveLength(1);
  dialog.remove();
  await waitFor(() => expect(document.body.contains(host)).toBe(true));
  expect(host.closest("dialog")).toBeNull();
  expect(screen.getByTestId("toaster")).toBe(host);
});
