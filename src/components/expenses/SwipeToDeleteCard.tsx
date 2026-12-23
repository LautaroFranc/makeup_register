"use client";

import React, { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

interface SwipeToDeleteCardProps {
  children: React.ReactNode;
  onDelete: () => void;
  disabled?: boolean;
  deleteLabel?: string;
  className?: string;
}

const TRIGGER_THRESHOLD = 105;

/**
 * Wraps a card so mobile touch users can slide/swipe right to delete it.
 * Leaves desktop clicks and vertical scrolling unaffected.
 */
export function SwipeToDeleteCard({
  children,
  onDelete,
  disabled = false,
  deleteLabel = "Soltar para eliminar",
  className = "",
}: SwipeToDeleteCardProps) {
  const [offsetX, setOffsetX] = useState(0);
  const [swiping, setSwiping] = useState(false);

  const startRef = useRef<{
    x: number;
    y: number;
    locked: boolean | null;
  } | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (disabled || e.touches.length !== 1) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return;
    }
    const touch = e.touches[0];
    startRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      locked: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!startRef.current || disabled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - startRef.current.x;
    const dy = touch.clientY - startRef.current.y;

    if (startRef.current.locked === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      // Solo activamos swipe horizontal hacia la derecha si supera al desplazamiento vertical
      if (dx > 0 && dx > Math.abs(dy) * 1.25) {
        startRef.current.locked = true;
        setSwiping(true);
      } else {
        startRef.current.locked = false;
        return;
      }
    }

    if (startRef.current.locked) {
      const clamped = Math.max(0, Math.min(dx, 175));
      setOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (!startRef.current) return;
    const shouldDelete =
      !disabled && startRef.current.locked && offsetX >= TRIGGER_THRESHOLD;
    startRef.current = null;
    setSwiping(false);
    setOffsetX(0);
    if (shouldDelete) {
      onDelete();
    }
  };

  const readyToDelete = offsetX >= TRIGGER_THRESHOLD;

  return (
    <div className="relative overflow-hidden rounded-lg">
      {/* Fondo rojo revelado al deslizar hacia la derecha */}
      <div
        className={`absolute inset-0 flex items-center justify-start pl-4 transition-colors ${
          readyToDelete ? "bg-red-600 text-white" : "bg-red-100 text-red-700"
        }`}
        aria-hidden={!swiping}
      >
        <div className="flex items-center gap-2 text-xs font-bold">
          <Trash2 className="h-4 w-4 shrink-0" />
          <span>{readyToDelete ? deleteLabel : "Deslizá → para eliminar"}</span>
        </div>
      </div>

      {/* Tarjeta principal deslizable */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: offsetX > 0 ? `translateX(${offsetX}px)` : undefined,
        }}
        className={`relative z-10 ${
          swiping ? "" : "transition-transform duration-200 ease-out"
        } ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
