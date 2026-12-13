# InstalaCalc

Web de calculadoras técnicas y generación de documentación para instaladores
eléctricos y de telecomunicaciones en España (REBT e ICT).

El nombre «InstalaCalc» es provisional: se cambia en un solo archivo,
`config/sitio.ts`.

> **Estado: fase 1 de 8 (base y diseño).** La web publicada en el dominio sigue
> mostrando la página «Próximamente» (`index.html`, en la rama `main`). Este
> proyecto no se publica hasta la fase 4.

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
| `app/`                    | Páginas: inicio, `/electricidad`, `/ict`, `/precios`                       |
| `app/plantilla/`          | Página de muestra de la plantilla de calculadora (se borrará en la fase 2) |
| `components/ui/`          | Piezas base: botón, etiqueta, tarjeta, esqueleto de carga                  |
| `components/layout/`      | Cabecera, pie, logo e interruptor de modo oscuro                           |
| `components/calculadora/` | Plantilla común: campos, semáforo, resultado, paso a paso                  |
| `components/inicio/`      | Portada animada, rejilla de calculadoras, precios, preguntas               |
| `components/confianza/`   | Etiqueta de norma, aviso de responsabilidad, pago seguro                   |
| `lib/calc/`               | Cálculos como funciones puras (sin nada de interfaz)                       |
| `lib/normativa/`          | Valores normativos con su artículo. Los pendientes llevan `// VERIFICAR`   |
| `lib/calculadoras.ts`     | Catálogo de calculadoras: nombre, URL, norma y si está publicada           |
| `config/sitio.ts`         | Nombre, dominio e interruptores de lo que aún no está construido           |
| `config/planes.ts`        | Planes y precios                                                           |
| `content/`                | Textos: preguntas frecuentes (y, más adelante, guías)                      |
| `tests/`                  | Tests automáticos                                                          |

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
