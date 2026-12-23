import { cn } from "@/lib/utils";

/**
 * Derivación de un esquema unifilar: la línea que sale del embarrado, el
 * contacto abierto y la línea que sigue. Es el mismo dibujo del logo. Dentro de
 * un `.circuit-link` el contacto se cierra al pasar el ratón, al llegar con el
 * teclado o al pulsar (app/globals.css). Solo es dibujo: el nombre va aparte.
 */
export function Contact({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 24" aria-hidden className={cn("h-6 w-14 shrink-0 overflow-visible", className)} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
      <path d="M0 16H17" strokeLinecap="butt" />
      <path className="contact-blade" d="M17 16H38" />
      <path d="M38 16H56" strokeLinecap="butt" />
      <circle className="contact-dot" cx={38} cy={16} r={3.5} fill="currentColor" stroke="none" />
    </svg>
  );
}
