// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as publishing from "../src/shared/publishing-api.ts";
import * as cloud from "../src/shared/cloud.ts";
import { confirmDialog } from "../src/shared/confirm.ts";
import { toast } from "../src/shared/ui.ts";
import { ManagedDeliveriesPanel } from "../src/features/publishing/ManagedDeliveriesPanel.tsx";

vi.mock("../src/shared/publishing-api.ts", () => ({
  listManagedDeliveries: vi.fn(),
  getManagedDelivery: vi.fn(),
  getManagedDeliveryUrls: vi.fn(),
  createManagedDelivery: vi.fn(),
  refreshManagedDelivery: vi.fn(),
  reissueManagedDelivery: vi.fn(),
  revokeManagedDelivery: vi.fn(),
}));
vi.mock("../src/shared/cloud.ts", async () => {
  const actual = await vi.importActual("../src/shared/cloud.ts");
  return { ...actual, readRemote: vi.fn(), captureRemote: vi.fn() };
});
vi.mock("../src/shared/confirm.ts", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/shared/ui.ts", async () => {
  const actual = await vi.importActual("../src/shared/ui.ts");
  return { ...actual, toast: vi.fn() };
});

const diagram = { id: "d1", name: "billing/flow.dg", kind: "diagram", title: "Billing flow", role: "owner" as const, version: 1, revision: "rev-1", size: 100, shared: true, updatedAt: 1_700_000_000_000, source: "view: billing/flow.dg" };
const delivery = {
  id: "del1",
  diagramId: "d1",
  space: "",
  label: "Public docs",
  destinationType: "website" as const,
  revisionPolicy: "pinned" as const,
  snapshotId: "snap1",
  audience: "public" as const,
  lifecycle: "active" as const,
  deliveryState: "current" as const,
  generation: 2,
  revision: "rev-1",
  createdBy: "user-a",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  refreshedAt: 1_700_000_000_000,
  expiresAt: 1_700_086_400_000,
};

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  return render(<QueryClientProvider client={client}><ManagedDeliveriesPanel id="d1" userId="user-a" /></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(cloud.readRemote).mockResolvedValue(diagram);
  vi.mocked(cloud.captureRemote).mockResolvedValue({ id: "snap-new", diagramId: "d1", revision: "rev-1", viewer: "", svg: "", public: true });
  vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [], deliveries: [], diagram, nextCursor: undefined });
  vi.mocked(publishing.createManagedDelivery).mockResolvedValue(delivery);
  vi.mocked(publishing.refreshManagedDelivery).mockResolvedValue(delivery);
  vi.mocked(publishing.reissueManagedDelivery).mockResolvedValue(delivery);
  vi.mocked(publishing.revokeManagedDelivery).mockResolvedValue({ ...delivery, lifecycle: "revoked" });
  vi.mocked(publishing.getManagedDeliveryUrls).mockResolvedValue({ viewerUrl: "https://example.com/p/token", imageUrl: "https://example.com/p/token.svg", expiresAt: delivery.expiresAt!, generation: delivery.generation });
  vi.mocked(confirmDialog).mockResolvedValue(true);
});

afterEach(cleanup);

describe("managed deliveries panel", () => {
  it("shows a separate managed links section and empty state", async () => {
    mount();
    expect(screen.getByRole("heading", { name: "Managed website links" })).toBeTruthy();
    expect(await screen.findByText(/No managed website links yet/)).toBeTruthy();
  });

  it("keeps query cache scoped to the current viewer", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    mount(client);
    await screen.findByText(/No managed website links yet/);
    expect(client.getQueryCache().getAll().every((query) => (query.queryKey as unknown[])[1] === "user-a")).toBe(true);
  });

  it("requires explicit public consent before creating", async () => {
    mount();
    await screen.findByText(/No managed website links yet/);
    fireEvent.change(screen.getByRole("textbox", { name: /^Link label/ }), { target: { value: "Public docs" } });
    expect((screen.getByRole("button", { name: "Create public link" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect((screen.getByRole("button", { name: "Create public link" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("creates a public link with capture, readRemote revision, and acknowledgement", async () => {
    mount();
    await screen.findByText(/No managed website links yet/);
    fireEvent.change(screen.getByRole("textbox", { name: /^Link label/ }), { target: { value: "Public docs" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Create public link" }));
    await waitFor(() => expect(cloud.readRemote).toHaveBeenCalledWith("d1"));
    await waitFor(() => expect(cloud.captureRemote).toHaveBeenCalledWith("d1", "light", true));
    await waitFor(() => expect(publishing.createManagedDelivery).toHaveBeenCalledWith("d1", expect.objectContaining({ label: "Public docs", audience: "public", acknowledgePublic: true, expectedRevision: "rev-1", idempotencyKey: expect.any(String) })));
  });

  it("gates management for viewers", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram: { ...diagram, role: "viewer" }, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    expect(screen.queryByRole("button", { name: "Create public link" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
  });

  it("loads more with the returned cursor", async () => {
    vi.mocked(publishing.listManagedDeliveries)
      .mockResolvedValueOnce({ items: [delivery], deliveries: [delivery], diagram, nextCursor: "cursor-2" })
      .mockResolvedValueOnce({ items: [{ ...delivery, id: "del2", label: "Second" }], deliveries: [{ ...delivery, id: "del2", label: "Second" }], diagram, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(publishing.listManagedDeliveries).toHaveBeenLastCalledWith("d1", expect.objectContaining({ cursor: "cursor-2", limit: 5 }), expect.any(AbortSignal)));
    expect(await screen.findByText("Second")).toBeTruthy();
  });

  it("refreshes using a fresh capture and expected generation", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(cloud.captureRemote).toHaveBeenCalled());
    await waitFor(() => expect(publishing.refreshManagedDelivery).toHaveBeenCalledWith("del1", expect.objectContaining({ expectedGeneration: 2, idempotencyKey: expect.any(String) })));
  });

  it("reissues and revokes after confirmation", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    fireEvent.click(screen.getByRole("button", { name: "Reissue" }));
    await waitFor(() => expect(publishing.reissueManagedDelivery).toHaveBeenCalledWith("del1", expect.objectContaining({ expectedGeneration: 2 })));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(confirmDialog).toHaveBeenCalled());
    await waitFor(() => expect(publishing.revokeManagedDelivery).toHaveBeenCalledWith("del1", expect.objectContaining({ expectedGeneration: 2 })));
  });

  it("fetches public URLs only on copy", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    expect(publishing.getManagedDeliveryUrls).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(publishing.getManagedDeliveryUrls).toHaveBeenCalledWith("del1"));
  });

  it("shows conflict feedback", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram, nextCursor: undefined });
    vi.mocked(publishing.refreshManagedDelivery).mockRejectedValueOnce(new cloud.CloudError(409, "this diagram changed somewhere else; reload it before publishing"));
    mount();
    await screen.findByText("Public docs");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("changed somewhere else"), "error"));
  });

  it("does not eagerly expose private delivery links", async () => {
    const privateDelivery = { ...delivery, id: "del-private", audience: "private" as const, label: "Private docs" };
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [privateDelivery], deliveries: [privateDelivery], diagram, nextCursor: undefined });
    mount();
    await screen.findByText("Private docs");
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open private viewer" }).getAttribute("href")).toBe("/deliveries/del-private/view");
  });

  it("hides copy and open actions for viewers", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram: { ...diagram, role: "viewer" }, nextCursor: undefined });
    mount();
    await screen.findByText("Public docs");
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  it("clears transient URLs and cached data on permission loss", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [delivery], deliveries: [delivery], diagram, nextCursor: undefined });
    vi.mocked(publishing.getManagedDeliveryUrls)
      .mockResolvedValueOnce({ viewerUrl: "https://example.com/p/token", imageUrl: "https://example.com/p/token.svg", expiresAt: delivery.expiresAt!, generation: delivery.generation })
      .mockRejectedValueOnce({ status: 403, message: "forbidden" });
    mount();
    await screen.findByText("Public docs");
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(screen.getByText(/Transient link:/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(screen.queryByText(/Transient link:/)).toBeNull());
  });

  it("does not show mutation buttons for expired or revoked rows", async () => {
    const expired = { ...delivery, id: "del-expired", lifecycle: "expired" as const };
    const revokedRow = { ...delivery, id: "del-revoked", lifecycle: "revoked" as const };
    vi.mocked(publishing.listManagedDeliveries).mockResolvedValue({ items: [expired, revokedRow], deliveries: [expired, revokedRow], diagram, nextCursor: undefined });
    mount();
    const rows = await screen.findAllByText("Public docs");
    expect(rows).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reissue" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  it("does not refetch managed links after a permission error", async () => {
    vi.mocked(publishing.listManagedDeliveries).mockRejectedValue({ status: 403, message: "forbidden" });
    mount();
    await waitFor(() => expect(publishing.listManagedDeliveries).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(publishing.listManagedDeliveries).toHaveBeenCalledTimes(1);
  });
});