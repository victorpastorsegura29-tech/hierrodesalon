"""Saca de una fuente completa el subconjunto «técnico» que usa la web.

Los archivos latinos de Inter y JetBrains Mono no traen letras griegas ni
símbolos matemáticos (γ, Ω, φ, Δ, ≤, ≥, √, →...), así que las fórmulas salían
en la fuente de reserva del sistema. Este script crea un archivo pequeño con
solo esos signos, con el mismo eje de peso que la fuente principal.

Uso (hace falta `pip install fonttools brotli`):

    python3 scripts/fuentes/subconjunto-tecnico.py ORIGEN.ttf DESTINO.woff2 [eje=valor ...]

Ejemplos, con las fuentes completas del repositorio google/fonts:

    python3 scripts/fuentes/subconjunto-tecnico.py "Inter[opsz,wght].ttf" app/fonts/inter-tecnico.woff2 opsz=14
    python3 scripts/fuentes/subconjunto-tecnico.py "JetBrainsMono[wght].ttf" app/fonts/jetbrains-mono-tecnico.woff2

Al acabar escribe el `unicode-range` que hay que copiar en `app/layout.tsx`.
"""

import sys
from io import BytesIO

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# Signos que usa la web y que no están en el subconjunto latino.
WANTED = (
    list(range(0x0391, 0x03A2))  # griegas mayúsculas Α-Ρ
    + list(range(0x03A3, 0x03AA))  # griegas mayúsculas Σ-Ω
    + list(range(0x03B1, 0x03CA))  # griegas minúsculas α-ω
    + [0x2070, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079, 0x207A, 0x207B]  # superíndices ⁰ ⁴-⁹ ⁺ ⁻
    + [0x2126, 0x2206]  # ohmio y incremento (iguales a Ω y Δ)
    + [0x2190, 0x2192]  # flechas ← →
    + [0x221A, 0x221B, 0x221E]  # raíces e infinito
    + [0x2248, 0x2260, 0x2264, 0x2265]  # ≈ ≠ ≤ ≥
    + [0x22EE, 0x2308, 0x2309]  # ⋮ ⌈ ⌉
)


def unicode_range(codepoints: list[int]) -> str:
    """Agrupa los códigos seguidos: U+0391-03A1, U+03A3-03A9..."""
    parts: list[str] = []
    start = prev = codepoints[0]
    for cp in codepoints[1:] + [None]:
        if cp is not None and cp == prev + 1:
            prev = cp
            continue
        parts.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
        if cp is not None:
            start = prev = cp
    return ", ".join(parts)


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    source, target, *pins = sys.argv[1:]

    font = TTFont(source)
    if pins:
        # Ejes que se fijan en un valor (por ejemplo opsz=14) para que el
        # archivo solo conserve el eje de peso, igual que la fuente principal.
        limits = {name: float(value) for name, value in (pin.split("=") for pin in pins)}
        font = instancer.instantiateVariableFont(font, limits)
        # Se guarda y se vuelve a abrir: el recorte necesita las tablas ya escritas.
        buffer = BytesIO()
        font.save(buffer)
        buffer.seek(0)
        font = TTFont(buffer)

    cmap = font.getBestCmap()
    present = sorted(cp for cp in WANTED if cp in cmap)
    missing = sorted(cp for cp in WANTED if cp not in cmap)

    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=present)
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)

    print(f"{target}: {len(present)} signos")
    if missing:
        print("No están en la fuente:", " ".join(f"U+{cp:04X}" for cp in missing))
    print("unicode-range:", unicode_range(present))


if __name__ == "__main__":
    main()
