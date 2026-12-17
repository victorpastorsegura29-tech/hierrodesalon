"use client";

import { useId } from "react";
import type { ProjectSummary } from "@/lib/proyectos/proyectos";

interface ProjectSelectProps {
  /** Proyecto elegido; null = ninguno. */
  value: string | null;
  projects: ReadonlyArray<ProjectSummary>;
  onChange: (project: ProjectSummary | null) => void;
  /** Aún no se sabe qué proyectos hay en la cuenta. */
  loading?: boolean;
  hint?: string;
  className?: string;
}

/**
 * Desplegable para decir a qué proyecto de la cuenta pertenece un acta, un
 * parte o un presupuesto. Sin proyectos no se pinta nada.
 */
export function ProjectSelect({ value, projects, onChange, loading = false, hint, className }: ProjectSelectProps) {
  const id = useId();
  const known = value === null || projects.some((project) => project.id === value);
  if (projects.length === 0 && value === null) return null;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
        Proyecto
      </label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(event) => onChange(projects.find((project) => project.id === event.target.value) ?? null)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card px-3 text-base text-foreground"
      >
        <option value="">Ninguno</option>
        {known ? null : <option value={value ?? ""}>{loading ? "Cargando tus proyectos…" : "Un proyecto que ya no está en tu cuenta"}</option>}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
