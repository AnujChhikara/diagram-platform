import type { AnchorHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";
import { canonicalPath, isExternalHref } from "../app/paths.ts";

type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  children: ReactNode;
};

/**
 * An internal link that stays in the app: the router takes over, the document
 * is never reloaded, and the browser history keeps working. External links
 * (and the OAuth sign-in, which is a real navigation) stay plain anchors.
 */
export function AppLink({ href, children, ...rest }: AppLinkProps) {
  if (isExternalHref(href) || href.startsWith("/auth/") || rest.download !== undefined) {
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
