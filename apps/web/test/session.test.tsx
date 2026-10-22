// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient } from "../src/app/query-client.ts";
import { keys } from "../src/app/keys.ts";
import { useSessionReconciler, useSignOut } from "../src/app/session.ts";
import { AuthGate } from "../src/components/AuthGate.tsx";
import { useState } from "react";

const account = (id: string) => ({ id, email: `${id}@test.dev`, name: id, avatarUrl: null });
const session = (id: string) => ({ kind: "cloud" as const, user: account(id), google: true });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it("drops only the previous account cache and preserves unsaved drafts on account changes", async () => {
  const client = createQueryClient();
  client.setQueryData(keys.session, session("a"));
  client.setQueryData(keys.private.diagrams("a", ""), ["a private"]);
  client.setQueryData(keys.private.diagrams("b", ""), ["b private"]);
  localStorage.setItem("dg:cloud-draft:a:", "unsaved");
  function Reconciler() { useSessionReconciler(); return null; }
  render(<QueryClientProvider client={client}><Reconciler /></QueryClientProvider>);
  await act(async () => { client.setQueryData(keys.session, session("b")); });
  await waitFor(() => expect(client.getQueryData(keys.private.diagrams("a", ""))).toBeUndefined());
  expect(client.getQueryData(keys.private.diagrams("b", ""))).toEqual(["b private"]);
  expect(localStorage.getItem("dg:cloud-draft:a:")).toBe("unsaved");
  client.clear();
});

it("remounts protected state when the account changes", async () => {
  const client = createQueryClient();
  client.setQueryData(keys.session, session("a"));
  function Private() { const [initial] = useState(() => client.getQueryData<{user:{id:string}}>(keys.session)!.user.id); return <p>{initial}</p>; }
  render(<QueryClientProvider client={client}><AuthGate><Private /></AuthGate></QueryClientProvider>);
  expect(screen.getByText("a")).toBeTruthy();
  await act(async () => { client.setQueryData(keys.session, session("b")); });
  await waitFor(() => expect(screen.getByText("b")).toBeTruthy());
  expect(screen.queryByText("a")).toBeNull();
  client.clear();
});

it("signs out without deleting account drafts or replaying a request", async () => {
  const client = createQueryClient();
  client.setQueryData(keys.session, session("a"));
  client.setQueryData(keys.private.diagrams("a", ""), ["private"]);
  localStorage.setItem("dg:cloud-draft:a:", "unsaved");
  const fetcher = vi.fn(async (path: string) => path === "/auth/logout" ? new Response(null, {status:204}) : Response.json({cloud:true,user:null,google:true}));
  vi.stubGlobal("fetch", fetcher);
  let signOut: ReturnType<typeof useSignOut>;
  function Control() { signOut = useSignOut(); return null; }
  render(<QueryClientProvider client={client}><Control /></QueryClientProvider>);
  await act(async () => { await signOut!.mutateAsync(); });
  expect(client.getQueryData(keys.private.diagrams("a", ""))).toBeUndefined();
  expect(localStorage.getItem("dg:cloud-draft:a:")).toBe("unsaved");
  expect(fetcher.mock.calls.filter(([path]) => path === "/auth/logout")).toHaveLength(1);
  client.clear();
});
