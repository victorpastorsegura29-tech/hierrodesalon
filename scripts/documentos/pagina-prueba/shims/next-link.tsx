import type { AnchorHTMLAttributes, ReactNode } from "react";

// Sustituto de next/link para la página de prueba: un enlace normal.
export default function Link({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
