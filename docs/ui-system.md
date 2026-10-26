# Shared UI system

The web app uses Inter/IBM Plex Mono, its existing light palette and black/zinc dark surfaces. Shared tokens are defined in `apps/web/src/styles/theme.css`; shadcn controls are in `apps/web/src/components/ui/`.

| Element | Standard |
| --- | --- |
| Small details | 8px radius |
| Inputs, buttons and menus | 12px radius |
| Cards, panels and dialogs | 16px radius |
| Form controls / large actions | 44px / 48px height |
| Dialog and standard panel padding | 24px |
| Field spacing | 8px |
| Page gutters | 24px desktop, 16px phone |

Use the 4px spacing scale and a common container for sections of the same page. Existing compact editor toolbar controls are a deliberate density exception; fully rounded category pills are also intentional. Explicit component dimensions can override shared defaults when their function requires it.

## Notifications

`Notifications` is mounted once outside route boundaries in `App`. The `toast(message, tone)` helper in `shared/ui.ts` dispatches to Sonner, with success as the default for the existing positive action messages. Error messages remain errors; info and warning are available explicitly. The host follows the app's chosen theme and uses the top right, below the navigation bar, with phone-safe offsets and a close button.

The same stable toast host moves inside an open native modal to stay above the browser's top layer and remain interactive. It returns to the body when that modal closes or is removed. Moving the host does not mount another Toaster.

Use confirmation dialogs for destructive decisions and retain persistent inline validation/retry messages. Avoid browser alerts, duplicate toast hosts, notifications on every render, and claims that a requested download has completed before the browser confirms it.
