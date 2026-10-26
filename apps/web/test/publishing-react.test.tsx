// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PublishingPage } from "../src/features/publishing/PublishingPage.tsx";
import * as publishing from "../src/shared/publishing-api.ts";
import { keys } from "../src/app/keys.ts";
import { confirmDialog } from "../src/shared/confirm.ts";
import { CloudError } from "../src/shared/cloud.ts";

let accountId = "user-a";
let session: { status: string; v1?: boolean } = { status: "signed-in", v1: true };
vi.mock("../src/components/AuthGate.tsx", () => ({ AuthGate: ({ children }: { children: (user: { id: string }) => React.ReactNode }) => children({ id: accountId }) }));
vi.mock("../src/app/session.ts", () => ({ useSessionState: () => session }));
vi.mock("../src/shared/publishing-api.ts", () => ({ listPublicationDrafts: vi.fn(), createPublicationDraft: vi.fn(), deletePublicationDraft: vi.fn(), listDiagramSnapshots: vi.fn(), createPrivateSnapshot: vi.fn(), listManagedDeliveries: vi.fn(), getManagedDelivery: vi.fn(), getManagedDeliveryUrls: vi.fn(), createManagedDelivery: vi.fn(), refreshManagedDelivery: vi.fn(), reissueManagedDelivery: vi.fn(), revokeManagedDelivery: vi.fn() }));
vi.mock("../src/shared/confirm.ts", () => ({ confirmDialog: vi.fn() }));

const diagram = { id: "d1", name: "billing/flow.dg", title: "Billing flow", role: "owner" as const };
const capture = { id: "snap1", revision: "rev-1", theme: "dark" as const, createdAt: 1_700_000_000_000 };
const draft = { id: "pub1", diagramId: "d1", space: "", destinationType: "github" as const, label: "Release notes", revisionPolicy: "latest" as const, snapshotId: null, status: "draft" as const, published: false as const, actor: "user-a", createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 };
function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  const view = () => <QueryClientProvider client={client}><MemoryRouter initialEntries={["/diagrams/d1/publishing"]}><Routes><Route path="/diagrams/:id/publishing" element={<PublishingPage />} /></Routes></MemoryRouter></QueryClientProvider>;
  return { ...render(view()), view, client };
}
beforeEach(() => {
  vi.clearAllMocks(); accountId = "user-a"; session = { status: "signed-in", v1: true };
  vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [], diagram });
  vi.mocked(publishing.listDiagramSnapshots).mockResolvedValue({ snapshots: [capture] });
  vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [], deliveries: [], diagram, nextCursor: undefined });
  vi.mocked(publishing.createPublicationDraft).mockResolvedValue({ draft });
  vi.mocked(publishing.createPrivateSnapshot).mockResolvedValue({ id: "snap-new" } as Awaited<ReturnType<typeof publishing.createPrivateSnapshot>>);
  vi.mocked(publishing.deletePublicationDraft).mockResolvedValue(undefined);
  vi.mocked(confirmDialog).mockResolvedValue(true);
});
afterEach(cleanup);

describe("publishing drafts", () => {
  it("shows stable loading and a true empty state", async () => {
    vi.mocked(publishing.listPublicationDrafts).mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.getByRole("status").textContent).toContain("Loading publishing drafts");
    expect(screen.queryByText(/No planned destinations/)).toBeNull();
    cleanup();
    vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [], diagram });
    mount();
    expect(await screen.findByText(/No planned destinations/)).toBeTruthy();
  });

  it("creates a latest draft and keeps queries account scoped", async () => {
    const { client } = mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    expect(publishing.listPublicationDrafts).toHaveBeenCalledWith("d1", expect.any(AbortSignal));
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(publishing.createPublicationDraft).toHaveBeenCalledWith("d1", expect.objectContaining({ destinationType: "github", label: "Release notes", revisionPolicy: "latest", idempotencyKey: expect.any(String) })));
    expect(client.getQueryCache().getAll().filter((query) => query.queryKey[0] === "private").every((query) => query.queryKey[1] === "user-a")).toBe(true);
  });

  it("requires an existing or newly created capture for pinned drafts", async () => {
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.click(screen.getByRole("radio", { name: /Frozen capture/ }));
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Freeze this" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Capture" }), { target: { value: "snap1" } });
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Create private capture" }));
    await waitFor(() => expect(publishing.createPrivateSnapshot).toHaveBeenCalledWith("d1", "light"));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Capture" }) as HTMLSelectElement).value).toBe("snap-new"));
  });

  it("retains an idempotency key for an unchanged payload after ambiguous failure", async () => {
    vi.mocked(publishing.createPublicationDraft).mockRejectedValueOnce(new Error("Network disconnected")).mockRejectedValueOnce(new Error("Still disconnected"));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(publishing.createPublicationDraft).toHaveBeenCalledTimes(2));
    expect(vi.mocked(publishing.createPublicationDraft).mock.calls[0]?.[1].idempotencyKey).toBe(vi.mocked(publishing.createPublicationDraft).mock.calls[1]?.[1].idempotencyKey);
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "A changed plan" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(publishing.createPublicationDraft).toHaveBeenCalledTimes(3));
    expect(vi.mocked(publishing.createPublicationDraft).mock.calls[2]?.[1].idempotencyKey).not.toBe(vi.mocked(publishing.createPublicationDraft).mock.calls[1]?.[1].idempotencyKey);
  });

  it("deletes after accessible confirmation and gives viewers a read-only list", async () => {
    vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [draft], diagram });
    const { client } = mount();
    await screen.findByText("Release notes");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(screen.getByRole("button", { name: "Delete Release notes" }));
    expect(confirmDialog).toHaveBeenCalled();
    await waitFor(() => expect(publishing.deletePublicationDraft).toHaveBeenCalledWith("pub1"));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.private.publications("user-a", "d1") }));

    cleanup();
    vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [draft], diagram: { ...diagram, role: "viewer" } });
    mount();
    await screen.findByText("Release notes");
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Create private capture/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it.each([false, undefined])("does not request publishing data while v1 is %s", async (v1) => {
    session = { status: "signed-in", ...(v1 === undefined ? {} : { v1 }) };
    mount();
    expect(await screen.findByText(/Publishing is not available/)).toBeTruthy();
    expect(publishing.listPublicationDrafts).not.toHaveBeenCalled();
    expect(publishing.listDiagramSnapshots).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Back to diagrams/ }).getAttribute("href")).toBe("/diagrams");
  });

  it("fails safely on permission errors and does not present stale private data", async () => {
    vi.mocked(publishing.listPublicationDrafts).mockRejectedValue({ status: 403, message: "private detail" });
    mount();
    expect((await screen.findByRole("alert")).textContent).toMatch(/access|permission/i);
    expect(screen.queryByText("private detail")).toBeNull();
    expect(screen.queryByText("Release notes")).toBeNull();
  });

  it("shows the server's capacity message for a 409 so the user can resolve the cap", async () => {
    vi.mocked(publishing.createPublicationDraft).mockRejectedValueOnce(new CloudError(409, "a diagram can have up to 20 publication drafts; remove one first"));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect((await screen.findByRole("alert")).textContent).toContain("a diagram can have up to 20 publication drafts; remove one first");
    expect((screen.getByRole("textbox", { name: /^Label/ }) as HTMLInputElement).value).toBe("Release notes");
  });

  it("shows the server's validation message for a 400", async () => {
    vi.mocked(publishing.createPublicationDraft).mockRejectedValueOnce(new CloudError(400, "label must be 100 characters or fewer"));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect((await screen.findByRole("alert")).textContent).toContain("label must be 100 characters or fewer");
  });

  it("keeps unexpected server errors redacted", async () => {
    vi.mocked(publishing.createPublicationDraft).mockRejectedValueOnce(new CloudError(500, "SQL constraint failed: publications_secret"));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Could not save this draft. Your details are still here; try again.");
    expect(document.body.textContent).not.toContain("publications_secret");
  });

  it("locks the draft form while saving so edits made during the request are not lost", async () => {
    let finish!: (value: Awaited<ReturnType<typeof publishing.createPublicationDraft>>) => void;
    vi.mocked(publishing.createPublicationDraft).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    const label = screen.getByRole("textbox", { name: /^Label/ }) as HTMLInputElement;
    const destination = screen.getByRole("combobox", { name: "Destination" }) as HTMLSelectElement;
    fireEvent.change(label, { target: { value: "Release notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(publishing.createPublicationDraft).toHaveBeenCalledTimes(1));
    expect(label.disabled).toBe(true);
    expect(destination.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Saving draft…" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(label, { target: { value: "Newer label" } });
    expect(label.value).toBe("Release notes");
    finish({ draft });
    await waitFor(() => expect(label.value).toBe(""));
    expect(publishing.createPublicationDraft).toHaveBeenCalledTimes(1);
  });

  it("labels a pending capture with the theme requested and ignores capture edits while it runs", async () => {
    let finish!: (value: Awaited<ReturnType<typeof publishing.createPrivateSnapshot>>) => void;
    vi.mocked(publishing.createPrivateSnapshot).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    mount();
    await screen.findByRole("heading", { name: "Billing flow" });
    fireEvent.change(screen.getByRole("combobox", { name: "Destination" }), { target: { value: "github" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Label/ }), { target: { value: "Pinned plan" } });
    fireEvent.click(screen.getByRole("radio", { name: /Frozen capture/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Capture" }), { target: { value: "snap1" } });
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Create private capture" }));
    await waitFor(() => expect(publishing.createPrivateSnapshot).toHaveBeenCalledWith("d1", "light"));
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(true);
    const themeSelect = screen.getByRole("combobox", { name: "New capture theme" }) as HTMLSelectElement;
    const captureSelect = screen.getByRole("combobox", { name: "Capture" }) as HTMLSelectElement;
    expect(themeSelect.disabled).toBe(true);
    expect(captureSelect.disabled).toBe(true);
    fireEvent.change(themeSelect, { target: { value: "dark" } });
    fireEvent.change(captureSelect, { target: { value: "" } });
    expect(themeSelect.value).toBe("light");
    expect(captureSelect.value).toBe("snap1");
    finish({ id: "snap-new" } as Awaited<ReturnType<typeof publishing.createPrivateSnapshot>>);
    await waitFor(() => expect(captureSelect.value).toBe("snap-new"));
    expect(captureSelect.querySelector('option[value="snap-new"]')?.textContent).toMatch(/light theme$/);
  });

  it("hides cached drafts and management as soon as the snapshot query reports lost access", async () => {
    vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [draft], diagram });
    vi.mocked(publishing.listDiagramSnapshots).mockRejectedValue({ status: 403, message: "private capture detail" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(keys.private.publications("user-a", "d1"), { drafts: [draft], diagram });
    mount(client);
    expect((await screen.findByRole("alert")).textContent).toMatch(/access/i);
    expect(screen.queryByText("private capture detail")).toBeNull();
    expect(screen.queryByText("Release notes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Create private capture/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it("keeps drafts and offers retry for a generic capture load failure", async () => {
    vi.mocked(publishing.listPublicationDrafts).mockResolvedValue({ drafts: [draft], diagram });
    vi.mocked(publishing.listDiagramSnapshots).mockRejectedValue(new Error("Network down"));
    mount();
    expect(await screen.findByText("Release notes")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Frozen capture/ }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Release notes" })).toBeTruthy();
  });
});
