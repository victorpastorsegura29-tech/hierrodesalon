// Abre el modelo en el visor de realidad aumentada del iPhone y el iPad (AR
// Quick Look), que ya viene en el sistema: no hay que instalar nada. Safari no
// tiene cámara con 3D dentro de una web (WebXR), así que se le da un enlace a un
// archivo USDZ y él pone lo demás.
//
// Se hace como en model-viewer, el visor de Google que usan muchas tiendas: un
// enlace `rel="ar"` con una sola imagen dentro, que se pulsa desde el programa.

/** Navegadores del iPhone que no son Safari y también lo abren, aunque no lo digan. */
const OTHER_BROWSERS = /CriOS\/|EdgiOS\/|FxiOS\/|GSA\/|DuckDuckGo\//;
/** Tiempo de sobra para que el visor lea el archivo antes de soltarlo. */
const KEEP_MS = 120_000;

export function isAppleTouch(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Si este navegador puede abrir el visor de Apple. Dentro de otras apps (WhatsApp, Instagram...) no se puede. */
export function canOpenAppleViewer(): boolean {
  return isAppleTouch() && (OTHER_BROWSERS.test(navigator.userAgent) || document.createElement("a").relList.supports("ar"));
}

/** Abre el archivo a tamaño real, sin que se pueda agrandar ni encoger con los dedos. */
export function openAppleViewer(file: Blob, fileName: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.rel = "ar";
  link.href = `${url}#allowsContentScaling=0`;
  link.download = fileName;
  link.style.display = "none";
  link.appendChild(document.createElement("img"));
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, KEEP_MS);
}
