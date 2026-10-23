# Mobile navigation

At widths up to 720px the header is now one 64px row with brand, theme, account/sign-in and navigation controls. A menu button opens a full-width panel below it instead of keeping all navigation links in a cramped second row. The panel overlays the page rather than moving the content and has bounded scrolling for short landscape viewports.

The button exposes its expanded state and controlled navigation landmark. Links follow the trigger in keyboard order. Escape closes the panel and restores trigger focus. Selecting a route, interacting outside the panel or switching to desktop closes it. Theme, account, sign-in, navigation trigger and navigation links have 44px touch targets. Keyboard navigation stays instant.

Desktop navigation keeps the same centered layout and 56px header. The mobile account popover and page offsets follow the shared header-height token. The homepage decorative gradient is clipped horizontally: previously it caused document widths of 741px in a 709px tablet viewport; the document now stays at 709px. It also removes the same overflow on desktop without changing the live diagram component.

Verification: 868 tests passed (23 existing compatibility skips), TypeScript checks, web build, Worker deployment dry run and independent code review passed. Browser checks covered 320px and 390px phones, the 720/721px breakpoint, keyboard Tab/Escape and a short landscape viewport. At 390px open navigation links measured 347 × 44px. Desktop navbar coordinates stayed unchanged. Browser emulation does not establish physical phone touch behavior; hardware verification remains outstanding.

Deployed 2026-10-23 as Worker version `8f802d26-8534-4d37-a594-1210c54625f2`. Production checks confirmed a 64px header, 44px sign-in and menu targets, no horizontal document overflow at 390px, and automatic menu dismissal after selecting Docs. The temporary viewport override was reset after verification.

![Compact mobile header on production](references/mobile-header-closed.png)

![Expanded mobile navigation on production](references/mobile-header-open.png)
