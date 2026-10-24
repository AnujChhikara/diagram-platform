import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "./app/App.tsx";
import { createQueryClient } from "./app/query-client.ts";
import { initTheme } from "./shared/theme.ts";
import { loadPolyfills } from "./shared/ui.ts";

import "./styles/base.css";
import "./styles/code.css";
import "./styles/home.css";
import "./styles/docs.css";
import "./styles/agents.css";
import "./styles/diagrams.css";
import "./styles/publishing.css";
import "./styles/teams.css";
import "./styles/share.css";
import "./styles/editor.css";
import "./styles/app.css";
import "./styles/account.css";

const queryClient = createQueryClient();

initTheme();
void loadPolyfills();

const container = document.getElementById("root");
if (!container) throw new Error("the app root is missing");

/**
 * In development the mock cloud worker (MSW) answers every cloud endpoint, so
 * sign-in, saving, teams, invites, tokens and the account page all work with
 * the local render server alone. Set VITE_MOCK_CLOUD=0 to talk to a real
 * backend instead. Never starts in a production build.
 */
async function bootstrap(): Promise<void> {
  if (import.meta.env.DEV && import.meta.env.VITE_MOCK_CLOUD !== "0") {
    try {
      const { startMockWorker } = await import("./mocks/browser.ts");
      await startMockWorker();
    } catch (error) {
      console.warn("The mock cloud did not start; falling back to the real API.", error);
    }
  }
  createRoot(container!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

void bootstrap();
