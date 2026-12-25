# Copias de seguridad

Cada noche (02:40 UTC) la base de datos llama a `/api/diaria`, que guarda una copia en el almacén KV `COPIAS` de Cloudflare, con los datos en la Unión Europea. Cada copia se llama `copia/AAAA-MM-DD.json` y se borra sola a los 30 días. Si un día falla, llega un correo al titular. La última se ve en Tu cuenta, en Administración.

**Qué lleva:** usuarios (sin contraseña), perfiles y planes, compras, usos de documentos y planos, lo guardado en la cuenta, avisos de la agenda, informes con código y desistimientos.

**Qué no lleva:** contraseñas, ni siquiera cifradas, fotos y todo lo que se queda en el dispositivo de cada uno, y los cobros, que están en Stripe.

La copia tiene datos personales. No se sube al repositorio, que es público, ni se manda por correo o chat, y se borra del ordenador al terminar.

## Recuperar

1. En Cloudflare, abre Storage & databases, Workers KV, el almacén de copias, y descarga la del día que quieras.
2. Conviértela en SQL: `node scripts/copias/restaurar.cjs copia.json > restaurar.sql`.
3. Prepara la base. Si es un proyecto nuevo de Supabase, ejecuta antes todas las migraciones en orden y cambia `config/cuentas.ts` y la clave secreta de Cloudflare.
4. Ejecuta `restaurar.sql` con `psql`. Se carga entera o no se carga nada. No pisa lo que ya exista: solo añade lo que falta. Si alguien se había registrado otra vez con el mismo correo, lo dice y no carga nada: borra antes esa cuenta nueva en Supabase y repite.
5. Avisa a los usuarios: tienen que poner una contraseña nueva con «He olvidado mi contraseña».

La prueba `tests/diaria/copia.test.ts` hace el recorrido completo en una base de pruebas: copia, pérdida y recuperación.
