import { NavLink } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { AccountSlot, ThemeToggle } from "./AccountSlot.tsx";
import { AppLink } from "./AppLink.tsx";
import { BrandMark } from "./Icons.tsx";

const NAV = [
  { to: paths.editor, label: "Editor" },
  { to: paths.docs, label: "Docs" },
  { to: paths.agents, label: "Agents" },
  { to: paths.diagrams, label: "Diagrams" },
];

export function Header() {
  return (
    <header className="site-header">
      <AppLink className="brand" href={paths.home} translate="no">
        <BrandMark />
        dg
      </AppLink>
      <nav className="site-nav" aria-label="Main">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end>
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="header-end">
        <ThemeToggle />
        <AccountSlot />
      </div>
    </header>
  );
}
