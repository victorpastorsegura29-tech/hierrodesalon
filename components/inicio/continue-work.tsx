"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileText, History } from "lucide-react";
import { SESSION_CHANGE_EVENT } from "@/lib/cuentas/sesion-local";
import type { Work } from "@/lib/obra/continuidad";

export function ContinueWork({ compact = false }: { compact?: boolean }) {
  const [items, setItems] = useState<Work[]>([]);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const reader = localStorage.length ? await import("@/lib/obra/continuidad") : null;
        if (active) setItems(reader?.recentWork() ?? []);
      } catch {
        if (active) setItems([]);
      }
    }
    const events = ["storage", "pageshow", "focus", SESSION_CHANGE_EVENT];
    events.forEach(event => window.addEventListener(event, refresh));
    void refresh();
    return () => {
      active = false;
      events.forEach(event => window.removeEventListener(event, refresh));
    };
  }, []);

  if (compact) {
    if (!items.length) return null;
    const dated = items.find(item => item.updated);
    const draft = items.find(item => !item.updated);
    return (
      <div className="border-b border-border bg-muted">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-1 text-sm sm:px-6">
          {/* Los editores leen window.location.search al montarse. Abrir la URL completa garantiza el id correcto. */}
          {dated && (
            <a href={dated.href} className="flex min-h-11 items-center gap-2 font-semibold hover:underline">
              <History aria-hidden className="size-4 shrink-0" />
              <span>{draft ? "Último con fecha" : "Continuar"} · {dated.kind}</span>
            </a>
          )}
          {draft && (
            <a href={draft.href} className="flex min-h-11 items-center gap-2 font-semibold hover:underline">
              <FileText aria-hidden className="size-4 shrink-0" />
              {dated ? draft.kind : "Continuar · " + draft.kind}
            </a>
          )}
          <Link href="/en-la-obra#continuar" className="flex min-h-11 items-center gap-2 hover:underline">
            Ver trabajos recientes
          </Link>
        </div>
      </div>
    );
  }
  return (
    <section id="continuar" aria-labelledby="continuar-titulo" className="my-8 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="continuar-titulo" className="section-title">Continuar trabajo</h2>
        <Link href="/proyectos" className="flex min-h-11 items-center text-sm underline">Mis proyectos en la cuenta</Link>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        {items.length ? "Últimos guardados en este navegador. Abre un trabajo para seguir editándolo." : "Aquí aparecerán los expedientes, presupuestos, actas y partes que guardes en este navegador."}
      </p>
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(item => (
          <li key={item.href} className="min-w-0">
            <a href={item.href} className="block h-full rounded-card border border-border border-l-[3px] border-l-primary bg-card px-4 py-3 transition-colors duration-150 hover:bg-muted">
              <span className="block text-sm text-muted-foreground">{item.kind}</span>
              <strong className="block text-[1.0625rem] leading-snug wrap-anywhere">{item.title.trim() || "Sin nombre"}</strong>
              <span className="text-xs text-muted-foreground">
                {item.linked ? "Vinculado al proyecto abierto" : "En este dispositivo"}
                {item.updated && " · " + new Date(item.updated).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
