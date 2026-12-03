import "@fontsource-variable/funnel-display";
import "@fontsource-variable/funnel-sans";
import "./index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { Toaster } from "sonner";
import { App } from "./App";
import { PageError } from "./components/PageError";
import { ApiError } from "./lib/api";
import { AuthProvider } from "./lib/auth";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Offline requests should fail, so pages can say so. By default they're paused, which looks like an empty
      // page or endless loading. "always" also turns off reloading when the connection returns, so turn it back on.
      networkMode: "always",
      refetchOnReconnect: true,
      retry: (count, err) => !(err instanceof ApiError && [401, 403, 404].includes(err.status)) && count < 2,
    },
  },
});

// A data router, because useBlocker (the unsaved-changes warning) needs one. <App /> still defines the routes.
// Without errorElement, React Router shows users its own technical error page.
const router = createBrowserRouter([{ path: "*", element: <App />, errorElement: <PageError /> }]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toaster position="bottom-right" closeButton toastOptions={{ className: "!rounded-2xl !font-sans !border-0 !bg-surface !text-fg !shadow-lift" }} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
