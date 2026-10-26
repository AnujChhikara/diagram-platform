import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster } from "sonner";
import "sonner/dist/styles.css";
import { useScheme } from "../app/use-scheme.ts";

function findActiveDialogTarget(): HTMLElement {
  const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog"));
  const openModalDialogs = dialogs.filter((dialog) => {
    if (!dialog.open) return false;
    if (typeof dialog.matches === "function") {
      try {
        return dialog.matches(":modal");
      } catch {
        return dialog.open;
      }
    }
    return dialog.open;
  });
  return openModalDialogs.length > 0 ? openModalDialogs[openModalDialogs.length - 1]! : document.body;
}

export function Notifications() {
  const scheme = useScheme();
  const [host] = useState<HTMLElement>(() => {
    const el = document.createElement("div");
    el.style.display = "contents";
    return el;
  });

  useEffect(() => {
    const reconcile = () => {
      const target = findActiveDialogTarget();
      if (host.parentElement !== target) {
        target.appendChild(host);
      }
    };

    if (host.parentElement !== document.body) {
      document.body.appendChild(host);
    }
    reconcile();

    const observer = new MutationObserver(() => {
      reconcile();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });

    return () => {
      observer.disconnect();
      if (host.parentElement) {
        host.parentElement.removeChild(host);
      }
    };
  }, [host]);

  return createPortal(
    <Toaster
      theme={scheme === "dark" ? "dark" : "light"}
      position="top-right"
      closeButton
      visibleToasts={3}
      duration={4000}
      toastOptions={{
        style: {
          background: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "16px",
          fontFamily: "var(--font-sans)",
          fontSize: "14px",
        },
      }}
      offset={{
        top: "calc(var(--header-height) + 16px)",
        right: "24px",
      }}
      mobileOffset={{
        top: "calc(var(--header-height) + 12px)",
        left: "16px",
        right: "16px",
      }}
    />,
    host
  );
}
