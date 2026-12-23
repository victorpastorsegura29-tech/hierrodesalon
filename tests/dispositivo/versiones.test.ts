import { describe, expect, it } from "vitest";
import { readBackup } from "@/lib/dispositivo/copia";
import { readBackupVersions, scopeWithoutAccount, toBackupVersions, versionsToRestore } from "@/lib/dispositivo/versiones";

const row = (owner: string | null, documentId: string, name = "Visita", date = 1) => ({ scope: JSON.stringify([owner, documentId]), name, date, data: "{}" });

describe("versiones en la copia de seguridad", () => {
  it("lleva las propias y las de invitado, sin las de otra cuenta ni el identificador", () => {
    const list = toBackupVersions([row("ana", "presupuesto:1"), row(null, "memoria:local"), row("luis", "presupuesto:2")], "ana");
    expect(list.map((item) => [item.documentId, item.own])).toEqual([["presupuesto:1", true], ["memoria:local", false]]);
    expect(JSON.stringify(list)).not.toContain("ana");
  });

  it("al cargar se asignan a quien está dentro y no se repiten", () => {
    const incoming = toBackupVersions([row("ana", "presupuesto:1"), row(null, "memoria:local")], "ana");
    const first = versionsToRestore(incoming, [], "ana", new Set(["1"]));
    expect(first).toEqual([row("ana", "presupuesto:1"), row(null, "memoria:local")]);
    expect(versionsToRestore(incoming, first, "ana", new Set(["1"]))).toEqual([]);
    expect(versionsToRestore(incoming, [], null, new Set(["1"]))[0]).toEqual(row(null, "presupuesto:1"));
  });

  it("no recupera las de un presupuesto que no está", () => {
    const incoming = toBackupVersions([row(null, "presupuesto:borrado")], null);
    expect(versionsToRestore(incoming, [], null, new Set())).toEqual([]);
  });

  it("salta lo que no entiende y lee copias sin historial", () => {
    expect(readBackupVersions([null, 3, { documentId: "a" }])).toEqual([]);
    const read = readBackup(JSON.stringify({ kind: "instalacalc-copia", version: 1, data: {} }));
    expect(read.ok && read.versions).toEqual([]);
  });

  it("al borrar la cuenta, las suyas pasan a invitado y las de otros no cambian", () => {
    const scope = (owner: string | null, documentId: string) => row(owner, documentId).scope;
    expect(scopeWithoutAccount(scope("ana", "presupuesto:1"), "ana")).toBe(scope(null, "presupuesto:1"));
    expect(scopeWithoutAccount(scope("ana", "memoria:proyecto-7"), "ana")).toBe(scope(null, "memoria:local"));
    expect(scopeWithoutAccount(scope("luis", "presupuesto:1"), "ana")).toBeNull();
    expect(scopeWithoutAccount(scope(null, "memoria:local"), "ana")).toBeNull();
    expect(scopeWithoutAccount("roto", "ana")).toBeNull();
  });
});
