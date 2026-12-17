# Lee las casillas de un impreso oficial en PDF (su nombre, página, posición,
# tamaño de letra y tipo) y las escribe como un archivo TypeScript. Con esa
# geometría la web escribe cada dato exactamente dentro de su casilla.
#
# Uso:  python3 -I scripts/documentos/campos-impreso.py impreso.pdf salida.ts NOMBRE_CONSTANTE
#
# El PDF es un archivo descargado: se ejecuta con -I y desde una carpeta
# distinta de la suya.
import re
import sys

from pypdf import PdfReader

source, target, constant = sys.argv[1], sys.argv[2], sys.argv[3]
reader = PdfReader(source)
rows = []
for page_index, page in enumerate(reader.pages):
    width = float(page.mediabox.width)
    height = float(page.mediabox.height)
    rotate = int(page.get("/Rotate", 0)) % 360
    if rotate not in (0, 90):
        raise SystemExit(f"página {page_index + 1}: giro de {rotate}° sin preparar")
    # Con /Rotate 90 la página se ve apaisada: (x, y) pasa a (y, ancho - x).
    # preparar-impreso.py deja el fondo igual de girado.
    shown_height = width if rotate == 90 else height
    for ref in page.get("/Annots") or []:
        annot = ref.get_object()
        if annot.get("/Subtype") != "/Widget":
            continue
        name = None
        field_type = None
        flags = None
        appearance = None
        align = None
        node = annot
        while node is not None:
            if name is None and "/T" in node:
                name = str(node["/T"])
            if field_type is None and "/FT" in node:
                field_type = str(node["/FT"])
            if flags is None and "/Ff" in node:
                flags = int(node["/Ff"])
            if appearance is None and "/DA" in node:
                appearance = str(node["/DA"])
            if align is None and "/Q" in node:
                align = int(node["/Q"])
            node = node["/Parent"].get_object() if "/Parent" in node else None
        name = re.sub(r"\[\d+\]$", "", name or "")
        # Los botones de acción del impreso (borrar, imprimir) no son casillas
        if field_type == "/Btn" and (flags or 0) & 65536:
            continue
        x0, y0, x1, y1 = (float(v) for v in annot["/Rect"])
        x0, x1 = min(x0, x1), max(x0, x1)
        y0, y1 = min(y0, y1), max(y0, y1)
        if rotate == 90:
            x0, y0, x1, y1 = y0, width - x1, y1, width - x0
        kind = {"/Tx": "text", "/Btn": "check", "/Sig": "signature"}.get(field_type, "text")
        size = 0.0
        match = re.search(r"([\d.]+)\s+Tf", appearance or "")
        if match:
            size = float(match.group(1))
        state = None
        if kind == "check":
            normal = annot.get("/AP", {}).get("/N")
            if normal is not None:
                states = [str(k) for k in normal.get_object().keys() if str(k) != "/Off"]
                state = states[0][1:] if states else None
        rows.append(
            dict(
                name=name,
                page=page_index + 1,
                x=round(x0, 2),
                y=round(shown_height - y1, 2),
                w=round(x1 - x0, 2),
                h=round(y1 - y0, 2),
                kind=kind,
                size=size,
                multiline=bool((flags or 0) & 4096),
                align=align or 0,
                state=state,
            )
        )

# Nombres repetidos: los botones de opción se distinguen por su estado
# (nombre#estado) y las casillas que se repiten en cada página, por la página
# (nombre@página).
counts = {}
for row in rows:
    counts[row["name"]] = counts.get(row["name"], 0) + 1
for row in rows:
    if counts[row["name"]] > 1:
        row["name"] = f'{row["name"]}#{row["state"]}' if row["state"] else f'{row["name"]}@{row["page"]}'

# Si aun así se repite (un mismo campo dibujado dos veces en la misma
# página), se numera por orden de lectura: nombre@página.1, nombre@página.2.
counts = {}
for row in rows:
    counts[row["name"]] = counts.get(row["name"], 0) + 1
seen = {}
for row in sorted(rows, key=lambda r: (r["page"], r["y"], r["x"])):
    if counts[row["name"]] > 1:
        seen[row["name"]] = seen.get(row["name"], 0) + 1
        row["name"] = f'{row["name"]}.{seen[row["name"]]}'

names = [row["name"] for row in rows]
assert len(names) == len(set(names)), "hay casillas con el mismo nombre"

lines = [
    "// ARCHIVO GENERADO por scripts/documentos/campos-impreso.py. No editar a mano.",
    "//",
    "// Casillas del impreso oficial: página (desde 1), posición de la esquina",
    "// superior izquierda y tamaño en puntos (1/72 de pulgada), tipo, tamaño de",
    "// letra de la casilla y si admite varias líneas.",
    "",
    'import type { FormField } from "@/lib/documentos/pagina";',
    "",
    f"export const {constant} = {{",
]
for row in sorted(rows, key=lambda r: (r["page"], r["y"], r["x"])):
    parts = [f'page: {row["page"]}', f'x: {row["x"]}', f'y: {row["y"]}', f'w: {row["w"]}', f'h: {row["h"]}', f'kind: "{row["kind"]}"']
    if row["size"]:
        parts.append(f'size: {row["size"]:g}')
    if row["multiline"]:
        parts.append("multiline: true")
    lines.append(f'  "{row["name"]}": {{ {", ".join(parts)} }},')
lines.append("} as const satisfies Record<string, FormField>;")
lines.append("")
open(target, "w", encoding="utf-8").write("\n".join(lines))
print(len(rows), "casillas")
