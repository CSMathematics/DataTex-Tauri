import type { PointerEventHandler, ReactNode } from "react";
import { ResizerHandle } from "../ui/ResizerHandle";

interface EditorDatabaseLayoutProps {
  parked?: boolean;
  position: "left" | "bottom";
  database: ReactNode;
  onResizeWidth: PointerEventHandler<HTMLElement>;
  onResizeHeight: PointerEventHandler<HTMLElement>;
  children: ReactNode;
}

/**
 * Keep the editor at the same React and DOM index. Even a keyed reorder can
 * replay effect cleanup in StrictMode and dispose the live Monaco instance.
 */
export function EditorDatabaseLayout({
  position, database, onResizeWidth, onResizeHeight, children, parked = false,
}: EditorDatabaseLayoutProps) {
  const left = Boolean(database) && position === "left";
  const prefix = left ? "database-left" : "database-bottom";
  return (
    <div className={`${prefix}-layout`} inert={parked}
      style={parked ? { position: "absolute", inset: 0, visibility: "hidden" } : undefined}>
      <div className={`${prefix}-editor`}>
        <div className={`${prefix}-editor__content`}>{children}</div>
      </div>
      {database && (
        <>
          <ResizerHandle
            onPointerDown={left ? onResizeWidth : onResizeHeight}
            orientation={left ? "vertical" : "horizontal"}
          />
          <div className={`${prefix}-panel`}>
            <div className={`${prefix}-panel__content`}>{database}</div>
          </div>
        </>
      )}
    </div>
  );
}
