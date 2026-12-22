// Datos de ejemplo para probar la agenda sin teclear. Las fechas se calculan
// desde hoy para que siempre haya algo vencido, algo cercano y algo lejano.
// Nombres y direcciones inventados.

import { addDays, addMonths, addYears } from "./fechas";
import { AGENDA_VERSION, DEFAULT_AGENDA_SETTINGS, type AgendaData } from "./tipos";

/** Clientes de ejemplo sin NIF ni domicilio. */
const noAddress = { idNumber: "", address: "", postalCode: "", town: "", province: "" };

export function exampleAgenda(today: string): AgendaData {
  return {
    version: AGENDA_VERSION,
    settings: { ...DEFAULT_AGENDA_SETTINGS },
    clients: [
      { id: "ej-c1", name: "Bar La Esquina", phone: "600 000 001", email: "", ...noAddress, notes: "Abre a las 8. Preguntar por el encargado.", createdAt: today },
      { id: "ej-c2", name: "Comunidad Calle del Sol 12", phone: "600 000 002", email: "", ...noAddress, notes: "Administrador de fincas.", createdAt: today },
      {
        id: "ej-c3",
        name: "Marta Ruiz",
        phone: "600 000 003",
        email: "",
        idNumber: "12345678Z",
        address: "Calle de la Paz 7, 2.º",
        postalCode: "46003",
        town: "València",
        province: "Valencia",
        notes: "",
        createdAt: today,
      },
    ],
    installations: [
      {
        id: "ej-i1",
        clientId: "ej-c1",
        address: "Calle Mayor 4, bajo",
        kind: "publica-concurrencia",
        powerKw: 17.3,
        parkingSpaces: null,
        initialOverride: "auto",
        certificateDate: addMonths(addYears(today, -5), 2),
        inspections: [],
        notes: "Cuadro en la cocina.",
        createdAt: today,
      },
      {
        id: "ej-i2",
        clientId: "ej-c2",
        address: "Calle del Sol 12, garaje",
        kind: "aparcamiento",
        powerKw: 12,
        parkingSpaces: 40,
        initialOverride: "auto",
        certificateDate: addYears(today, -9),
        inspections: [
          { id: "ej-p1", date: addMonths(addYears(today, -5), -1), result: "favorable", body: "", notes: "" },
          { id: "ej-p2", date: addMonths(today, -2), result: "condicionada", body: "", notes: "Falta señalizar el cuadro." },
        ],
        notes: "",
        createdAt: today,
      },
      {
        id: "ej-i3",
        clientId: "ej-c2",
        address: "Calle del Sol 12, zonas comunes",
        kind: "zonas-comunes",
        powerKw: 140,
        parkingSpaces: null,
        initialOverride: "auto",
        certificateDate: addMonths(addYears(today, -10), -1),
        inspections: [],
        notes: "",
        createdAt: today,
      },
      {
        id: "ej-i4",
        clientId: "ej-c3",
        address: "Avenida del Puerto 30, 2.º B",
        kind: "vivienda",
        powerKw: 9.2,
        parkingSpaces: null,
        initialOverride: "auto",
        certificateDate: addMonths(today, -3),
        inspections: [],
        notes: "Reforma completa. Recarga de coche prevista.",
        createdAt: today,
      },
      {
        id: "ej-i5",
        clientId: "ej-c3",
        address: "Chalet Las Palmeras, piscina",
        kind: "piscina",
        powerKw: null,
        parkingSpaces: null,
        initialOverride: "auto",
        certificateDate: null,
        inspections: [],
        notes: "",
        createdAt: today,
      },
    ],
    appointments: [
      { id: "ej-a1", date: addDays(today, 1), time: "09:00", durationMin: 120, kind: "obra", title: "Cambiar diferenciales", clientId: "ej-c1", installationId: "ej-i1", done: false, notes: "Llevar 2 diferenciales de 40 A 30 mA." },
      { id: "ej-a2", date: addDays(today, 4), time: "17:30", durationMin: 45, kind: "presupuesto", title: "Presupuesto punto de recarga", clientId: "ej-c3", installationId: "ej-i4", done: false, notes: "" },
      { id: "ej-a3", date: addDays(today, 15), time: "", durationMin: 60, kind: "revision", title: "Señalizar cuadro del garaje", clientId: "ej-c2", installationId: "ej-i2", done: false, notes: "Defecto de la última inspección." },
    ],
  };
}
