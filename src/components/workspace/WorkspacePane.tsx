import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface WorkspacePaneProps {
  target: HTMLElement | null;
  /** Monaco needs a measurable container even before the first file opens. */
  prewarm?: boolean;
  children: ReactNode;
}

/**
 * React owns the contents of a single, stable portal. Only its container
 * changes parent: using the slot itself as the portal target would remount
 * Monaco/PDFium every time the layout replaces a slot.
 */
export function WorkspacePane({ target, prewarm = false, children }: WorkspacePaneProps) {
  const park = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.style.cssText = "width:100%;height:100%;position:relative";
    return node;
  });
  const [initialized, setInitialized] = useState(false);

  useLayoutEffect(() => {
    const parent = target ?? park.current;
    if (parent === host.parentElement) return;
    const focused = document.activeElement;
    const hadFocus = focused instanceof HTMLElement && host.contains(focused);
    if (!target && hadFocus) focused.blur();
    if (parent) {
      parent.appendChild(host);
      if (target && hadFocus) focused.focus({ preventScroll: true });
      setInitialized(true);
    } else {
      host.remove();
    }
  }, [host, target, prewarm]);

  useLayoutEffect(() => () => host.remove(), [host]);

  return (
    <>
      {prewarm && (
        <div
          ref={park}
          inert
          style={{
            position: "absolute",
            left: -10000,
            top: 0,
            width: 800,
            height: 600,
            visibility: "hidden",
            pointerEvents: "none",
          }}
        />
      )}
      {initialized && createPortal(children, host)}
    </>
  );
}
