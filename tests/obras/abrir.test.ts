import { describe, expect, it } from "vitest";
import { emptyAgenda, type AgendaData } from "@/lib/agenda/tipos";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";
import { dossierForAgendaKind, openObra, worthKeeping } from "@/lib/obras/abrir";
import { parseObraDossiers, parsePreviousDossier, removeObraDossier, serializeObraDossiers, upsertObraDossier, type ObraDossier } from "@/lib/obras/memorias";
import type { ProjectLink } from "@/lib/proyectos/almacen";

const noAddress = { idNumber: "", address: "", postalCode: "", town: "", province: "" };

const agenda: AgendaData = {
  ...emptyAgenda(),
  clients: [
    { id: "c1", name: "Ana García", phone: "600 111 222", email: "", ...noAddress, idNumber: "12345678Z", notes: "", createdAt: "2026-01-10" },
    { id: "c2", name: "Bar Pepe", phone: "", email: "", ...noAddress, notes: "", createdAt: "2026-01-10" },
  ],
  installations: [
    { id: "i1", clientId: "c1", address: "C/ Mayor 3, 46001 València", kind: "vivienda", powerKw: null, parkingSpaces: null, initialOverride: "auto", certificateDate: null, inspections: [], notes: "", createdAt: "2026-01-10" },
    { id: "i2", clientId: "c2", address: "Plaza Nueva 1", kind: "publica-concurrencia", powerKw: 20, parkingSpaces: null, initialOverride: "auto", certificateDate: null, inspections: [], notes: "", createdAt: "2026-01-10" },
  ],
};

const blank = () => emptyDossier("2026-12-22");
const project: ProjectLink = { owner: "u1", id: "proyecto-1", name: "Reforma", createdAt: "2026-12-01T10:00:00.000Z", at: "2026-12-20T10:00:00.000Z", dirty: false };

function written(change: (draft: Dossier) => void): Dossier {
  const value = blank();
  change(value);
  return value;
}

describe("memorias guardadas con su obra", () => {
  it("se guardan, se sustituyen y se leen; lo roto se descarta", () => {
    const first: ObraDossier = { installationId: "i1", at: "2026-12-20T10:00:00.000Z", dossier: blank(), project: null };
    const second: ObraDossier = { installationId: "i2", at: "2026-12-21T10:00:00.000Z", dossier: blank(), project };
    let list = upsertObraDossier([first], second);
    list = upsertObraDossier(list, { ...first, at: "2026-12-22T10:00:00.000Z" });
    expect(list.map((entry) => entry.installationId)).toEqual(["i1", "i2"]);
    const raw = JSON.parse(serializeObraDossiers(list)) as unknown[];
    const read = parseObraDossiers(JSON.stringify([...raw, { installationId: "roto" }, "nada", raw[0]]));
    expect(read).toHaveLength(2);
    expect(read[1].project).toEqual(project);
    expect(removeObraDossier(read, "i1").map((entry) => entry.installationId)).toEqual(["i2"]);
    expect(parseObraDossiers("no es json")).toEqual([]);
    expect(parseObraDossiers(null)).toEqual([]);
  });

  it("no se borra ninguna para hacer sitio", () => {
    let list: ObraDossier[] = [];
    for (let index = 0; index < 40; index++) list = upsertObraDossier(list, { installationId: `i${index}`, at: "2026-12-22T10:00:00.000Z", dossier: blank(), project: null });
    expect(list).toHaveLength(40);
    const many = Array.from({ length: 501 }, (_, index) => ({ ...list[0], installationId: `m${index}` }));
    expect(parseObraDossiers(serializeObraDossiers(many))).toHaveLength(501);
  });

  it("lee el borrador apartado", () => {
    const previous = { dossier: written((draft) => void (draft.holder.name = "Luis")), project, at: "2026-12-22T10:00:00.000Z" };
    expect(parsePreviousDossier(JSON.stringify(previous))?.dossier.holder.name).toBe("Luis");
    expect(parsePreviousDossier(JSON.stringify({ ...previous, project: { id: 3 } }))?.project).toBeNull();
    expect(parsePreviousDossier("{}")).toBeNull();
  });
});

describe("abrir la memoria de una obra", () => {
  it("una obra sin memoria empieza con los datos de la agenda y la clase de instalación", () => {
    const result = openObra({ draft: blank(), draftProject: null, list: [], agenda, installationId: "i2", blank: blank(), now: "2026-12-22T10:00:00.000Z" });
    if (result.kind !== "abrir") throw new Error("debía abrirse");
    expect(result.created).toBe(true);
    expect(result.previous).toBeNull();
    expect(result.dossier.kind).toBe("publicPremises");
    expect(result.dossier.site.use).toBe("Local de pública concurrencia");
    expect(result.dossier.holder.name).toBe("Bar Pepe");
    expect(result.dossier.site.address).toBe("Plaza Nueva 1");
    expect(result.dossier.agenda).toEqual({ clientId: "c2", installationId: "i2" });
  });

  it("la memoria abierta de otra obra se queda guardada con ella, y se abre la guardada de esta", () => {
    const mine = written((draft) => {
      draft.holder.name = "Ana García";
      draft.agenda = { clientId: "c1", installationId: "i1" };
    });
    const saved = written((draft) => {
      draft.holder.name = "Bar Pepe";
      draft.board.mainBreakerA = 40;
      draft.agenda = { clientId: "c2", installationId: "i2" };
    });
    const result = openObra({
      draft: mine,
      draftProject: project,
      list: [{ installationId: "i2", at: "2026-12-01T10:00:00.000Z", dossier: saved, project: null }],
      agenda,
      installationId: "i2",
      blank: blank(),
      now: "2026-12-22T10:00:00.000Z",
    });
    if (result.kind !== "abrir") throw new Error("debía abrirse");
    expect(result.created).toBe(false);
    expect(result.dossier.board.mainBreakerA).toBe(40);
    expect(result.project).toBeNull();
    expect(result.previousObraId).toBe("i1");
    expect(result.previous).toBeNull();
    const kept = result.list.find((entry) => entry.installationId === "i1");
    expect(kept?.dossier.holder.name).toBe("Ana García");
    expect(kept?.project).toEqual(project);
  });

  it("un expediente sin obra con datos se aparta para poder volver; uno en blanco o el ejemplo no", () => {
    const loose = written((draft) => void (draft.holder.name = "Sin obra"));
    const result = openObra({ draft: loose, draftProject: null, list: [], agenda, installationId: "i1", blank: blank(), now: "2026-12-22T10:00:00.000Z" });
    if (result.kind !== "abrir") throw new Error("debía abrirse");
    expect(result.previous?.dossier.holder.name).toBe("Sin obra");
    expect(worthKeeping(blank())).toBe(false);
    expect(worthKeeping(exampleDossier("dwelling", "2026-12-22"))).toBe(false);
    const fromExample = openObra({ draft: exampleDossier("dwelling", "2026-12-22"), draftProject: null, list: [], agenda, installationId: "i1", blank: blank(), now: "2026-12-22T10:00:00.000Z" });
    if (fromExample.kind !== "abrir") throw new Error("debía abrirse");
    expect(fromExample.previous).toBeNull();
  });

  it("un proyecto de la cuenta sin obra también se aparta, con su enlace", () => {
    const result = openObra({ draft: blank(), draftProject: project, list: [], agenda, installationId: "i1", blank: blank(), now: "2026-12-22T10:00:00.000Z" });
    if (result.kind !== "abrir") throw new Error("debía abrirse");
    expect(result.previous?.project).toEqual(project);
  });

  it("si ya está abierta no cambia nada, y si la obra no está en la agenda lo dice", () => {
    const open = written((draft) => void (draft.agenda = { clientId: "c1", installationId: "i1" }));
    expect(openObra({ draft: open, draftProject: null, list: [], agenda, installationId: "i1", blank: blank(), now: "x" }).kind).toBe("ya-abierta");
    expect(openObra({ draft: blank(), draftProject: null, list: [], agenda, installationId: "borrada", blank: blank(), now: "x" }).kind).toBe("sin-obra");
  });

  it("la clase de la memoria solo sale de los tipos de la agenda que no dejan dudas", () => {
    expect(dossierForAgendaKind(blank(), "vivienda").kind).toBe("dwelling");
    expect(dossierForAgendaKind(blank(), "riesgo-incendio")).toMatchObject({ kind: "premises", fireRisk: true });
    expect(dossierForAgendaKind(blank(), "aparcamiento").kind).toBe("dwelling");
    expect(dossierForAgendaKind(blank(), "piscina")).toEqual(blank());
  });
});
