// Piezas comunes a varias calculadoras: validaciones básicas y constantes.

import { z } from "zod";

/** Número mayor que cero. */
export const positiveNumber = z.number().positive().finite();

/** Número mayor o igual que cero. */
export const nonNegativeNumber = z.number().min(0).finite();

/** Número entero mayor o igual que cero (unidades que se cuentan: tomas, viviendas...). */
export const countNumber = z.number().int().min(0).finite();

/** Factor de potencia: mayor que 0 y como máximo 1. */
export const powerFactorNumber = z.number().gt(0).lte(1);

export const SQRT3 = Math.sqrt(3);

/** Tolerancia para que una comparación justa en el límite no falle por redondeos internos. */
export const LIMIT_TOLERANCE = 1e-9;
