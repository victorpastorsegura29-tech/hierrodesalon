import Link from "next/link";
import type { ReactNode } from "react";
import { owner } from "@/config/sitio";
import { EmailLink } from "./email-link";

/** Dato del titular o un aviso bien visible si aún falta (no se publica así). */
export function OwnerField({ value, missing }: { value: string | null; missing: string }) {
  if (value) return <>{value}</>;
  return <span className="rounded-tag bg-warn-soft px-1.5 font-semibold text-warn-text">[{missing}]</span>;
}

/** Correo de contacto como enlace. */
export function ContactLink() {
  return owner.contactEmail ? (
    <EmailLink address={owner.contactEmail} className="text-foreground underline underline-offset-4" />
  ) : (
    <OwnerField value={null} missing="Pendiente: correo de contacto" />
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-foreground underline underline-offset-4">
      {children}
    </Link>
  );
}

export function Strong({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

export function LegalSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl font-extrabold tracking-[-0.02em] text-foreground">{title}</h2>
      <div className="mt-3 grid gap-3 text-base leading-relaxed text-pretty text-muted-foreground">{children}</div>
    </section>
  );
}

/** Página legal: etiqueta, título, entradilla y secciones. */
export function LegalPage({ label, title, intro, updated, children }: { label: string; title: string; intro: ReactNode; updated: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <p className="label-instrument text-primary-text">{label}</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p>
        <p className="mt-3 text-sm text-muted-foreground">Última actualización: {updated}</p>
      </header>
      <div className="mt-10 grid gap-10">{children}</div>
    </div>
  );
}
