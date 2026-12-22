import { describe, expect, it } from "vitest";
import { periodicInspection } from "@/lib/agenda/inspecciones";
import { emptyAgenda, type AgendaData, type Client, type Installation } from "@/lib/agenda/tipos";
import { emptyDossier, parseDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";
import {
  agendaKindFor,
  agendaWithDossier,
  clientAddressLine,
  dossierWithAgenda,
  linkedChoice,
  sameAddress,
  splitAddressLine,
  type AgendaFromDossierOptions,
} from "@/lib/obras/obra";

const client = (overrides: Partial<Client> = {}): Client => ({
  id: "c1",
  name: "Ana García",
  phone: "600 111 222",
  email: "ana@example.com",
  idNumber: "12345678Z",
  address: "Calle de la Paz 7",
  postalCode: "46003",
  town: "València",
  province: "Valencia",
  notes: "Llaves en el bar",
  createdAt: "2026-01-10",
  ...overrides,
});

const installation = (overrides: Partial<Installation> = {}): Installation => ({
  id: "i1",
  clientId: "c1",
  address: "C/ Mayor 3, 46001 València",
  kind: "vivienda",
  powerKw: null,
  parkingSpaces: null,
  initialOverride: "auto",
  certificateDate: null,
  inspections: [],
  notes: "",
  createdAt: "2026-01-10",
  ...overrides,
});

function dossier(change: (draft: Dossier) => void = () => {}): Dossier {
  const value = emptyDossier("2026-12-22");
  value.holder = { name: "Ana García", idNumber: "12345678z", address: "Calle de la Paz 7", postalCode: "46003", town: "València", province: "Valencia", email: "", phone: "600 111 222" };
  value.site.address = "C/ Mayor 3";
  value.site.postalCode = "46001";
  value.site.town = "València";
  change(value);
  return value;
}

let counter = 0;
const options = (overrides: Partial<AgendaFromDossierOptions> = {}): AgendaFromDossierOptions => ({
  powerKw: 5.75,
  certificateDate: null,
  inspectionRequired: false,
  today: "2026-12-22",
  newId: (prefix) => `${prefix}-nuevo-${++counter}`,
  ...overrides,
});

describe("direcciones en una línea", () => {
  it("separa la calle, el código postal y la localidad", () => {
    expect(splitAddressLine("C/ Mayor 3, 46001 València")).toEqual({ address: "C/ Mayor 3", postalCode: "46001", town: "València" });
    expect(splitAddressLine("Calle Mayor 4, bajo")).toEqual({ address: "Calle Mayor 4, bajo", postalCode: "", town: "" });
    expect(splitAddressLine("Avda. del Puerto 12 46021")).toEqual({ address: "Avda. del Puerto 12", postalCode: "46021", town: "" });
    expect(splitAddressLine("46001")).toEqual({ address: "46001", postalCode: "", town: "" });
  });

  it("une el domicilio del cliente", () => {
    expect(clientAddressLine(client())).toBe("Calle de la Paz 7, 46003 València");
    expect(clientAddressLine(client({ address: "", postalCode: "", town: "Xàtiva" }))).toBe("Xàtiva");
  });

  it("reconoce la misma dirección escrita de otra forma, no otra calle ni otro código postal", () => {
    expect(sameAddress("C/ Mayor, 3", "c/ mayor 3, 46001 Valencia")).toBe(true);
    expect(sameAddress("C/ Mayor 3, 46001 València", "C/ Mayor 3, 46002 València")).toBe(false);
    expect(sameAddress("C/ Mayor 5", "C/ Mayor 3")).toBe(false);
    expect(sameAddress("", "")).toBe(false);
  });
});

describe("de la agenda a la memoria", () => {
  it("rellena el titular y el emplazamiento y deja la memoria unida a la obra", () => {
    const blank = emptyDossier("2026-12-22");
    const next = dossierWithAgenda(blank, { client: client(), installation: installation() });
    expect(next.holder).toEqual({ name: "Ana García", idNumber: "12345678Z", address: "Calle de la Paz 7", postalCode: "46003", town: "València", province: "Valencia", email: "ana@example.com", phone: "600 111 222" });
    expect(next.site.address).toBe("C/ Mayor 3");
    expect(next.site.postalCode).toBe("46001");
    expect(next.site.town).toBe("València");
    expect(next.agenda).toEqual({ clientId: "c1", installationId: "i1" });
    // No toca el expediente de partida
    expect(blank.holder.name).toBe("");
  });

  it("lo que la agenda no tiene escrito no borra lo que ya había", () => {
    const start = dossier((draft) => void (draft.holder.email = "otra@example.com"));
    const next = dossierWithAgenda(start, { client: client({ email: "", idNumber: "" }), installation: null });
    expect(next.holder.email).toBe("otra@example.com");
    expect(next.holder.idNumber).toBe("12345678z");
    expect(next.site.address).toBe("C/ Mayor 3");
    expect(next.agenda).toEqual({ clientId: "c1", installationId: null });
  });

  it("la unión con la agenda se guarda con el borrador y uno antiguo se lee sin ella", () => {
    const linked = dossierWithAgenda(emptyDossier("2026-12-22"), { client: client(), installation: installation() });
    expect(parseDossier(JSON.stringify(linked))?.agenda).toEqual({ clientId: "c1", installationId: "i1" });
    const old = JSON.parse(JSON.stringify(emptyDossier("2026-12-22"))) as Record<string, unknown>;
    delete old.agenda;
    expect(parseDossier(JSON.stringify(old))?.agenda).toBeNull();
    expect(parseDossier(JSON.stringify({ ...old, agenda: { clientId: 3 } }))?.agenda).toBeNull();
  });

  it("encuentra la obra unida, y nada si la borraron de la agenda", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client()], installations: [installation()] };
    expect(linkedChoice(data, { clientId: "c1", installationId: "i1" })?.installation?.id).toBe("i1");
    expect(linkedChoice(data, { clientId: "c1", installationId: "borrada" })).toEqual({ client: client(), installation: null });
    expect(linkedChoice(data, { clientId: "otro", installationId: "i1" })).toBeNull();
    expect(linkedChoice(data, null)).toBeNull();
  });
});

describe("tipo de la agenda", () => {
  it("lleva cada tipo de la memoria al de la ITC-BT-05", () => {
    expect(agendaKindFor({ kind: "dwelling", fireRisk: false })).toBe("vivienda");
    expect(agendaKindFor({ kind: "detachedDwelling", fireRisk: false })).toBe("vivienda");
    expect(agendaKindFor({ kind: "commonServices", fireRisk: false })).toBe("zonas-comunes");
    expect(agendaKindFor({ kind: "premises", fireRisk: false })).toBe("local-oficina");
    expect(agendaKindFor({ kind: "premises", fireRisk: true })).toBe("riesgo-incendio");
    expect(agendaKindFor({ kind: "publicPremises", fireRisk: false })).toBe("publica-concurrencia");
    expect(agendaKindFor({ kind: "industry", fireRisk: false })).toBe("industrial");
    expect(agendaKindFor({ kind: "garageForced", fireRisk: true })).toBe("aparcamiento");
    expect(agendaKindFor({ kind: "outdoorLighting", fireRisk: false })).toBe("alumbrado-exterior");
    expect(agendaKindFor({ kind: "temporaryWorks", fireRisk: false })).toBe("otra");
  });
});

describe("de la memoria a la agenda", () => {
  it("crea el cliente y la instalación si no estaban", () => {
    const result = agendaWithDossier(emptyAgenda(), dossier(), options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.client).toBe("nuevo");
    expect(result.installation).toBe("nueva");
    const created = result.data.clients[0];
    expect(created).toMatchObject({ name: "Ana García", idNumber: "12345678Z", postalCode: "46003", town: "València", phone: "600 111 222" });
    expect(result.data.installations[0]).toMatchObject({ clientId: created.id, address: "C/ Mayor 3, 46001 València", kind: "vivienda", powerKw: 5.75, certificateDate: null });
  });

  it("sin titular no apunta nada", () => {
    expect(agendaWithDossier(emptyAgenda(), dossier((draft) => void (draft.holder.name = "  ")), options())).toEqual({ ok: false, reason: "sin-titular" });
  });

  it("sin emplazamiento apunta solo el cliente", () => {
    const result = agendaWithDossier(emptyAgenda(), dossier((draft) => void (draft.site.address = "")), options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.installation).toBe("sin-direccion");
    expect(result.installationId).toBeNull();
    expect(result.data.installations).toEqual([]);
  });

  it("encuentra al cliente por el NIF aunque el nombre esté escrito de otra forma, y su instalación por la dirección", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client({ name: "ANA GARCIA" })], installations: [installation({ address: "c/ mayor, 3" })] };
    const result = agendaWithDossier(data, dossier(), options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.data.clients).toHaveLength(1);
    expect(result.data.installations).toHaveLength(1);
    expect(result.clientId).toBe("c1");
    expect(result.installationId).toBe("i1");
    // La memoria manda en los datos que tiene; las notas de la agenda se quedan
    expect(result.data.clients[0]).toMatchObject({ name: "Ana García", notes: "Llaves en el bar", email: "ana@example.com" });
    expect(result.data.installations[0].address).toBe("c/ mayor, 3");
  });

  it("dos clientes con el mismo nombre y distinto NIF no se juntan", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client({ idNumber: "00000000T" })], installations: [] };
    const result = agendaWithDossier(data, dossier(), options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.client).toBe("nuevo");
    expect(result.data.clients).toHaveLength(2);
  });

  it("con la fecha del boletín la agenda sabe cuándo toca la inspección periódica", () => {
    const local = dossier((draft) => {
      draft.kind = "publicPremises";
    });
    const result = agendaWithDossier(emptyAgenda(), local, options({ certificateDate: "2026-12-22", powerKw: 17.3 }));
    if (!result.ok) throw new Error("debía apuntarse");
    const saved = result.data.installations[0];
    expect(saved).toMatchObject({ kind: "publica-concurrencia", certificateDate: "2026-12-22", powerKw: 17.3 });
    expect(periodicInspection(saved).nextDue).toBe("2031-12-22");
  });

  it("si la memoria dice que precisa inspección inicial, la agenda lo apunta aunque el tipo no baste", () => {
    const result = agendaWithDossier(emptyAgenda(), dossier((draft) => void (draft.kind = "premises")), options({ inspectionRequired: true, certificateDate: "2026-12-22" }));
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.data.installations[0].initialOverride).toBe("si");
    expect(periodicInspection(result.data.installations[0]).everyYears).toBe(5);
  });

  it("no cambia la fecha del certificado que ya tenía ni un tipo más preciso puesto a mano", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client()], installations: [installation({ kind: "piscina", certificateDate: "2020-05-04", powerKw: 12 })] };
    const result = agendaWithDossier(data, dossier(), options({ certificateDate: "2026-12-22", powerKw: 14 }));
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.data.installations[0]).toMatchObject({ kind: "piscina", certificateDate: "2020-05-04", powerKw: 14 });
    expect(result.keptCertificateDate).toBe("2020-05-04");
  });

  it("sigue la obra unida aunque cambie la dirección escrita en la memoria", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client()], installations: [installation()] };
    const moved = dossier((draft) => {
      draft.site.address = "C/ Mayor 3, 2.º";
      draft.agenda = { clientId: "c1", installationId: "i1" };
    });
    const result = agendaWithDossier(data, moved, options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.data.installations).toHaveLength(1);
    expect(result.data.installations[0].address).toBe("C/ Mayor 3, 2.º, 46001 València");
    expect(result.installation).toBe("actualizada");
  });

  it("si no cambia nada lo dice", () => {
    const data: AgendaData = { ...emptyAgenda(), clients: [client()], installations: [installation({ powerKw: 5.75 })] };
    const result = agendaWithDossier(data, dossier(), options());
    if (!result.ok) throw new Error("debía apuntarse");
    expect(result.client).toBe("igual");
    expect(result.installation).toBe("igual");
    expect(result.data).toEqual(data);
  });
});
