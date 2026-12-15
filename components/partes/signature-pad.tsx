"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";

// Recuadro para firmar con el dedo (o el ratón). Siempre en blanco con tinta
// oscura, como un papel, también con el tema oscuro: así la firma sale igual
// en el PDF. Devuelve la firma como PNG en «data:image/png;base64,...».

const WIDTH = 600;
const HEIGHT = 220;

interface SignaturePadProps {
  /** Se llama con la imagen al terminar cada trazo, o `null` si se borra. */
  onChange: (image: string | null) => void;
}

export function SignaturePad({ onChange }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * WIDTH, y: ((event.clientY - box.top) / box.height) * HEIGHT };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    context.strokeStyle = "#111827";
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  };

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const at = point(event);
    last.current = at;
    // Un toque sin mover deja un punto
    stroke(at, { x: at.x + 0.1, y: at.y + 0.1 });
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const at = point(event);
    stroke(last.current, at);
    last.current = at;
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    setEmpty(false);
    const canvas = canvasRef.current;
    if (canvas) onChange(canvas.toDataURL("image/png"));
  };

  const clear = () => {
    const context = canvasRef.current?.getContext("2d");
    if (context) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, WIDTH, HEIGHT);
    }
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className="grid gap-2">
      <div className="relative overflow-hidden rounded-control border-[1.5px] border-input bg-white">
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          aria-label="Recuadro para la firma del cliente"
          className="block aspect-[600/220] w-full cursor-crosshair touch-none"
        />
        {empty ? (
          <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-gray-500">
            Firme aquí con el dedo
          </span>
        ) : null}
        <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-10 border-b border-dashed border-gray-300" />
      </div>
      <Button variant="ghost" size="compact" onClick={clear} disabled={empty} className="justify-self-start">
        <Eraser aria-hidden />
        Borrar la firma
      </Button>
    </div>
  );
}
