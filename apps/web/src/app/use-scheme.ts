import { useEffect, useState } from "react";
import { onSchemeChange, renderedScheme, type Scheme } from "../shared/theme.ts";

/** The theme the page is currently rendered in; follows the toggle and the system. */
export function useScheme(): Scheme {
  const [scheme, setScheme] = useState<Scheme>(() => renderedScheme());
  useEffect(() => onSchemeChange(setScheme), []);
  return scheme;
}
