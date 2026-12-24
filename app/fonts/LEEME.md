# Tipografías

Las fuentes se sirven desde la propia web (sin peticiones a Google Fonts):

- `sofia-condensed-latin.woff2`: Sofia Sans Condensed (variable), para los
  titulares, las cifras grandes y el nombre de la web.
- `archivo-latin.woff2`: Archivo (variable), solo para los titulares de la
  portada en el móvil. El PC no la descarga.
- `atkinson-next-latin.woff2`: Atkinson Hyperlegible Next (variable), para los
  textos y los datos. Está dibujada para que 0/O, 1/l/I y 6/8 no se confundan.
- `jetbrains-mono-latin.woff2`: JetBrains Mono (variable), para las fórmulas de
  las explicaciones.
- `inter-tecnico.woff2` y `jetbrains-mono-tecnico.woff2`: letras griegas y símbolos
  de fórmula (γ, Ω, φ, Δ, ≤, ≥, ≈, √, →...) de Inter y JetBrains Mono, porque
  ninguna de las dos primeras los trae en su archivo latino. El navegador solo los descarga en las páginas que usan alguno de esos signos.

Todas tienen licencia SIL Open Font License 1.1, que permite el uso comercial
y modificarlas. Ninguna declara un nombre reservado.

## De dónde sale cada archivo

- Archivo: `archivo-latin-standard-normal.woff2` del paquete
  `@fontsource-variable/archivo`, recortado a los anchos y pesos que usa la web:

  ```
  fonttools varLib.instancer archivo-latin-standard-normal.woff2 wdth=85:100 wght=500:900 --output app/fonts/archivo-latin.woff2
  ```

- Atkinson y JetBrains Mono (latinos): paquetes
  `@fontsource-variable/atkinson-hyperlegible-next` 5.3.1 y
  `@fontsource-variable/jetbrains-mono`, subconjunto latino, que incluye el español.
- Sofia: `sofia-sans-condensed-latin-wght-normal.woff2` del paquete
  `@fontsource-variable/sofia-sans-condensed` 5.3.1 (41 KB), recortado a los pesos
  que usa la web para que pese 28 KB:

  ```
  fonttools varLib.instancer sofia-sans-condensed-latin-wght-normal.woff2 wght=600:900 --output app/fonts/sofia-condensed-latin.woff2
  ```

  Mientras carga se usa «Sofia reserva» (Arial negrita al 74,5 %, definida en
  `app/globals.css`), que ocupa casi lo mismo, para que el titular no salte.
- Subconjuntos técnicos: se sacan de las fuentes completas del repositorio
  `google/fonts` (Inter 4.001 y JetBrains Mono 2.211, las mismas versiones que
  los archivos latinos) con `scripts/fuentes/subconjunto-tecnico.py`. El script
  escribe el `unicode-range` que hay que copiar en `app/layout.tsx`.

## Signos que siguen saliendo en la fuente del sistema

Ninguna de las dos fuentes los tiene: ∛, ⋮, ⌈ y ⌉. JetBrains Mono tampoco
tiene ⁻ ni los signos de ohmio (U+2126) e incremento (U+2206); las letras
griegas Ω y Δ sí están.
