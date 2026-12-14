#!/usr/bin/env bash
# Construye la página de prueba de /documentos: la misma herramienta sin
# Next.js, para publicarla como página privada en claude.ai. Lleva al lado el
# CSS y las fuentes de la web y los impresos de public/impresos.
#
# Uso (desde la raíz del repositorio, después de `npm run build`):
#   scripts/documentos/pagina-prueba/construir.sh /carpeta/de/salida
#
# Las clases de <html> de index.html son las de las fuentes de app/layout.tsx:
# si cambian las fuentes, copiarlas de .next/server/app/documentos.html.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
out=${1:?Indica la carpeta de salida}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$here/index.html" "$here/main.tsx" "$here/vite.config.mjs" "$work/"
cp -r "$here/shims" "$work/"
ln -s "$repo/node_modules" "$work/node_modules"
mkdir -p "$work/public/assets" "$work/public/media" "$work/public/impresos"
css=("$repo"/.next/static/chunks/*.css)
if [ "${#css[@]}" -ne 1 ]; then echo "Se esperaba un solo CSS en .next/static/chunks" >&2; exit 1; fi
cp "${css[0]}" "$work/public/assets/app.css"
cp "$repo"/.next/static/media/*.woff2 "$work/public/media/"
cp -r "$repo/public/impresos/." "$work/public/impresos/"
mkdir -p "$out"
out=$(cd "$out" && pwd)
(cd "$work" && REPO="$repo" npx -y vite@7.3.8 build --outDir "$out")
