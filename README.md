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
> Los cobros son reales (Stripe en modo real, `features.payments: true`
> desde el 17-dic-2026): cualquier cambio en `main` llega a clientes que pagan.
>
> La calculadora de sección de cable usa la tabla 1 de la ITC-BT-19 (cobre,
> aire a 40 °C, un solo circuito), por decisión del titular del 15-dic-2026
> (`lib/normativa/intensidades.ts`). Lo que esa tabla no trae (aluminio,
> enterrados, otras temperaturas, agrupamiento) está en la UNE-HD 60364-5-52,
> que es de pago y no se incluye.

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
| `npm run typecheck` | Comprueba los tipos de TypeScript (genera antes los de las rutas con `next typegen`) |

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
| `lib/demo/`               | Tablas inventadas para la sección de cable si faltaran las reales (solo con `npm run dev`). Hoy no se usan |
| `lib/calculadoras.ts`     | Catálogo de calculadoras: nombre, URL, norma y si está publicada           |
| `config/sitio.ts`         | Nombre, dominio e interruptores de lo que aún no está construido           |
| `config/planes.ts`        | Planes y precios                                                           |
| `content/`                | Textos: preguntas frecuentes y explicación de cada calculadora             |
| `tests/`                  | Tests automáticos: ejemplos resueltos a mano de cada calculadora           |
| `functions/`              | Lo poco que corre en el servidor (Cloudflare Pages Functions)              |
| `supabase/migrations/`    | Base de datos de las cuentas: se ejecutan a mano, en orden, en Supabase    |
| `.github/workflows/`      | Comprobaciones automáticas de GitHub en cada rama                          |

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

### Pagos con Stripe

- `functions/api/pagos/crear.ts` crea el pago (Stripe Checkout). El precio sale de `config/planes.ts`, nunca del navegador.
- `functions/api/pagos/stripe.ts` recibe los avisos firmados de Stripe y es lo único que cambia el plan o los documentos.
- `functions/api/pagos/portal.ts` abre el portal de cliente (tarjeta, cancelar, recibos).
- Secretos en Cloudflare (Settings → Variables and secrets, tipo Secret): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUPABASE_SECRET_KEY`. Nunca en el código.
- Base de datos: ejecutar `supabase/migrations/0002_pagos.sql` después de `0001_perfiles.sql`.
- `features.payments` en `config/sitio.ts` enseña los botones de pago y enciende los límites de los planes. Está en `true` en producción (cobros reales desde el 17-dic-2026): no apagarlo sin hablarlo con el titular.
- Con una clave de prueba de Stripe (`sk_test_...`), `crear` devuelve el detalle del error para depurar.

### Desistimiento de una compra

- `/desistir` cumple el artículo 106 bis del Real Decreto Legislativo 1/2007 (obligatorio desde el 25-ene-2027). El enlace del pie y el botón «Confirmar desistimiento» llevan el texto que pide la ley: no cambiarlos ni esconderlos.
- `functions/api/desistir.ts` apunta la declaración (`0011_desistimientos.sql`) y manda con Resend el justificante al comprador y un aviso al titular. No devuelve dinero ni cancela planes: eso se hace a mano en Stripe.
- Si un correo falla, la base llama cada 15 minutos a `functions/api/desistir/pendientes.ts` durante 23 horas.
- Secretos en Cloudflare: `SUPABASE_SECRET_KEY` y `RESEND_API_KEY`. Sin ellos, o sin la migración, la página ofrece mandar la declaración por correo.

### Lo que se guarda en la cuenta

- Todo pasa por funciones de la base (`supabase/migrations/0005_datos_de_la_cuenta.sql`): el navegador nunca lee ni escribe tablas. La base aplica los límites de cada plan aunque la web se equivoque.
- Qué guarda cada plan: logo y empresa, cualquiera; proyectos, 3 (Gratis), 5 (con documentos sueltos) o sin límite (Pro); presupuestos, actas y partes, con Pro o dentro de un proyecto con el expediente pagado; agenda y precios propios, con Pro. Con el plan Gratis lo demás se queda en el dispositivo.
- Lo guardado en el dispositivo sigue siendo lo que usa cada herramienta, así que todo funciona sin cobertura. `lib/nube/` lo pone de acuerdo con la cuenta: las listas, elemento a elemento (gana el cambio más nuevo); la agenda, juntando los cambios de cada dispositivo (`lib/agenda/fusion.ts`).
- Lo que hay en un dispositivo lleva apuntada la cuenta con la que se guardó: al entrar con otra no se mezcla hasta que la persona lo pide.
- Orden de las migraciones: de `0001` a la última (hoy `0011`), una vez cada una y en orden, en Supabase → SQL Editor. Las nuevas se ejecutan antes de publicar el código que las usa.

### Avisos de la agenda por correo

- La web calcula qué avisar y qué día (`lib/agenda/recordatorios.ts`) y lo deja en la tabla `reminders` (`0006_avisos_por_correo.sql`).
- Cada mañana (05:15 UTC) la base llama a `functions/api/avisos/enviar.ts` con un vale de un solo uso; la función manda un correo por persona con Resend y marca los avisos como enviados. Si algo falla, se reintenta los tres días siguientes.
- Secretos en Cloudflare, además de `SUPABASE_SECRET_KEY`: `RESEND_API_KEY` (una clave de Resend con permiso solo de envío). Sin ella la función responde 503 y no se manda nada.
- La dirección a la que llama la base está en la tabla `app_config` (`avisos_url`). Para probar en una vista previa: `update public.app_config set value = 'https://<vista-previa>/api/avisos/enviar' where key = 'avisos_url';` y después `select public.send_due_reminders();`.

### Pruebas

- GitHub pasa solo, en cada subida a cualquier rama, la instalación limpia, `npm run typecheck`, `npm run lint`, `npm test` y `npx next build` (`.github/workflows/comprobaciones.yml`). Antes de subir a `main`, esa comprobación tiene que estar en verde.
- Las pruebas que tardan (edificios enteros, crear la base de datos de prueba) llevan su propio tiempo máximo; el general sigue en 5 s. Para ver si aguantan un ordenador lento: `taskset -c 0,1 npx vitest run --maxWorkers=3` (Linux).
- `npx vitest run`: cálculos, documentos y también la base de datos de verdad (las migraciones se ejecutan en un Postgres en memoria, `tests/base/base.ts`) con dos dispositivos imitados (`tests/nube/entorno.ts`).
- `npm run typecheck` lanza primero `next typegen` (crea los tipos de las rutas, como `PageProps`) y después `tsc --noEmit`: así funciona también en un clon recién descargado.
- Con cuenta y en un navegador de verdad (dos dispositivos, cuenta de mentira sobre la misma base de datos en memoria): con la web en marcha (`npx next dev -p 3111`), `NAV_URL=http://localhost:3111 npx vitest run --config vitest.navegador.config.mts`. Los recorridos están en `tests/navegador/cuenta.nav.ts`.
