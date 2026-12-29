// Guía: orientación de la parabólica a Astra e Hispasat en todas las capitales
// de provincia. BORRADOR pendiente de revisión por el titular.
// Los ángulos salen de calculateDishPointing (la misma función que la
// calculadora). Coordenadas: centro de cada ciudad, redondeadas a 2 decimales
// (un error de 0,01° cambia los ángulos menos de 0,05°).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { calculateDishPointing, compassPoint, SATELLITES } from "@/lib/calc/orientacion-parabolica";
import { formatNumber } from "@/lib/formato";

const astra = SATELLITES.find((satellite) => satellite.id === "astra-19-2e")!;
const hispasat = SATELLITES.find((satellite) => satellite.id === "hispasat-30w")!;

const CITIES: ReadonlyArray<{ name: string; latitude: number; longitude: number }> = [
  { name: "A Coruña", latitude: 43.36, longitude: -8.41 },
  { name: "Albacete", latitude: 38.99, longitude: -1.86 },
  { name: "Alicante", latitude: 38.35, longitude: -0.48 },
  { name: "Almería", latitude: 36.84, longitude: -2.46 },
  { name: "Ávila", latitude: 40.66, longitude: -4.7 },
  { name: "Badajoz", latitude: 38.88, longitude: -6.97 },
  { name: "Barcelona", latitude: 41.39, longitude: 2.17 },
  { name: "Bilbao", latitude: 43.26, longitude: -2.93 },
  { name: "Burgos", latitude: 42.34, longitude: -3.7 },
  { name: "Cáceres", latitude: 39.47, longitude: -6.37 },
  { name: "Cádiz", latitude: 36.53, longitude: -6.29 },
  { name: "Castellón de la Plana", latitude: 39.99, longitude: -0.05 },
  { name: "Ceuta", latitude: 35.89, longitude: -5.32 },
  { name: "Ciudad Real", latitude: 38.99, longitude: -3.93 },
  { name: "Córdoba", latitude: 37.89, longitude: -4.78 },
  { name: "Cuenca", latitude: 40.07, longitude: -2.13 },
  { name: "Girona", latitude: 41.98, longitude: 2.82 },
  { name: "Granada", latitude: 37.18, longitude: -3.6 },
  { name: "Guadalajara", latitude: 40.63, longitude: -3.17 },
  { name: "Huelva", latitude: 37.26, longitude: -6.95 },
  { name: "Huesca", latitude: 42.14, longitude: -0.41 },
  { name: "Jaén", latitude: 37.77, longitude: -3.79 },
  { name: "Las Palmas de Gran Canaria", latitude: 28.12, longitude: -15.44 },
  { name: "León", latitude: 42.6, longitude: -5.57 },
  { name: "Lleida", latitude: 41.62, longitude: 0.62 },
  { name: "Logroño", latitude: 42.47, longitude: -2.45 },
  { name: "Lugo", latitude: 43.01, longitude: -7.56 },
  { name: "Madrid", latitude: 40.42, longitude: -3.7 },
  { name: "Málaga", latitude: 36.72, longitude: -4.42 },
  { name: "Melilla", latitude: 35.29, longitude: -2.94 },
  { name: "Murcia", latitude: 37.99, longitude: -1.13 },
  { name: "Ourense", latitude: 42.34, longitude: -7.86 },
  { name: "Oviedo", latitude: 43.36, longitude: -5.85 },
  { name: "Palencia", latitude: 42.01, longitude: -4.53 },
  { name: "Palma", latitude: 39.57, longitude: 2.65 },
  { name: "Pamplona", latitude: 42.81, longitude: -1.64 },
  { name: "Pontevedra", latitude: 42.43, longitude: -8.64 },
  { name: "Salamanca", latitude: 40.97, longitude: -5.66 },
  { name: "San Sebastián", latitude: 43.32, longitude: -1.98 },
  { name: "Santa Cruz de Tenerife", latitude: 28.46, longitude: -16.25 },
  { name: "Santander", latitude: 43.46, longitude: -3.8 },
  { name: "Segovia", latitude: 40.95, longitude: -4.12 },
  { name: "Sevilla", latitude: 37.39, longitude: -5.98 },
  { name: "Soria", latitude: 41.76, longitude: -2.46 },
  { name: "Tarragona", latitude: 41.12, longitude: 1.25 },
  { name: "Teruel", latitude: 40.34, longitude: -1.11 },
  { name: "Toledo", latitude: 39.86, longitude: -4.03 },
  { name: "Valencia", latitude: 39.47, longitude: -0.38 },
  { name: "Valladolid", latitude: 41.65, longitude: -4.72 },
  { name: "Vitoria-Gasteiz", latitude: 42.85, longitude: -2.67 },
  { name: "Zamora", latitude: 41.5, longitude: -5.75 },
  { name: "Zaragoza", latitude: 41.65, longitude: -0.89 },
];

const point = (city: (typeof CITIES)[number], satelliteLongitude: number) =>
  calculateDishPointing({ latitude: city.latitude, longitude: city.longitude, satelliteLongitude });

const rows = CITIES.map((city) => ({ ...city, astra: point(city, astra.longitude), hispasat: point(city, hispasat.longitude) }));
const deg = (value: number) => `${formatNumber(value, 1)}°`;
const lnb = (skew: number) => (Math.abs(skew) < 0.05 ? "0°" : `${formatNumber(Math.abs(skew), 0)}° ${skew > 0 ? "hor." : "antihor."}`);

const madrid = rows.find((row) => row.name === "Madrid")!;
const canarias = rows.find((row) => row.name === "Santa Cruz de Tenerife")!;

export const faqs: Faq[] = [
  {
    question: `¿Hacia dónde apunto la parabólica a ${astra.name} desde Madrid?`,
    answer: `Azimut ${deg(madrid.astra.azimuth)} (${compassPoint(madrid.astra.azimuth)}, desde el norte geográfico), elevación ${deg(madrid.astra.elevation)} y LNB girado ${lnb(madrid.astra.skew).replace("antihor.", "en sentido antihorario").replace("hor.", "en sentido horario")} mirando la antena por detrás.`,
  },
  {
    question: "¿Cambia mucho la orientación en Canarias?",
    answer: `Sí. Desde Santa Cruz de Tenerife, ${astra.name} queda a ${deg(canarias.astra.azimuth)} de azimut y ${deg(canarias.astra.elevation)} de elevación, con el LNB girado ${formatNumber(Math.abs(canarias.astra.skew), 0)}°, mucho más que en la península. Que la señal llegue con nivel suficiente depende de la huella de cobertura del satélite, que esta tabla no calcula.`,
  },
  {
    question: "¿El azimut de la tabla es el de la brújula?",
    answer:
      "No exactamente: la tabla da el azimut geográfico. La brújula marca el norte magnético; la diferencia es la declinación magnética del lugar, que publica el Instituto Geográfico Nacional. La calculadora te da el azimut de brújula si escribes la declinación.",
  },
];

export function Content() {
  return (
    <>
      <h2>Cómo leer la tabla</h2>
      <ul>
        <li>
          <strong>Azimut</strong>: rumbo desde el norte geográfico, en el sentido de las agujas del reloj (180° es el sur).
        </li>
        <li>
          <strong>Elevación</strong>: grados sobre el horizonte. En una antena offset se lee en la escala del soporte, no con
          un inclinómetro sobre el plato.
        </li>
        <li>
          <strong>LNB</strong>: cuánto se gira el conversor, mirando la antena por detrás (hacia el satélite): «hor.» en
          sentido horario y «antihor.» en sentido antihorario. Después se afina con el medidor.
        </li>
      </ul>

      <h2>
        {astra.name} e {hispasat.name} por capitales de provincia
      </h2>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col" rowSpan={2}>
                Ciudad
              </th>
              <th scope="colgroup" colSpan={3}>
                {astra.name}
              </th>
              <th scope="colgroup" colSpan={3}>
                {hispasat.name}
              </th>
            </tr>
            <tr>
              <th scope="col" className="num">
                Azimut
              </th>
              <th scope="col" className="num">
                Elevación
              </th>
              <th scope="col" className="num">
                LNB
              </th>
              <th scope="col" className="num">
                Azimut
              </th>
              <th scope="col" className="num">
                Elevación
              </th>
              <th scope="col" className="num">
                LNB
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td className="num">{deg(row.astra.azimuth)}</td>
                <td className="num">{deg(row.astra.elevation)}</td>
                <td className="num">{lnb(row.astra.skew)}</td>
                <td className="num">{deg(row.hispasat.azimuth)}</td>
                <td className="num">{deg(row.hispasat.elevation)}</td>
                <td className="num">{lnb(row.hispasat.skew)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Las coordenadas son las del centro de cada ciudad. Dentro de una misma provincia los ángulos cambian poco, pero si
        quieres el valor exacto de la obra, la{" "}
        <Link href="/ict/orientacion-parabolica">calculadora de orientación de parabólicas</Link> lo saca con tu ubicación o
        con unas coordenadas, para estos y otros satélites (Hot Bird, Astra 28,2° E...), y te da el azimut de brújula.
      </p>
    </>
  );
}
