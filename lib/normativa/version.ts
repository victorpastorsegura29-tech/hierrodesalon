// Versión de los datos normativos. Cada cálculo guardado lleva esta versión,
// para saber con qué reglas se hizo.

/** Se sube cada vez que cambia un valor de /lib/normativa. */
// 0.4.0: valores del REBT e ICT contrastados con el texto oficial el 13/12/2026;
// corregidos los registros de toma de la ICT. Faltan las tablas UNE.
// 0.4.1: registros de toma según la Orden ECE/983/2019 (fibra y locales por estancia).
// 0.5.0: para el generador de la memoria y del certificado se añaden, leídas en
// el BOE el 14/12/2026, la tabla 1 de la ITC-BT-19 (intensidades admisibles), las
// tablas 2, 5 y 9 de la ITC-BT-21 (tubos), la ITC-BT-04 (proyecto o memoria), la
// ITC-BT-05 (inspecciones) y las cargas de la tabla 1 de la ITC-BT-25.
// 0.6.0: la calculadora de sección de cable (E2) usa la tabla 1 de la ITC-BT-19
// (cobre, 40 °C, un circuito), por decisión del titular del 15/12/2026; los
// nombres de los métodos A1 a G se comprueban con las filas de esa tabla.
// 0.6.1: autoconsumo (RD 244/2019 a 27/11/2026, RD 1699/2011, ITC-BT-03, 04 y 40) en autoconsumo.ts.
// 0.6.2: ITC-BT-52 (recarga de vehículo eléctrico) e ITC-BT-10 apdo. 5, leídas en boe.es el 15/12/2026.
// 0.6.3: receptores.ts con la ITC-BT-44 (1,8 en lámparas de descarga), la ITC-BT-47 (125 % en motores)
// y el factor de desplazamiento mínimo de los LED (Reglamento (UE) 2019/2020), leídos en boe.es el 16/12/2026.
// 0.7.0: leído el 23/12/2026 en boe.es y en las guías del Ministerio (industria.gob.es): cables enterrados y
// factores de corrección (ITC-BT-07 y GUÍA-BT-19), reactancia por encima de 120 mm² (Guía, Anexo 2), regla de los
// fusibles (GUÍA-BT-22) y límites con transformador propio (ITC-BT-19). El mismo día, para las calculadoras nuevas:
// puesta a tierra (ITC-BT-18, GUÍA-BT-18 y GUÍA-BT-26), condensadores (ITC-BT-43 y 48) y precio de la reactiva en
// 2026 (CNMC), y canalizaciones y fibra de la ICT (RD 346/2011, Anexos II y III).
// Y el ancho del volumen 2 de los baños (ITC-BT-27), para colocar la bañera y la ducha del modelo 3D.
// 0.7.1: leído el 26/12/2026 en boe.es, para la red de telecomunicaciones de un edificio entera: captación,
// cabecera y red de RTV (RD 346/2011, Anexo I) y previsión de las redes de los operadores (Anexo II) en ict-rtv.ts;
// equipamiento de los recintos (Anexo III) y papeles de la obra (Orden ITC/1644/2011, RD 244/2010 y
// Orden ITC/1142/2010) en ict-ejecucion.ts.
export const NORMATIVE_VERSION = "0.7.1-revision-parcial";

/**
 * Fecha (AAAA-MM-DD) de la última revisión de los valores contra el texto
 * oficial. Mientras sea `null`, el pie de la web enlaza a la pregunta
 * frecuente «¿Están comprobados los datos de la norma?» (content/preguntas.ts,
 * id "norma"), que dice qué falta: si cambia lo que queda por comprobar,
 * cambiar también ese texto.
 */
export const NORMATIVE_REVIEWED_AT: string | null = null; // VERIFICAR: poner la fecha cuando se revisen todos los valores
