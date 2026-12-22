import type { AnchorHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";
import { canonicalPath, isExternalHref } from "../app/paths.ts";

type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  children: ReactNode;
};

/**
 * An internal link that stays in the app: the router takes over, the document
 * is never reloaded, and browser history keeps working. External links and
 * downloads stay plain anchors.
 */
export function AppLink({ href, children, ...rest }: AppLinkProps) {
  if (isExternalHref(href) || rest.download !== undefined) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link to={canonicalPath(href)} {...rest}>
      {children}
    </Link>
  );
}
