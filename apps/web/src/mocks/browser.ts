/* Starts the service worker that mocks the cloud API. Only ever imported
   during development (see main.tsx), never bundled into a production build. */
import { setupWorker } from "msw/browser";
import { handlers } from "./handlers.ts";
import { resetMockCloud } from "./store.ts";

export async function startMockWorker(): Promise<void> {
  const worker = setupWorker(...handlers);
  // Render/format/export fall through to the real dev render server.
  await worker.start({ onUnhandledFrame: "bypass", quiet: true });
  window.resetMockCloud = resetMockCloud;
  console.info("Mock cloud is running — cloud save, teams, invites, tokens and account are simulated locally. Call resetMockCloud() in the console for a fresh workspace.");
}
