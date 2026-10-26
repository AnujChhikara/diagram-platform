# Web UI conventions

- Reuse the shared design tokens in `src/styles/theme.css` and the shadcn components in `src/components/ui/`. Do not introduce page-specific radius overrides for ordinary controls.
- Corners: 8px small details, 12px controls/menus, 16px cards/panels/dialogs. Pills may remain fully rounded.
- Spacing: use the 4px scale; standard dialog/panel padding is 24px, field spacing 8px, desktop page gutters 24px and phone gutters 16px. Keep each page's sections aligned to its shared container.
- Standard form controls/buttons are 44px high; large actions are 48px. Explicit compact editor/tool controls may retain their denser sizes when required by the workbench layout. Do not enlarge fixed toolbars blindly.
- Use shared Input, Select and Button components for new forms. Custom Select content inside a native modal must use its `portalContainer` so it remains interactive in the modal's top layer.
- Status notifications go through `toast` from `src/shared/ui.ts`, backed by Sonner: success/error/info/warning. Keep one Notifications host in App, at the top right, and preserve theme and modal handling. Do not use browser alert(), or create per-page toasters.
- Keep destructive confirmations and persistent inline validation/retry states; a toast does not replace required user consent or form context. Notify on user actions, not repeatedly on every render/refetch.
- Preserve the existing fonts, editor renderer, auth/role gates, quota accounting and honest feature-availability labels while styling UI.
