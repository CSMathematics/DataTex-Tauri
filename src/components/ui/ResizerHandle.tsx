import { useLayoutEffect, useRef } from "react";
import type React from "react";
import { Box } from "@mantine/core";

type ResizeKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End";

interface ResizerHandleProps {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  orientation?: "vertical" | "horizontal";
  label?: string;
  controls?: string;
  value?: number;
  min?: number;
  max?: number;
  getKeyboardRange?: (handle: HTMLElement) => {
    value: number;
    min: number;
    max: number;
  } | null;
  onKeyboardResize?: (
    key: ResizeKey,
    shiftKey: boolean,
    handle: HTMLElement,
  ) => number | void;
}

export const ResizerHandle: React.FC<ResizerHandleProps> = ({
  onPointerDown,
  orientation = "vertical",
  label,
  controls,
  value,
  min,
  max,
  getKeyboardRange,
  onKeyboardResize,
}) => {
  const handleRef = useRef<HTMLDivElement>(null);

  const syncKeyboardRange = (element: HTMLElement) => {
    const range = getKeyboardRange?.(element);
    if (!range) return;
    element.setAttribute("aria-valuenow", String(Math.round(range.value)));
    element.setAttribute("aria-valuemin", String(Math.round(range.min)));
    element.setAttribute("aria-valuemax", String(Math.round(range.max)));
  };

  useLayoutEffect(() => {
    if (onKeyboardResize && getKeyboardRange && handleRef.current) {
      syncKeyboardRange(handleRef.current);
    }
  }, [getKeyboardRange, onKeyboardResize]);

  const updateValueFromPointer = (event: React.PointerEvent<HTMLElement>) => {
    const panel = event.currentTarget.previousElementSibling;
    if (panel instanceof HTMLElement) {
      event.currentTarget.setAttribute(
        "aria-valuenow",
        String(
          Math.round(
            orientation === "vertical"
              ? panel.getBoundingClientRect().width
              : panel.getBoundingClientRect().height,
          ),
        ),
      );
      syncKeyboardRange(event.currentTarget);
    }
  };

  return (
    <Box
      ref={handleRef}
      className={`resize-handle resize-handle--${orientation}`}
      onPointerDown={onPointerDown}
      onPointerMove={onKeyboardResize ? updateValueFromPointer : undefined}
      onPointerUp={onKeyboardResize ? updateValueFromPointer : undefined}
      onFocus={
        onKeyboardResize && getKeyboardRange
          ? (event: React.FocusEvent<HTMLElement>) =>
              syncKeyboardRange(event.currentTarget)
          : undefined
      }
      onKeyDown={
        onKeyboardResize
          ? (event: React.KeyboardEvent<HTMLElement>) => {
              const supportedKeys: readonly ResizeKey[] =
                orientation === "vertical"
                  ? ["ArrowLeft", "ArrowRight", "Home", "End"]
                  : ["ArrowUp", "ArrowDown", "Home", "End"];
              if (!(supportedKeys as readonly string[]).includes(event.key)) {
                return;
              }
              event.preventDefault();
              const nextValue = onKeyboardResize(
                event.key as ResizeKey,
                event.shiftKey,
                event.currentTarget,
              );
              if (typeof nextValue === "number") {
                event.currentTarget.setAttribute(
                  "aria-valuenow",
                  String(Math.round(nextValue)),
                );
                syncKeyboardRange(event.currentTarget);
              }
            }
          : undefined
      }
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation={orientation}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={onKeyboardResize ? 0 : undefined}
    />
  );
};
