// Con qué botón de la leyenda se apaga cada canal del modelo (un circuito, un
// tipo de cable o una canalización). Lo usan el visor 3D y la vista con la
// cámara, para que los dos enseñen lo mismo.

/** Cómo se filtra: por circuito (vivienda), por tipo de circuito (edificio) o por red (telecomunicaciones). */
export type ChannelFilterBy = "circuit" | "code" | "network";

/** Filtro de un canal, o `null` si no se puede apagar. `codeOf` da el código de un circuito por su nombre. */
export function channelFilter(key: string, filterBy: ChannelFilterBy, codeOf: (id: string) => string | undefined): string | null {
  if (key.startsWith("c:")) {
    const id = key.slice(2);
    return filterBy === "circuit" ? id : (codeOf(id) ?? id);
  }
  if (key === "link:individual" || key === "link:shaft") return "di";
  if (key === "link:general") return "lga";
  if (key === "tel:secondary" || key === "tel:principal" || key === "tel:entry") return "canalizaciones";
  // Las bajantes y los cables de las antenas son coaxiales: se apagan con el coaxial de las redes interiores.
  if (key === "tel:rtv") return "coax";
  if (key.startsWith("tel:")) return key.slice(4);
  return null;
}
