# Tipografías

Las fuentes se sirven desde la propia web (sin peticiones a Google Fonts):

- `archivo-latin.woff2`: Archivo (variable), para los titulares y el nombre de la web.
- `inter-latin.woff2`: Inter (variable), para los textos.
- `jetbrains-mono-latin.woff2`: JetBrains Mono (variable), para cifras y resultados.
- `inter-tecnico.woff2` y `jetbrains-mono-tecnico.woff2`: letras griegas y símbolos
  de fórmula (γ, Ω, φ, Δ, ≤, ≥, ≈, √, →...) de las dos fuentes anteriores. El
  navegador solo los descarga en las páginas que usan alguno de esos signos.

Todas tienen licencia SIL Open Font License 1.1, que permite el uso comercial
y modificarlas. Ninguna declara un nombre reservado.

## De dónde sale cada archivo

- Inter y JetBrains Mono (latinos): paquetes `@fontsource-variable/inter` y
  `@fontsource-variable/jetbrains-mono`, subconjunto latino, que incluye el español.
- Archivo: `archivo-latin-standard-normal.woff2` del paquete
  `@fontsource-variable/archivo` (90 KB, con los ejes de peso y de ancho),
  recortado a lo que usa la web para que pese 55 KB:

  ```
  fonttools varLib.instancer archivo-latin-standard-normal.woff2 wdth=85:100 wght=500:900 --output app/fonts/archivo-latin.woff2
  ```

  Los titulares van al 88 % de ancho y los títulos de tarjeta al 92 %
  (`font-stretch` en `app/globals.css`). Mientras carga se usa «Archivo
  reserva» (Arial negrita al 92 %, definida en `app/globals.css`), que ocupa
  casi lo mismo, para que el titular no salte.
- Subconjuntos técnicos: se sacan de las fuentes completas del repositorio
  `google/fonts` (Inter 4.001 y JetBrains Mono 2.211, las mismas versiones que
  los archivos latinos) con `scripts/fuentes/subconjunto-tecnico.py`. El script
  escribe el `unicode-range` que hay que copiar en `app/layout.tsx`.

## Signos que siguen saliendo en la fuente del sistema

Ninguna de las dos fuentes los tiene: ∛, ⋮, ⌈ y ⌉. JetBrains Mono tampoco
tiene ⁻ ni los signos de ohmio (U+2126) e incremento (U+2206); las letras
griegas Ω y Δ sí están.
