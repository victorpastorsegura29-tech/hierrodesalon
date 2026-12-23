// Respuestas del servicio web libre del Catastro copiadas el 23-dic-2026. Son
// el ejemplo de su documentación, un edificio de uso público y una finca
// rústica; no llevan titular ni valor. Las del bloque de pisos (BLOCK y FLAT)
// tienen la forma de una real, con calle, código postal y referencias
// inventadas. Están en JSON porque también las usa tests/navegador/probar-catastro.cjs.
import answers from "./respuestas.json";

export const { HOUSE, PUBLIC_BUILDING, RUSTIC, BLOCK, FLAT, STREETS_ALCALA, TOWNS_SEU, NO_TOWN, NO_STREET, NO_NUMBER, NO_PROPERTY, MALFORMED } = answers as Record<string, unknown>;
