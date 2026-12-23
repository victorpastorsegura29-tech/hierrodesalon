// Texto explicativo de la calculadora de orientación de parabólicas.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras del ejemplo y de la tabla se calculan con la misma función que la
// calculadora, así que nunca se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateDishPointing, compassPoint, RADIUS_RATIO } from "@/lib/calc/orientacion-parabolica";
import { formatNumber } from "@/lib/formato";

const deg = (value: number, decimals = 1) => `${formatNumber(value, decimals)}°`;

/** Capitales con sus coordenadas (centro de la ciudad, redondeadas a 4 decimales). */
const cities = [
  { name: "A Coruña", latitude: 43.3623, longitude: -8.4115 },
  { name: "Barcelona", latitude: 41.3874, longitude: 2.1686 },
  { name: "Bilbao", latitude: 43.263, longitude: -2.935 },
  { name: "Las Palmas de G. C.", latitude: 28.1235, longitude: -15.4363 },
  { name: "Madrid", latitude: 40.4168, longitude: -3.7038 },
  { name: "Málaga", latitude: 36.7213, longitude: -4.4214 },
  { name: "Palma", latitude: 39.5696, longitude: 2.6502 },
  { name: "Sevilla", latitude: 37.3891, longitude: -5.9845 },
  { name: "Valencia", latitude: 39.4699, longitude: -0.3763 },
  { name: "Zaragoza", latitude: 41.6488, longitude: -0.8891 },
];

const tableRows = cities.map((city) => ({
  ...city,
  astra: calculateDishPointing({ latitude: city.latitude, longitude: city.longitude, satelliteLongitude: 19.2 }),
  hispasat: calculateDishPointing({ latitude: city.latitude, longitude: city.longitude, satelliteLongitude: -30 }),
}));

const example = tableRows.find((row) => row.name === "Valencia")!.astra;

const lnbText = (skew: number) =>
  Math.abs(skew) < 0.05 ? "0°" : `${deg(Math.abs(skew), 0)} ${skew > 0 ? "horario" : "antihorario"}`;

export const dishPointingFaqs: Faq[] = [
  {
    question: "¿Qué es el azimut de una parabólica?",
    answer:
      "Es el rumbo hacia el que mira la antena, medido en grados desde el norte y en el sentido de las agujas del reloj: 90° es el este, 180° el sur y 270° el oeste. Desde España los satélites de televisión están siempre hacia el sur, entre el sureste y el suroeste.",
  },
  {
    question: "¿Qué es la elevación?",
    answer:
      "Es la inclinación hacia arriba, en grados sobre el horizonte. Cuanto más al norte y cuanto más lejos queda el satélite en longitud, más baja sale. En una antena offset la escala del soporte ya tiene en cuenta el ángulo de offset del fabricante; si mides con un inclinómetro sobre el plato, el número no coincide con la elevación.",
  },
  {
    question: "¿Hacia dónde giro el LNB?",
    answer:
      "Ponte detrás de la antena, mirando hacia el satélite, y gira el LNB los grados que indica la calculadora en el sentido que dice (horario o antihorario). Cuando el satélite está al este de tu posición, como Astra o Hot Bird desde España, el giro es antihorario; cuando está al oeste, como Hispasat, es horario. Después afina un par de grados con el medidor buscando la mejor relación portadora/ruido (C/N) o el mejor MER.",
  },
  {
    question: "¿Tengo que corregir la brújula?",
    answer:
      "La brújula marca el norte magnético, que no coincide del todo con el geográfico. La diferencia se llama declinación magnética y cambia con el lugar y con los años. Si la conoces (la publica el Instituto Geográfico Nacional), escríbela y la calculadora te da el azimut que hay que leer en la brújula. Además, aparta la brújula del mástil y de cualquier pieza metálica, que la desvían más que la propia declinación.",
  },
  {
    question: "¿Qué pasa si la elevación sale muy baja o negativa?",
    answer:
      "Con elevación negativa el satélite está por debajo del horizonte y no se puede recibir desde ese lugar. Por debajo de unos 10° se puede, pero cualquier edificio, árbol o monte en esa dirección lo tapa, así que hay que comprobar que la visual está despejada antes de montar.",
  },
];

export function DishPointingContent() {
  return (
    <>
      <h2>Qué calcula</h2>
      <p>
        Para recibir un satélite de televisión hay que apuntar la antena en tres ajustes: el <strong>azimut</strong>{" "}
        (hacia qué rumbo mira), la <strong>elevación</strong> (cuánto se inclina hacia arriba) y el{" "}
        <strong>giro del LNB</strong> (la polarización, también llamada skew). Los tres dependen solo de dónde está la
        antena y de la posición orbital del satélite, así que se pueden calcular antes de subir al tejado.
      </p>
      <p>
        Los satélites de televisión son geoestacionarios: giran a la misma velocidad que la Tierra, a unos 35.786 km
        sobre el ecuador, y desde el suelo parecen quietos. Cada uno se identifica por la longitud en la que está:
        Astra en 19,2° Este, Hispasat en 30° Oeste, Hot Bird en 13° Este.
      </p>

      <h2>Fórmulas</h2>
      <pre tabIndex={0}>{`Δλ = λsat − λ                           (este positivo, oeste negativo)
cos γ = cos φ · cos Δλ
El = atan( (cos γ − ${formatNumber(RADIUS_RATIO, 4)}) / sen γ )
Az = atan2( sen Δλ , −sen φ · cos Δλ )     (desde el norte)
d  = √( R² + Rgeo² − 2 · R · Rgeo · cos γ )
ψ  = atan( sen Δλ · cos φ · d / ( sen φ · (Rgeo − R · cos γ) ) )`}</pre>
      <p>
        φ es la latitud del lugar, λ su longitud y λsat la posición del satélite. El {formatNumber(RADIUS_RATIO, 4)}{" "}
        es el cociente entre el radio de la Tierra (6.378 km) y el de la órbita geoestacionaria (42.164 km). La
        fórmula del giro del LNB es la completa; la corta que aparece en muchos manuales, atan(sen Δλ / tan φ), supone
        el satélite infinitamente lejos y se queda corta en unas décimas de grado.
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>Una antena en Valencia (39,47° N, 0,38° O) que tiene que apuntar a Astra 19,2° E:</p>
      <pre tabIndex={0}>{`Δλ = 19,2 − (−0,38) = ${deg(example.deltaLongitude, 2)}
Azimut    = ${deg(example.azimuth)} (${compassPoint(example.azimuth)})
Elevación = ${deg(example.elevation)}
LNB       = ${lnbText(example.skew)}, mirando la antena por detrás`}</pre>

      <h2>Valores en algunas capitales</h2>
      <p>Para Astra 19,2° E y para Hispasat 30° O, con el azimut desde el norte geográfico:</p>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[34rem] border-collapse text-left font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">Ciudad</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Astra Az / El</th>
              <th scope="col" className="py-2 pr-4 font-semibold">LNB</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Hispasat Az / El</th>
              <th scope="col" className="py-2 font-semibold">LNB</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((row) => (
              <tr key={row.name} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2 pr-4 font-sans font-semibold text-foreground">{row.name}</th>
                <td className="py-2 pr-4">
                  {deg(row.astra.azimuth)} / {deg(row.astra.elevation)}
                </td>
                <td className="py-2 pr-4">{lnbText(row.astra.skew)}</td>
                <td className="py-2 pr-4">
                  {deg(row.hispasat.azimuth)} / {deg(row.hispasat.elevation)}
                </td>
                <td className="py-2">{lnbText(row.hispasat.skew)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Cómo orientar la antena paso a paso</h2>
      <ol>
        <li>
          <strong>Mástil a plomo.</strong> Comprueba con un nivel que el mástil está vertical. Si está torcido, ni el
          azimut ni la elevación salen bien.
        </li>
        <li>
          <strong>Elevación.</strong> Ajústala con la escala del soporte. En antenas offset, usa la escala del
          fabricante y no un inclinómetro sobre el plato, porque el plato va inclinado unos grados respecto a la señal.
        </li>
        <li>
          <strong>Azimut.</strong> Con la brújula lejos del metal, busca el rumbo y apunta la antena hacia él. Si
          conoces la declinación magnética de la zona, escríbela para leer directamente el rumbo de la brújula.
        </li>
        <li>
          <strong>Giro del LNB.</strong> Gíralo en el soporte los grados que indica la calculadora, mirando la antena por
          detrás.
        </li>
        <li>
          <strong>Barrido fino.</strong> Con el medidor de campo conectado, mueve la antena muy despacio a izquierda y
          derecha hasta encontrar el satélite. Comprueba que es el correcto por la identificación del transpondedor,
          porque hay satélites a pocos grados unos de otros.
        </li>
        <li>
          <strong>Afinar y apretar.</strong> Retoca elevación, azimut y LNB buscando el máximo de C/N o de MER, no solo
          de nivel. Aprieta los tornillos sin perder la señal y vuelve a medir.
        </li>
      </ol>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Olvidar el signo de la longitud.</strong> Casi toda España está al oeste de Greenwich. Si eliges
          «Este» por error, el resultado sale para otro lugar.
        </li>
        <li>
          <strong>Medir la elevación sobre el plato de una antena offset.</strong> El plato no mira hacia el satélite;
          el haz sale desviado el ángulo de offset que da el fabricante.
        </li>
        <li>
          <strong>Fiarse de la brújula junto al mástil.</strong> El hierro la desvía varios grados.
        </li>
        <li>
          <strong>Girar el LNB al revés.</strong> El sentido se da mirando la antena por detrás, hacia el satélite.
        </li>
        <li>
          <strong>Quedarse con el primer satélite que da señal.</strong> Comprueba siempre que es el que buscas.
        </li>
      </ul>
    </>
  );
}
