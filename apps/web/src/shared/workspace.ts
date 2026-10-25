import { listTeams, type Role, type Team } from "./cloud.ts";
import { readStorage, writeStorage } from "./ui.ts";

const SPACE_KEY = "dg:space";
export const PERSONAL = "";
const MANAGE = "__manage";

export type Workspace = { space: string; name: string; role: Role };

export function chosenSpace(): string {
  const fromUrl = new URLSearchParams(location.search).get("space");
  return fromUrl ?? readStorage<string>(SPACE_KEY, PERSONAL);
}

export function rememberSpace(space: string): void {
  writeStorage(SPACE_KEY, space);
}

export async function workspaces(signal?: AbortSignal): Promise<{ teams: Team[]; current: Workspace }> {
  const teams = await listTeams(signal);
  const wanted = chosenSpace();
  const team = teams.find((item) => item.space === wanted);
  if (wanted !== PERSONAL && !team) {
    if (new URLSearchParams(location.search).has("space")) throw new Error("You do not have access to this workspace");
    rememberSpace(PERSONAL);
  }
  return { teams, current: team ? { space: team.space, name: team.name, role: team.role } : { space: PERSONAL, name: "Personal", role: "owner" } };
}

export function spaceSelect(teams: readonly Team[], current: string, onChange: (space: string) => void, navigate?: (path: string) => void): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = "select space-select h-[34px] pl-[10px] pr-[30px] rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] text-[color:var(--text)] font-inherit text-[13.5px] font-medium appearance-none cursor-pointer transition-colors duration-150 hover:border-[var(--text-faint)] bg-[linear-gradient(45deg,transparent_50%,currentColor_50%),linear-gradient(135deg,currentColor_50%,transparent_50%)] bg-[position:right_15px_center,right_10px_center] bg-[size:5px_5px] bg-no-repeat";
  select.setAttribute("aria-label", "Workspace");
  select.append(new Option("Personal", PERSONAL, false, current === PERSONAL));
  for (const team of teams) select.append(new Option(`${team.name}${team.role === "viewer" ? " (view only)" : ""}`, team.space, false, team.space === current));
  select.append(new Option("Manage teams…", MANAGE));
  select.addEventListener("change", () => {
    if (select.value === MANAGE) {
      if (navigate) navigate("/teams");
      else location.href = "/teams";
      return;
    }
    rememberSpace(select.value);
    onChange(select.value);
  });
  return select;
}
