# InstalaCalc

Web de calculadoras técnicas y generación de documentación para instaladores
eléctricos y de telecomunicaciones en España (REBT e ICT).

El nombre «InstalaCalc» es provisional: se cambia en un solo archivo,
`config/sitio.ts`.

> **Publicación:** la rama `main` se publica sola en https://instalacalc.es
> con Cloudflare Pages (proyecto «hierrodesalon»). Cloudflare ejecuta
> `npx next build` y sirve la carpeta `out` como archivos estáticos
> (`output: "export"` en `next.config.ts`; cabeceras en `public/_headers`).
>
> La calculadora de sección de cable está construida pero aparece como
> «Próximamente» hasta que se rellenen las tablas de intensidades admisibles
> en `lib/normativa/intensidades.ts` (son de la norma UNE-HD 60364-5-52, de
> pago, y no se incluyen). Con `npm run dev` se puede probar con unas tablas
> inventadas (`lib/demo/`), siempre con un aviso bien visible.

## Cómo arrancarla en tu ordenador

Hace falta tener instalado [Node.js](https://nodejs.org) versión 22 o superior.

```bash
npm install     # solo la primera vez: descarga las dependencias
npm run dev     # arranca la web en http://localhost:3000
```

Otros comandos:

| Comando             | Para qué sirve                                         |
| ------------------- | ------------------------------------------------------ |
| `npm run build`     | Genera la versión de producción                        |
| `npm run start`     | Sirve la versión de producción (después de `build`)    |
| `npm test`          | Ejecuta los tests de fórmulas y utilidades (Vitest)    |
| `npm run lint`      | Revisa el estilo del código                            |
| `npm run typecheck` | Comprueba los tipos de TypeScript                      |

## Qué hay en cada carpeta

| Carpeta                   | Contenido                                                                  |
| ------------------------- | -------------------------------------------------------------------------- |
| `app/`                    | Páginas: inicio, `/electricidad` (y sus calculadoras), `/ict`, `/precios`  |
| `components/ui/`          | Piezas base: botón, etiqueta, tarjeta, esqueleto de carga                  |
| `components/layout/`      | Cabecera, pie, logo e interruptor de modo oscuro                           |
| `components/calculadora/` | Plantilla común: campos, semáforo, resultado, paso a paso                  |
| `components/inicio/`      | Portada animada, rejilla de calculadoras, precios, preguntas               |
| `components/confianza/`   | Etiqueta de norma, aviso de responsabilidad, pago seguro                   |
| `lib/calc/`               | Cálculos como funciones puras (sin nada de interfaz)                       |
| `lib/normativa/`          | Valores normativos con su artículo. Los pendientes llevan `// VERIFICAR`   |
| `lib/cargas/`             | cos φ orientativo por tipo de aparato (no es norma: el bueno es la placa)  |
| `lib/demo/`               | Tablas inventadas para probar la sección de cable. Nunca salen publicadas  |
| `lib/calculadoras.ts`     | Catálogo de calculadoras: nombre, URL, norma y si está publicada           |
| `config/sitio.ts`         | Nombre, dominio e interruptores de lo que aún no está construido           |
| `config/planes.ts`        | Planes y precios                                                           |
| `content/`                | Textos: preguntas frecuentes y explicación de cada calculadora             |
| `tests/`                  | Tests automáticos: ejemplos resueltos a mano de cada calculadora           |
| `functions/`              | Lo poco que corre en el servidor (Cloudflare Pages Functions)              |

### Lista «Avísame cuando salga Pro»

El formulario de `/precios` envía el correo a `functions/api/avisame.ts`, que lo
guarda en el almacén KV de Cloudflare «instalacalc-avisos-pro» (datos en la UE).
En el proyecto de Pages tiene que estar enlazado con el nombre `AVISOS_PRO`
(Configuración → Enlaces), en Preview y en Production; si falta, el formulario
avisa de que la lista no está activa. Los correos se ven en Cloudflare →
Storage & databases → Workers KV → instalacalc-avisos-pro (uno por clave
`correo:...`). Después de enviar el aviso, se borra la lista.

## Reglas del proyecto

- Los valores normativos (límites, tablas, coeficientes) viven solo en
  `lib/normativa/`, con la referencia del artículo al lado. Lo que no esté
  comprobado contra el texto oficial lleva el comentario `// VERIFICAR`.
- Se calcula con precisión completa y se redondea solo al mostrar.
- Código en TypeScript estricto, comentarios en español y nombres de variables
  en inglés.
- No se muestra nada que no sea real: ni testimonios, ni cifras, ni funciones
  que todavía no existen (para eso están los interruptores de `config/sitio.ts`).

## Valores pendientes de verificar

Para ver la lista completa:

```bash
grep -rn "VERIFICAR" lib config app components content
```

### Pagos con Stripe (modo de prueba)

- `functions/api/pagos/crear.ts` crea el pago (Stripe Checkout). El precio sale de `config/planes.ts`, nunca del navegador.
- `functions/api/pagos/stripe.ts` recibe los avisos firmados de Stripe y es lo único que cambia el plan o los documentos.
- `functions/api/pagos/portal.ts` abre el portal de cliente (tarjeta, cancelar, recibos).
- Secretos en Cloudflare (Settings → Variables and secrets, tipo Secret): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUPABASE_SECRET_KEY`. Nunca en el código.
- Base de datos: ejecutar `supabase/migrations/0002_pagos.sql` después de `0001_perfiles.sql`.
- `features.payments` en `config/sitio.ts` enseña los botones de pago. No activarlo en producción hasta cobrar de verdad.

### Lo que se guarda en la cuenta

- Todo pasa por funciones de la base (`supabase/migrations/0005_datos_de_la_cuenta.sql`): el navegador nunca lee ni escribe tablas. La base aplica los límites de cada plan aunque la web se equivoque.
- Qué guarda cada plan: logo y empresa, cualquiera; proyectos, 3 (Gratis), 5 (con documentos sueltos) o sin límite (Pro); presupuestos, actas y partes, con Pro o dentro de un proyecto con el expediente pagado; agenda y precios propios, con Pro. Con el plan Gratis lo demás se queda en el dispositivo.
- Lo guardado en el dispositivo sigue siendo lo que usa cada herramienta, así que todo funciona sin cobertura. `lib/nube/` lo pone de acuerdo con la cuenta: las listas, elemento a elemento (gana el cambio más nuevo); la agenda, juntando los cambios de cada dispositivo (`lib/agenda/fusion.ts`).
- Lo que hay en un dispositivo lleva apuntada la cuenta con la que se guardó: al entrar con otra no se mezcla hasta que la persona lo pide.
- Orden de las migraciones: `0001` a `0006`, una vez cada una, en Supabase → SQL Editor.

### Avisos de la agenda por correo

- La web calcula qué avisar y qué día (`lib/agenda/recordatorios.ts`) y lo deja en la tabla `reminders` (`0006_avisos_por_correo.sql`).
- Cada mañana (05:15 UTC) la base llama a `functions/api/avisos/enviar.ts` con un vale de un solo uso; la función manda un correo por persona con Resend y marca los avisos como enviados. Si algo falla, se reintenta los tres días siguientes.
- Secretos en Cloudflare, además de `SUPABASE_SECRET_KEY`: `RESEND_API_KEY` (una clave de Resend con permiso solo de envío). Sin ella la función responde 503 y no se manda nada.
- La dirección a la que llama la base está en la tabla `app_config` (`avisos_url`). Para probar en una vista previa: `update public.app_config set value = 'https://<vista-previa>/api/avisos/enviar' where key = 'avisos_url';` y después `select public.send_due_reminders();`.

### Pruebas

- `npx vitest run`: cálculos, documentos y también la base de datos de verdad (las migraciones se ejecutan en un Postgres en memoria, `tests/base/base.ts`) con dos dispositivos imitados (`tests/nube/entorno.ts`).
- `npm run typecheck` lanza primero `next typegen` (crea los tipos de las rutas, como `PageProps`) y después `tsc --noEmit`: así funciona también en un clon recién descargado.
- Con cuenta y en un navegador de verdad (dos dispositivos, cuenta de mentira sobre la misma base de datos en memoria): con la web en marcha (`npx next dev -p 3111`), `NAV_URL=http://localhost:3111 npx vitest run --config vitest.navegador.config.mts`. Los recorridos están en `tests/navegador/cuenta.nav.ts`.
