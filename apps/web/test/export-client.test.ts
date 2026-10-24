import { afterEach, describe, expect, it, vi } from "vitest";
import { requestExportFile, requestExportPreview, type PresetExportPayload } from "../src/features/editor/export-client.ts";
import { exportSourceBundle } from "../src/shared/deps.ts";

const payload: PresetExportPayload = {
  files: { "diagram.dg": "flow\n" },
  entry: "diagram.dg",
  preset: "raw",
  format: "png",
  theme: "light",
  background: true,
  source: false,
  fonts: false,
};

afterEach(() => vi.unstubAllGlobals());

describe("preset export client", () => {
  it("posts the exact preview input without caching and preserves typed diagnostics responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, compiled: false, diagnostics: [] }), { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const result = await requestExportPreview(payload, controller.signal);
    expect(result).toMatchObject({ ok: false, compiled: false });
    expect(fetchMock).toHaveBeenCalledWith("/api/export-preview", expect.objectContaining({
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
      body: JSON.stringify(payload),
    }));
  });

  it("sends only the active entry from a workspace with 100 unrelated files", async () => {
    const workspace = {
      "active.dg": "flow\n",
      ...Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`unrelated-${index}.dg`, "flow\n"])),
    };
    const bundle = await exportSourceBundle(workspace, "active.dg");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, compiled: false, diagnostics: [] }), { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);
    await requestExportPreview({ ...payload, files: bundle.files, entry: bundle.entry });
    const sent = JSON.parse(fetchMock.mock.calls[0]![1].body as string) as { files: Record<string, string> };
    expect(Object.keys(sent.files)).toEqual(["active.dg"]);
  });

  it("returns an actual file response and sanitizes the suggested download name", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(["png-bytes"], { type: "image/png" }), {
      status: 200,
      headers: { "content-type": "image/png", "content-disposition": 'attachment; filename="../diagram.exe"' },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestExportFile(payload, "diagram.png");
    expect(result.blob.size).toBeGreaterThan(0);
    expect(result.blob.type).toBe("image/png");
    expect(result.filename).toBe("diagram.png");
    expect(fetchMock).toHaveBeenCalledWith("/api/export-file", expect.objectContaining({ body: JSON.stringify(payload) }));
  });

  it("propagates request aborts and rejects error or mismatched file responses", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const pending = requestExportPreview(payload, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "not ready" }), { status: 501 })));
    await expect(requestExportFile(payload, "diagram.png")).rejects.toThrow("not ready");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Blob(["not a png"]), { headers: { "content-type": "application/pdf" } })));
    await expect(requestExportFile(payload, "diagram.png")).rejects.toThrow(/returned application\/pdf/);
  });
});
