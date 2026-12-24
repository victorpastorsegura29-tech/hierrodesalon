// Script en línea que se ejecuta antes de pintar la página:
//  - aplica el tema guardado o, si no hay, la preferencia del sistema;
//  - marca <html data-js>, por si un estilo depende de que haya JavaScript;
//  - pone <html data-obra> si el modo obra estaba puesto (obra-mode.ts).
// Así no hay parpadeo de tema al cargar. (Patrón recomendado por Next.js.)

export const THEME_STORAGE_KEY = "tema";

const script = `(function(){try{var d=document.documentElement;d.setAttribute("data-js","");var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}d.setAttribute("data-theme",t);if(localStorage.getItem("modo-obra")==="1"){d.setAttribute("data-obra","")}}catch(e){}})()`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
