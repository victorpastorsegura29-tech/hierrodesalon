"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Correo como enlace que no se rompe. Cloudflare esconde de los robots
 * cualquier dirección que vea en el HTML y la cambia por un enlace a
 * /cdn-cgi/l/email-protection, que sin JavaScript da error 404. Aquí el HTML
 * lleva la dirección partida (el «@» en su propio elemento) y sin enlace;
 * el «mailto:» se pone ya en el navegador.
 */
export function EmailLink({ address, className }: { address: string; className?: string }) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const at = address.indexOf("@");
  const user = address.slice(0, at);
  const domain = address.slice(at + 1);
  return (
    <a href={inBrowser ? `mailto:${user}@${domain}` : undefined} className={className}>
      {user}
      <span>@</span>
      {domain}
    </a>
  );
}
