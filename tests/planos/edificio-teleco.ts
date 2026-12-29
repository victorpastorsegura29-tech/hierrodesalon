// Edificios de prueba para la red de teleco: una vivienda (o varias oficinas)
// por planta a un lado del rellano, y el recinto donde se pida.

import { parseDxf } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS } from "@/lib/planos/ejemplo-edificio";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generateBuilding, type LayoutFloor, type LayoutPoint, type LayoutPointKind, type LayoutUnit } from "@/lib/planos/generador-edificio";
import type { RoomType } from "@/lib/planos/clasificar";

export interface TelecomBuildingOptions {
  floors: number;
  /** Oficinas por planta; sin esto, una vivienda por planta. */
  offices?: number;
  /** Solo la primera oficina tiene toma de TV. */
  singleTvOffice?: boolean;
  /** Recinto inferior en la baja. */
  riti?: boolean;
  /** Recinto superior: en la cubierta o en la última planta. */
  rits?: "roof" | "top";
  /** Planta del recinto único. */
  ritu?: number;
  /** La última planta es la parte alta de la vivienda de debajo. */
  duplex?: boolean;
  /** Plano aparte de la cubierta. */
  roof?: boolean;
  /** Rótulo de una estancia común en la baja. */
  commonRoom?: string;
}

class Sheet {
  readonly floor: Pick<LayoutFloor, "rooms" | "doors" | "points" | "unitLabels"> = { rooms: [], doors: [], points: [], unitLabels: [] };

  room(label: string, type: RoomType, unit: string | null, x0: number, y0: number, x1: number, y1: number): number {
    return this.floor.rooms.push({ label, type, unit, x0, y0, x1, y1 }) - 1;
  }

  point(kind: LayoutPointKind, room: number, nearDoor = false): void {
    this.floor.points.push(nearDoor ? { kind, room, nearDoor } : { kind, room });
  }

  light(index: number): void {
    const room = this.floor.rooms[index];
    const at: LayoutPoint["at"] = { x: (room.x0 + room.x1) / 2 + 0.35, y: (room.y0 + room.y1) / 2 + 0.3 };
    this.floor.points.push({ kind: "light", room: index, at });
  }

  door(a: number, b: number, width = 0.8): void {
    this.floor.doors.push({ a, b, width });
  }
}

/** Una planta de la vivienda; la segunda de un dúplex no tiene puerta al rellano, ni cuadro, ni PAU. */
function dwelling(sheet: Sheet, key: string, name: string, landing: number | null): void {
  const upper = landing === null;
  const hall = sheet.room(upper ? "DISTRIBUIDOR" : "RECIBIDOR", "hall", key, 0, 7.6, 3, 10.6);
  const kitchen = sheet.room(upper ? "DORMITORIO 3" : "COCINA", upper ? "bedroom" : "kitchen", key, 3, 7.6, 8, 10.6);
  const bathroom = sheet.room("BAÑO", "bathroom", key, 8, 7.6, 12, 10.6);
  const corridor = sheet.room("PASILLO", "hall", key, 0, 10.6, 12, 11.8);
  const living = sheet.room(upper ? "DORMITORIO 4" : "SALÓN", upper ? "bedroom" : "living", key, 0, 11.8, 6.5, 16);
  const bedroom = sheet.room(upper ? "DORMITORIO 5" : "DORMITORIO 1", "bedroom", key, 6.5, 11.8, 12, 16);
  if (landing !== null) sheet.door(hall, landing, 0.9);
  for (const room of [hall, kitchen, bathroom, living, bedroom]) {
    sheet.door(room, corridor);
    sheet.light(room);
    sheet.point("switch", room, true);
  }
  sheet.light(corridor);
  for (const room of [kitchen, living, bedroom]) {
    sheet.point("socket", room);
    sheet.point("socket", room);
    sheet.point("rtv", room);
    sheet.point("data", room);
  }
  if (upper) return;
  sheet.point("panel", hall, true);
  sheet.point("pau", hall, true);
  sheet.point("cooker", kitchen);
  sheet.floor.unitLabels.push({ room: living, text: name });
}

function enclosure(sheet: Sheet, name: "RITI" | "RITS" | "RITU", landing: number): void {
  const room = sheet.room(name, "other", null, 3, 0, 5.5, 6);
  sheet.door(room, landing);
  sheet.light(room);
  sheet.point(name.toLowerCase() as LayoutPointKind, room);
  sheet.point("socket", room);
}

export function telecomBuilding(options: TelecomBuildingOptions): BuildingAnalysis {
  const floors: LayoutFloor[] = [];
  const units: LayoutUnit[] = [];
  const width = options.offices ? 4 + options.offices * 4 : 12;
  const add = (sheet: Sheet, title: string, name: string, rank: number) => floors.push({ title, ...sheet.floor, expected: { name, rank, repeat: 1 } });

  for (let index = 0; index < options.floors; index += 1) {
    const sheet = new Sheet();
    const ground = index === 0;
    const last = index === options.floors - 1;
    const stairs = sheet.room(ground ? "PORTAL" : "ESCALERA", "other", null, 0, 0, 3, 6);
    const landing = sheet.room(ground && !options.commonRoom ? "VESTÍBULO" : "RELLANO", "hall", null, 0, 6, width, 7.6);
    sheet.door(stairs, landing);
    if (ground) sheet.door(stairs, -1, 1.2);
    sheet.light(stairs);
    sheet.light(landing);
    if (options.ritu === index) enclosure(sheet, "RITU", landing);
    else if (ground && options.riti) enclosure(sheet, "RITI", landing);
    else if (last && options.rits === "top") enclosure(sheet, "RITS", landing);
    if (ground && options.commonRoom) {
      const room = sheet.room(options.commonRoom, "other", null, 5.5, 0, width, 6);
      sheet.door(room, landing);
      sheet.light(room);
      sheet.point("socket", room);
      sheet.point("rtv", room);
    }
    if (options.offices) {
      const side = width / options.offices;
      for (let office = 0; office < options.offices; office += 1) {
        const key = `o${index}-${office}`;
        const room = sheet.room(`OFICINA ${index + 1}${"ABCDEF"[office]}`, "other", key, office * side, 7.6, (office + 1) * side, 14);
        sheet.door(room, landing, 0.9);
        sheet.light(room);
        sheet.point("panel", room, true);
        sheet.point("switch", room, true);
        sheet.point("socket", room);
        sheet.point("socket", room);
        sheet.point("pau", room, true);
        sheet.point("data", room);
        if (!options.singleTvOffice || (ground && office === 0)) sheet.point("rtv", room);
        units.push({ key, type: "office", name: null });
      }
    } else if (options.duplex && last) {
      dwelling(sheet, `v${index - 1}`, "", null);
    } else {
      dwelling(sheet, `v${index}`, `VIVIENDA ${ground ? "BAJO" : `${index}º`}`, landing);
      units.push({ key: `v${index}`, type: "dwelling", name: null });
    }
    add(sheet, ground ? "PLANTA BAJA" : `PLANTA ${index}ª`, ground ? "Planta baja" : `Planta ${index}ª`, index);
  }
  if (options.roof) {
    const sheet = new Sheet();
    const stairs = sheet.room("ESCALERA", "other", null, 0, 0, 3, 6);
    const landing = sheet.room("RELLANO", "hall", null, 0, 6, width, 7.6);
    sheet.door(stairs, landing);
    sheet.door(landing, -1, 0.9);
    sheet.light(stairs);
    sheet.light(landing);
    if (options.rits === "roof") enclosure(sheet, "RITS", landing);
    add(sheet, "PLANTA CUBIERTA", "Cubierta", 1003);
  }
  const drawn = generateBuilding({ ...EXAMPLE_BUILDINGS[0].layout, floors, units, shifts: floors.map(() => ({ x: 0, y: 0 })) });
  return analyzeBuilding(drawn.files.map((file) => ({ name: file.name, source: parseDxf(writeDxf(file.drawing)) })));
}
