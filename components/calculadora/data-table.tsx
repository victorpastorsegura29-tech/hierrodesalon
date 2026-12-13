import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface DataColumn {
  header: string;
  /** Las cifras se alinean a la derecha y van en fuente monoespaciada. */
  numeric?: boolean;
  /** Texto para lectores de pantalla si la cabecera es una abreviatura. */
  title?: string;
  /**
   * Clases extra para la columna entera. Para quitar una columna en el móvil:
   * "max-sm:hidden" (su dato se repite entonces dentro de la primera celda).
   */
  className?: string;
}

interface DataTableProps {
  /** Descripción de la tabla para lectores de pantalla. */
  caption: string;
  columns: DataColumn[];
  /** Cada fila es una lista de celdas, en el mismo orden que las columnas. */
  rows: Array<{ key: string; cells: ReactNode[]; muted?: boolean }>;
  className?: string;
}

/**
 * Tabla de resultados (circuitos, tomas...). En el móvil las columnas menos
 * importantes se ocultan y su dato pasa a la primera celda, para que la
 * tabla quepa sin desplazarla; si aun así no cabe, se desplaza en horizontal
 * dentro de su tarjeta, sin mover la página.
 */
export function DataTable({ caption, columns, rows, className }: DataTableProps) {
  return (
    <div className={cn("-mx-4 overflow-x-auto sm:-mx-6", className)} tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-y border-border bg-muted/60">
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                title={column.title}
                className={cn(
                  "label-instrument px-2 py-2.5 whitespace-nowrap text-muted-foreground first:pl-4 last:pr-4 sm:px-3 sm:first:pl-6 sm:last:pr-6",
                  column.numeric && "text-right",
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={cn("border-b border-border last:border-b-0", row.muted && "text-muted-foreground")}>
              {row.cells.map((cell, index) => {
                const column = columns[index];
                const className = cn(
                  "px-2 py-3 align-top first:pl-4 last:pr-4 sm:px-3 sm:first:pl-6 sm:last:pr-6",
                  column?.numeric ? "text-right font-mono font-medium whitespace-nowrap" : "leading-snug",
                  column?.className,
                );
                return index === 0 ? (
                  <th key={index} scope="row" className={cn(className, "font-semibold text-foreground")}>
                    {cell}
                  </th>
                ) : (
                  <td key={index} className={className}>
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
