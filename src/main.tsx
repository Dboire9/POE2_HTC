import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import "./index.css"
import { initSentry, ErrorBoundary } from "./lib/sentry"
import { ErrorFallback } from "./ErrorFallback"
import { clearStaleCache } from "./lib/cacheVersion"
import { installTranslateGuard } from "./lib/translateGuard"
import { Analytics } from '@vercel/analytics/react';

// Off unless VITE_SENTRY_DSN was set at BUILD time; loads in its own chunk when it is.
initSentry();

// Before React renders anything: a page the browser translates must not crash on React's next update.
installTranslateGuard();

clearStaleCache();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary fallback={<ErrorFallback />}>
      <App />
      <Analytics />
    </ErrorBoundary>
  </React.StrictMode>,
)
