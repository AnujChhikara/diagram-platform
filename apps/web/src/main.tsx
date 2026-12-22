import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "./app/App.tsx";
import { createQueryClient } from "./app/query-client.ts";
import { initTheme } from "./shared/theme.ts";
import { loadPolyfills } from "./shared/ui.ts";

import "./styles/tailwind.css";

const queryClient = createQueryClient();

initTheme();
void loadPolyfills();

const container = document.getElementById("root");
if (!container) throw new Error("the app root is missing");

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
