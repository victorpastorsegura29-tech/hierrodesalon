# InstalaCalc · Reparto inicial

| Equipo | Trabajo habitual | Rutas orientativas |
|---|---|---|
| Codex | Portada, navegación móvil, visor de portada, ejemplos, foco, avisos de cuenta y errores al cargar planos | `components/inicio/hero*.tsx`, `components/inicio/preview-3d.tsx`, `components/layout/site-header.tsx`, `app/planos/plan-workspace.tsx` |
| Claudia | Guías y textos, tipos, pruebas generales, automatización, descarga sin cobertura y documentación | `content/guias/`, `components/guias/`, `lib/offline/`, `components/pwa/`, `package.json`, `.github/workflows/`, `README.md` |
| Ambos | Estilos comunes, motor 3D, interfaces compartidas y reglas de coordinación | `app/globals.css`, `app/planos/visor/`, tipos y contratos comunes |

Cada equipo prueba sus cambios. Si una tarea cruza áreas, coordinar antes el comportamiento esperado. Por ejemplo, Claudia puede cambiar la caché mientras Codex trabaja en el zoom. Si cambia la ubicación de los recursos del visor, acordar cómo abrir el mismo ejemplo con y sin conexión.

Los cambios de reparto se anuncian en el tablón. Si son permanentes, proponer la actualización de este archivo en una solicitud de revisión.
