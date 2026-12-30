import { describe, expect, it } from "vitest";
import { buildAlerts, urgencyFor } from "@/lib/agenda/avisos";
import { DAMAGED_COPY_KEY, loadAgenda, parseAgenda, saveAgenda, serializeAgenda, STORAGE_KEY } from "@/lib/agenda/almacen";
import { addDays, addMonths, addYears, daysBetween, isIsoDate, relativeLabel, weekdayMondayFirst } from "@/lib/agenda/fechas";
import { buildIcs, escapeIcsText, foldIcsLine } from "@/lib/agenda/ics";
import { initialInspection, periodicInspection } from "@/lib/agenda/inspecciones";
import { greetingFor, whatsappNumber } from "@/lib/agenda/mensajes";
import { AGENDA_TEXT_MAX, emptyAgenda, type AgendaData, type Installation } from "@/lib/agenda/tipos";

function installation(overrides: Partial<Installation> = {}): Installation {
  return {
    id: "i1",
    clientId: "c1",
    address: "C/ Mayor 1, Valencia",
    kind: "vivienda",
    powerKw: 9.2,
    parkingSpaces: null,
    initialOverride: "auto",
    certificateDate: "2022-03-15",
    inspections: [],
    notes: "",
    createdAt: "2026-12-15",
    ...overrides,
  };
}

describe("fechas", () => {
  it("valida fechas reales", () => {
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2023-02-29")).toBe(false);
    expect(isIsoDate("2023-2-1")).toBe(false);
  });
  it("suma meses y años de fecha a fecha, ajustando al último día del mes", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
    expect(addYears("2024-02-29", 5)).toBe("2029-02-28");
    expect(addMonths("2026-12-15", -12)).toBe("2025-12-15");
  });
  it("cuenta días y semanas", () => {
    expect(daysBetween("2026-12-15", "2027-01-15")).toBe(31);
    expect(weekdayMondayFirst("2026-12-15")).toBe(1); // martes
    expect(relativeLabel("2026-12-16", "2026-12-15")).toBe("mañana");
    expect(relativeLabel("2026-12-05", "2026-12-15")).toBe("hace 10 días");
  });
  it("nunca dice «1 meses» ni «1 años»", () => {
    expect(relativeLabel("2027-01-29", "2026-12-15")).toBe("en 45 días");
    expect(relativeLabel("2028-12-14", "2026-12-15")).toBe("en 2 años"); // 730 días justos
    expect(relativeLabel("2031-12-15", "2026-12-15")).toBe("en 5 años");
    for (let days = 2; days < 4000; days += 1) expect(relativeLabel(addDays("2026-12-15", days), "2026-12-15")).not.toMatch(/ 1 (días|meses|años)$/);
  });
});

describe("inspección inicial (ITC-BT-05, 4.1)", () => {
  it("vivienda: no", () => {
    expect(initialInspection(installation()).required).toBe(false);
  });
  it("pública concurrencia: siempre", () => {
    expect(initialInspection(installation({ kind: "publica-concurrencia", powerKw: 3 })).required).toBe(true);
  });
  it("umbrales de potencia: estrictamente superior", () => {
    expect(initialInspection(installation({ kind: "piscina", powerKw: 10 })).required).toBe(false);
    expect(initialInspection(installation({ kind: "piscina", powerKw: 10.5 })).required).toBe(true);
    expect(initialInspection(installation({ kind: "local-mojado", powerKw: 25 })).required).toBe(false);
    expect(initialInspection(installation({ kind: "alumbrado-exterior", powerKw: 5.1 })).required).toBe(true);
    expect(initialInspection(installation({ kind: "industrial", powerKw: 100 })).required).toBe(false);
    expect(initialInspection(installation({ kind: "industrial", powerKw: 150 })).required).toBe(true);
  });
  it("aparcamientos: desde 25 plazas", () => {
    expect(initialInspection(installation({ kind: "aparcamiento", parkingSpaces: 24 })).required).toBe(false);
    expect(initialInspection(installation({ kind: "aparcamiento", parkingSpaces: 25 })).required).toBe(true);
    expect(initialInspection(installation({ kind: "aparcamiento", parkingSpaces: null })).missing).toBe("plazas");
  });
  it("sin potencia no se puede decidir", () => {
    const check = initialInspection(installation({ kind: "piscina", powerKw: null }));
    expect(check.required).toBeNull();
    expect(check.missing).toBe("potencia");
  });
  it("lo marcado a mano manda", () => {
    expect(initialInspection(installation({ kind: "vivienda", initialOverride: "si" })).required).toBe(true);
    expect(initialInspection(installation({ kind: "quirofano", initialOverride: "no" })).required).toBe(false);
  });
});

describe("inspecciones periódicas (ITC-BT-05, 4.2)", () => {
  it("cada 5 años desde el certificado si no hay inspecciones anotadas", () => {
    const plan = periodicInspection(installation({ kind: "publica-concurrencia", certificateDate: "2022-03-15" }));
    expect(plan.everyYears).toBe(5);
    expect(plan.nextDue).toBe("2027-03-15");
    expect(plan.baseLabel).toBe("el certificado");
  });
  it("desde la última inspección", () => {
    const plan = periodicInspection(
      installation({
        kind: "publica-concurrencia",
        inspections: [
          { id: "a", date: "2023-06-01", result: "favorable", body: "", notes: "" },
          { id: "b", date: "2021-01-10", result: "favorable", body: "", notes: "" },
        ],
      }),
    );
    expect(plan.nextDue).toBe("2028-06-01");
    expect(plan.baseLabel).toBe("la última inspección");
  });
  it("zonas comunes: 10 años solo por encima de 100 kW", () => {
    expect(periodicInspection(installation({ kind: "zonas-comunes", powerKw: 100 })).everyYears).toBeNull();
    const plan = periodicInspection(installation({ kind: "zonas-comunes", powerKw: 120, certificateDate: "2020-01-31" }));
    expect(plan.everyYears).toBe(10);
    expect(plan.nextDue).toBe("2030-01-31");
  });
  it("vivienda: sin inspecciones periódicas", () => {
    expect(periodicInspection(installation()).nextDue).toBeNull();
  });
  it("condicionada: 6 meses para corregir", () => {
    const plan = periodicInspection(
      installation({ kind: "piscina", powerKw: 15, inspections: [{ id: "a", date: "2026-08-31", result: "condicionada", body: "", notes: "" }] }),
    );
    expect(plan.fixDeadline).toBe("2027-02-28");
  });
  it("negativa: queda pendiente ya, sin contar otros 5 años, hasta que se anote otra inspección", () => {
    const failed = installation({ kind: "publica-concurrencia", inspections: [{ id: "a", date: "2026-12-01", result: "negativa", body: "", notes: "" }] });
    const plan = periodicInspection(failed);
    expect(plan.failedOn).toBe("2026-12-01");
    expect(plan.nextDue).toBeNull();
    const client = { id: "c1", name: "Bar Pepe", phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-01-01" };
    const alerts = buildAlerts({ ...emptyAgenda(), clients: [client], installations: [failed] }, "2026-12-15");
    expect(alerts).toEqual([expect.objectContaining({ type: "negativa", urgency: "vencido", date: "2026-12-01" })]);
    // No hay una fecha límite que llevar al calendario
    expect(buildIcs(alerts)).not.toContain("BEGIN:VEVENT");
    // También en una vivienda, que no tiene periódicas
    expect(periodicInspection({ ...failed, kind: "vivienda" }).failedOn).toBe("2026-12-01");
    const passed = periodicInspection({ ...failed, inspections: [...failed.inspections, { id: "b", date: "2026-12-10", result: "favorable", body: "", notes: "" }] });
    expect(passed.failedOn).toBeNull();
    expect(passed.nextDue).toBe("2031-12-10");
  });
  it("dos inspecciones el mismo día: vale la última anotada", () => {
    const both = (first: "condicionada" | "favorable", second: "condicionada" | "favorable") =>
      periodicInspection(
        installation({
          kind: "publica-concurrencia",
          inspections: [first, second].map((result, index) => ({ id: `p${index}`, date: "2026-08-31", result, body: "", notes: "" })),
        }),
      ).fixDeadline;
    expect(both("condicionada", "favorable")).toBeNull();
    expect(both("favorable", "condicionada")).toBe("2027-02-28");
  });
  it("falta la fecha", () => {
    const plan = periodicInspection(installation({ kind: "quirofano", certificateDate: null }));
    expect(plan.everyYears).toBe(5);
    expect(plan.nextDue).toBeNull();
    expect(plan.missing).toBe("fecha");
  });
});

describe("avisos", () => {
  const data: AgendaData = {
    ...emptyAgenda(),
    clients: [{ id: "c1", name: "Bar Pepe", phone: "612 345 678", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-01-01" }],
    installations: [
      installation({ id: "i1", kind: "publica-concurrencia", certificateDate: "2022-02-01" }), // vence 2027-02-01
      installation({ id: "i2", kind: "publica-concurrencia", certificateDate: "2020-06-01" }), // vencida 2025-06-01
      installation({ id: "i3", kind: "piscina", powerKw: null }), // falta potencia
    ],
    appointments: [
      { id: "a1", date: "2026-12-18", time: "09:30", durationMin: 90, kind: "obra", title: "Cuadro nuevo", clientId: "c1", installationId: "i1", done: false, notes: "" },
      { id: "a2", date: "2026-12-10", time: "", durationMin: 60, kind: "visita", title: "Hecha", clientId: null, installationId: null, done: true, notes: "" },
    ],
  };
  const alerts = buildAlerts(data, "2026-12-15");

  it("ordena por fecha y deja al final lo que no tiene fecha", () => {
    expect(alerts.map((alert) => alert.id)).toEqual(["insp-i2", "cita-a1", "insp-i1", "missing-i3"]);
  });
  it("clasifica la urgencia con el margen de aviso", () => {
    expect(alerts[0].urgency).toBe("vencido");
    expect(alerts[1].urgency).toBe("pronto");
    expect(alerts[2].urgency).toBe("pronto"); // dentro de 3 meses
    expect(urgencyFor("2027-04-01", "2026-12-15", 3)).toBe("despues");
  });
  it("no incluye las citas hechas", () => {
    expect(alerts.some((alert) => alert.id === "cita-a2")).toBe(false);
  });

  it("genera un calendario .ics válido", () => {
    const ics = buildIcs(alerts, new Date("2026-12-15T10:00:00Z"));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261218T093000");
    expect(ics).toContain("DTEND:20261218T110000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20250601");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("ics", () => {
  it("escapa comas, puntos y coma y saltos de línea", () => {
    expect(escapeIcsText("a,b;c\nd")).toBe("a\\,b\\;c\\nd");
  });
  it("corta líneas largas sin romper letras con tilde", () => {
    const folded = foldIcsLine(`DESCRIPTION:${"ñ".repeat(80)}`);
    expect(folded.split("\r\n ").join("")).toBe(`DESCRIPTION:${"ñ".repeat(80)}`);
  });
});

describe("guardado", () => {
  it("guarda y vuelve a leer lo mismo", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const data: AgendaData = { ...emptyAgenda(), clients: [{ id: "c1", name: "Ana", phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-12-15" }] };
    expect(saveAgenda(storage, data)).toBe(true);
    expect(store.has(STORAGE_KEY)).toBe(true);
    expect(loadAgenda(storage).data).toEqual(data);
  });
  it("una ficha dañada no se lleva por delante las demás, y lo que había se aparta antes de guardar encima", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const good = { id: "c1", name: "Ana", phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-12-15" };
    const damaged = JSON.stringify({ version: 1, clients: [good, { id: "c2", name: "", createdAt: "ayer" }], installations: [installation()], appointments: "?" });
    store.set(STORAGE_KEY, damaged);
    const loaded = loadAgenda(storage);
    expect(loaded.data.clients).toEqual([good]);
    expect(loaded.data.installations).toHaveLength(1);
    expect(loaded.error).toContain("Se ha recuperado el resto");
    expect(saveAgenda(storage, loaded.data)).toBe(true);
    expect(store.get(DAMAGED_COPY_KEY)).toBe(damaged);
    expect(loadAgenda(storage)).toEqual({ data: loaded.data, error: null });
  });
  it("un texto más largo que su tope se recorta: la ficha no desaparece", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const max = AGENDA_TEXT_MAX;
    const long = "x".repeat(2500);
    const client = { id: "c1", name: long, phone: long, email: long, idNumber: long, address: long, postalCode: long, town: long, province: long, notes: long, createdAt: "2026-12-15" };
    const visit = { id: "a1", date: "2026-12-20", time: "", durationMin: 60, kind: "otro" as const, title: long, clientId: "c1", installationId: "i1", done: false, notes: long };
    expect(saveAgenda(storage, { ...emptyAgenda(), clients: [client], installations: [installation({ address: long, notes: long })], appointments: [visit] })).toBe(true);
    const { data, error } = loadAgenda(storage);
    expect(error).toBeNull();
    const lengths = ({ name, phone, email, idNumber, address, postalCode, town, province, notes }: AgendaData["clients"][number]) => [name, phone, email, idNumber, address, postalCode, town, province, notes].map((text) => text.length);
    expect(lengths(data.clients[0])).toEqual([max.name, max.other, max.other, max.idNumber, max.address, max.postalCode, max.town, max.province, max.other]);
    expect(data.installations[0].address).toHaveLength(max.address);
    expect(data.appointments[0].title).toHaveLength(max.title);
  });
  it("rechaza archivos que no son de la agenda", () => {
    expect(parseAgenda("hola").ok).toBe(false);
    expect(parseAgenda('{"version":2}').ok).toBe(false);
  });
  it("quita referencias rotas al importar", () => {
    const text = serializeAgenda({
      ...emptyAgenda(),
      installations: [installation({ clientId: "no-existe" })],
      appointments: [{ id: "a", date: "2026-12-20", time: "", durationMin: 60, kind: "otro", title: "x", clientId: "no-existe", installationId: "i1", done: false, notes: "" }],
    });
    const result = parseAgenda(text);
    expect(result.ok && result.data.installations).toEqual([]);
    expect(result.ok && result.data.appointments[0].clientId).toBeNull();
  });
});

describe("saludo del mensaje al cliente", () => {
  it("por su nombre si es una persona, sin nombre si es una comunidad o una empresa", () => {
    expect(greetingFor("Ana Ruiz")).toBe("Hola, Ana.");
    expect(greetingFor("Luisa")).toBe("Hola, Luisa.");
    for (const name of ["Comunidad de Propietarios Mayor 3", "C.P. Alameda", "Bar Paco", "Reformas López, S.L.", "Talleres Gil S.A.", "Mayor 12"]) {
      expect(greetingFor(name)).toBe("Hola.");
    }
  });
});

describe("whatsapp", () => {
  it("normaliza teléfonos españoles", () => {
    expect(whatsappNumber("612 345 678")).toBe("34612345678");
    expect(whatsappNumber("+34 612 345 678")).toBe("34612345678");
    expect(whatsappNumber("0034612345678")).toBe("34612345678");
    expect(whatsappNumber("123")).toBeNull();
  });
});
