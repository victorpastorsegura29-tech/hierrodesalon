// Aviso para cuando la página se ve pero su programa no arranca (falta un
// archivo, o el navegador es viejo y no lo entiende): se puede escribir y el
// resultado del ejemplo sigue ahí, sin cambiar. Va en el HTML, con los estilos
// puestos a mano y un guion que entiende cualquier navegador, porque en ese caso
// no se puede contar con nada más.
//
// PwaProvider marca <html data-arrancada> al arrancar. El guion cuenta segundos
// con un temporizador del navegador, y solo con la página a la vista: si el móvil
// va lento o está bloqueado, la cuenta también va más despacio.

const BOX_ID = "aviso-arranque";
const STARTED = "data-arrancada";

/** Segundos de margen desde que se ha descargado todo. */
const AFTER_LOAD_S = 8;
/** Y si la descarga no acaba nunca (conexión colgada), desde el principio. */
const WITHOUT_LOAD_S = 30;

const script = `(function(){var d=document,n=0,m=${WITHOUT_LOAD_S};window.addEventListener("load",function(){n=0;m=${AFTER_LOAD_S}});var t=setInterval(function(){var b=d.getElementById("${BOX_ID}");if(d.documentElement.hasAttribute("${STARTED}")){if(b)b.hidden=true;clearInterval(t);return}if(b&&!d.hidden&&++n>=m)b.hidden=false},1000)})()`;

/** Lo llama PwaProvider: la página ya funciona. */
export function markStarted(): void {
  document.documentElement.setAttribute(STARTED, "");
  document.getElementById(BOX_ID)?.setAttribute("hidden", "");
}

export function StartupNotice() {
  return (
    <>
      <div
        id={BOX_ID}
        hidden
        role="alert"
        suppressHydrationWarning
        style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 100, padding: "14px 16px 18px", background: "#ffe08a", color: "#0e1110", borderTop: "3px solid #0e1110", fontSize: 16, lineHeight: 1.45 }}
      >
        <strong>Esta página no ha terminado de cargar.</strong> En las calculadoras, los números son de ejemplo y no cambian aunque escribas otros.{" "}
        <a href="" style={{ color: "#0e1110", fontWeight: 700, textDecoration: "underline" }}>
          Vuelve a cargarla
        </a>
        . Si sigue igual, actualiza el dispositivo o prueba con otro navegador.
      </div>
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </>
  );
}
