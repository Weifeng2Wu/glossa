"use client";

import { type PointerEvent, useRef, useState } from "react";
import { type CaptureRect, captureRect } from "../lib/pdf-capture";

type Props = {
  page: number;
  /** Called with the dragged region in CSS pixels of the page. */
  onCapture: (page: number, rect: CaptureRect, element: HTMLElement) => void;
};

/**
 * A crosshair layer over a page that turns a drag into a region capture. It is pointer-only;
 * the toolbar toggle that shows it is the accessible control.
 */
export function PdfRegionCapture({ page, onCapture }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<CaptureRect | null>(null);

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const bounds = (element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return { width: box.width, height: box.height };
  };

  return (
    <div
      className="absolute inset-0 z-20 cursor-crosshair touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = point(event);
        setRect(null);
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        setRect(captureRect(start.current, point(event), bounds(event.currentTarget)));
      }}
      onPointerUp={(event) => {
        const from = start.current;
        start.current = null;
        setRect(null);
        if (!from) return;
        const region = captureRect(from, point(event), bounds(event.currentTarget));
        const pageElement = event.currentTarget.parentElement;
        if (region && pageElement) onCapture(page, region, pageElement);
      }}
      onPointerCancel={() => {
        start.current = null;
        setRect(null);
      }}
    >
      {rect && (
        <div
          className="pointer-events-none absolute border border-accent bg-accent/10"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        />
      )}
    </div>
  );
}
