import { cloudStatus, signInUrl, signOut, type Account } from "./cloud.ts";
import { toast } from "./ui.ts";

function initials(account: Account): string {
  const source = account.name ?? account.email;
  return source
    .split(/[\s@.]+/)
    .filter((part) => part !== "")
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function avatar(account: Account): HTMLElement {
  const holder = document.createElement("span");
  holder.className = "avatar";
  if (account.avatarUrl) {
    const image = Object.assign(document.createElement("img"), { src: account.avatarUrl, alt: "", referrerPolicy: "no-referrer" });
    holder.append(image);
  } else {
    holder.textContent = initials(account);
  }
  return holder;
}

function signedInMenu(account: Account): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "account";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "account-trigger";
  trigger.setAttribute("aria-label", `Account: ${account.email}`);
  trigger.setAttribute("popovertarget", "account-menu");
  trigger.append(avatar(account));
  const menu = document.createElement("div");
  menu.id = "account-menu";
  menu.className = "account-menu";
  menu.popover = "auto";
  const who = document.createElement("div");
  who.className = "account-who";
  who.append(Object.assign(document.createElement("strong"), { textContent: account.name ?? account.email }), Object.assign(document.createElement("span"), { textContent: account.email }));
  const mine = Object.assign(document.createElement("a"), { className: "account-item", href: "/diagrams.html", textContent: "My diagrams" });
  const teams = Object.assign(document.createElement("a"), { className: "account-item", href: "/teams.html", textContent: "Teams" });
  const out = Object.assign(document.createElement("button"), { type: "button", className: "account-item", textContent: "Sign out" });
  out.addEventListener("click", async () => {
    try {
      await signOut();
      location.reload();
    } catch {
      toast("Could not sign out", "error");
    }
  });
  menu.append(who, mine, teams, out);
  wrapper.append(trigger, menu);
  return wrapper;
}

function addDiagramsLink(header: Element): void {
  const nav = header.querySelector(".site-nav");
  if (!nav || nav.querySelector('a[href="/diagrams.html"]')) return;
  const link = Object.assign(document.createElement("a"), { href: "/diagrams.html", textContent: "Diagrams" });
  if (location.pathname.startsWith("/diagrams")) link.setAttribute("aria-current", "page");
  nav.prepend(link);
}

export async function initAccount(): Promise<void> {
  const header = document.querySelector(".site-header");
  const toggle = header?.querySelector(".theme-toggle");
  if (!header || !toggle) return;
  const status = await cloudStatus();
  if (!status.available) return;
  if (status.user) {
    addDiagramsLink(header);
    toggle.before(signedInMenu(status.user));
    return;
  }
  const link = Object.assign(document.createElement("a"), { className: "btn btn-primary account-signin", href: signInUrl(), textContent: "Sign in" });
  toggle.before(link);
}
