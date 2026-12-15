"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AlertItem } from "@/lib/agenda/avisos";
import { dayLabel, monthDays, monthName, monthStart, weekdayMondayFirst, yearMonth } from "@/lib/agenda/fechas";
import { cn } from "@/lib/utils";
import { AlertCard, type AlertActions } from "./tarjeta-aviso";

const WEEKDAY_INITIALS = ["L", "M", "X", "J", "V", "S", "D"];

const dotColor = (alert: AlertItem) =>
  alert.type === "cita" ? "bg-primary" : alert.urgency === "vencido" ? "bg-bad" : "bg-warn";

interface CalendarViewProps {
  today: string;
  month: { year: number; month: number };
  onMonthChange: (month: { year: number; month: number }) => void;
  selected: string;
  onSelect: (date: string) => void;
  byDate: Map<string, AlertItem[]>;
  actions: AlertActions;
  onNewAppointment: (date: string) => void;
}

/** Mes con puntos en los días con algo anotado; debajo, lo del día elegido. */
export function CalendarView({ today, month, onMonthChange, selected, onSelect, byDate, actions, onNewAppointment }: CalendarViewProps) {
  const first = monthStart(month.year, month.month);
  const offset = weekdayMondayFirst(first);
  const days = monthDays(month.year, month.month);
  const cells: (string | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: days }, (_, index) => `${first.slice(0, 8)}${String(index + 1).padStart(2, "0")}`),
  ];
  while (cells.length % 7) cells.push(null);

  const move = (delta: number) => {
    const total = month.year * 12 + month.month - 1 + delta;
    onMonthChange({ year: Math.floor(total / 12), month: (total % 12) + 1 });
  };

  const selectedItems = byDate.get(selected) ?? [];
  const isCurrentMonth = yearMonth(today).year === month.year && yearMonth(today).month === month.month;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
      <section aria-label="Calendario" className="rounded-card border border-border bg-card p-3 shadow-card sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="compact" className="size-11 px-0" onClick={() => move(-1)} aria-label="Mes anterior">
            <ChevronLeft aria-hidden />
          </Button>
          <div className="text-center">
            <p className="text-lg font-bold text-foreground capitalize" aria-live="polite">
              {monthName(month.month)} {month.year}
            </p>
            {!isCurrentMonth ? (
              <button
                type="button"
                className="text-sm font-medium text-primary-text hover:underline"
                onClick={() => {
                  onMonthChange(yearMonth(today));
                  onSelect(today);
                }}
              >
                Volver a hoy
              </button>
            ) : null}
          </div>
          <Button variant="ghost" size="compact" className="size-11 px-0" onClick={() => move(1)} aria-label="Mes siguiente">
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="mt-2 grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground" aria-hidden>
          {WEEKDAY_INITIALS.map((initial) => (
            <span key={initial} className="py-1.5">
              {initial}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1" role="grid">
          {cells.map((date, index) =>
            date ? (
              <button
                key={date}
                type="button"
                onClick={() => onSelect(date)}
                aria-pressed={date === selected}
                aria-label={`${dayLabel(date)}${byDate.get(date)?.length ? `, ${byDate.get(date)!.length} anotaciones` : ""}`}
                className={cn(
                  "flex aspect-square min-h-11 flex-col items-center justify-center gap-1 rounded-control text-[0.9375rem] font-medium transition-colors",
                  date === selected ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
                  date === today && date !== selected && "ring-2 ring-primary/50 ring-inset",
                )}
              >
                <span>{Number(date.slice(8))}</span>
                <span className="flex h-1.5 gap-0.5" aria-hidden>
                  {(byDate.get(date) ?? []).slice(0, 3).map((alert) => (
                    <span key={alert.id} className={cn("size-1.5 rounded-full", date === selected ? "bg-primary-foreground" : dotColor(alert))} />
                  ))}
                </span>
              </button>
            ) : (
              <span key={`empty-${index}`} />
            ),
          )}
        </div>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" /> Cita
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warn" /> Vence pronto
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-bad" /> Vencido
          </span>
        </p>
      </section>

      <section aria-labelledby="dia-elegido">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="dia-elegido" className="text-lg font-bold text-foreground first-letter:uppercase">
            {dayLabel(selected)}
          </h2>
          <Button size="compact" variant="outline" onClick={() => onNewAppointment(selected)}>
            <Plus aria-hidden />
            Cita este día
          </Button>
        </div>
        {selectedItems.length ? (
          <ul className="mt-3 grid gap-3">
            {selectedItems.map((alert) => (
              <AlertCard key={alert.id} alert={alert} today={today} actions={actions} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-card border border-dashed border-border px-4 py-6 text-center text-[0.9375rem] text-muted-foreground">
            Nada anotado este día.
          </p>
        )}
      </section>
    </div>
  );
}
