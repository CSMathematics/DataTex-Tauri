import {
  IconBook2,
  IconFileFunction,
  IconFileSettings,
  IconFileText,
  IconFileTypePdf,
  IconMarkdown,
  IconPackage,
  IconPhoto,
  IconSparkles,
  IconTable,
  IconTex,
} from "@tabler/icons-react";

interface AttachmentIconProps {
  attachmentKind: "resource" | "skill";
  resourceKind?: string;
  path?: string;
  size?: number;
}

export function attachmentToneColor(
  attachmentKind: "resource" | "skill",
  resourceKind?: string,
  path?: string,
): string {
  if (attachmentKind === "skill") {
    return "var(--mantine-color-teal-6, #0ca678)";
  }
  const extension = (path ?? "").split(".").pop()?.toLowerCase() ?? "";
  const kind = (resourceKind ?? "").toLowerCase();
  if (kind === "bibliography" || extension === "bib") {
    return "var(--mantine-color-orange-6, #f76707)";
  }
  if (
    kind === "table" ||
    ["csv", "xls", "xlsx", "tsv"].includes(extension)
  ) {
    return "var(--mantine-color-cyan-6, #1098ad)";
  }
  if (
    kind === "figure" ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg", "pdf"].includes(extension)
  ) {
    return "var(--mantine-color-pink-6, #e64980)";
  }
  if (
    kind === "package" ||
    kind === "class" ||
    ["sty", "cls", "dtx", "ins"].includes(extension)
  ) {
    return "var(--mantine-color-grape-6, #be4bdb)";
  }
  if (kind === "preamble") {
    return "var(--mantine-color-teal-6, #0ca678)";
  }
  if (kind === "command") {
    return "var(--mantine-color-indigo-6, #4c6ef5)";
  }
  if (kind === "document" || ["tex", "latex", "ltx"].includes(extension)) {
    return "var(--mantine-color-blue-6, #228be6)";
  }
  if (["md", "markdown", "txt"].includes(extension)) {
    return "var(--mantine-color-green-6, #2f9e44)";
  }
  return "var(--mantine-color-gray-6, #868e96)";
}

export function AttachmentIcon({
  attachmentKind,
  resourceKind,
  path,
  size = 12,
}: AttachmentIconProps) {
  if (attachmentKind === "skill") {
    return <IconSparkles size={size} aria-hidden="true" />;
  }
  const extension = (path ?? "").split(".").pop()?.toLowerCase() ?? "";
  const kind = (resourceKind ?? "").toLowerCase();
  if (kind === "bibliography" || extension === "bib") {
    return <IconBook2 size={size} aria-hidden="true" />;
  }
  if (
    kind === "table" ||
    ["csv", "xls", "xlsx", "tsv"].includes(extension)
  ) {
    return <IconTable size={size} aria-hidden="true" />;
  }
  if (extension === "pdf") {
    return <IconFileTypePdf size={size} aria-hidden="true" />;
  }
  if (
    kind === "figure" ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extension)
  ) {
    return <IconPhoto size={size} aria-hidden="true" />;
  }
  if (
    kind === "package" ||
    kind === "class" ||
    ["sty", "cls", "dtx", "ins"].includes(extension)
  ) {
    return <IconPackage size={size} aria-hidden="true" />;
  }
  if (kind === "preamble") {
    return <IconFileSettings size={size} aria-hidden="true" />;
  }
  if (kind === "command") {
    return <IconFileFunction size={size} aria-hidden="true" />;
  }
  if (kind === "document" || ["tex", "latex", "ltx"].includes(extension)) {
    return <IconTex size={size} aria-hidden="true" />;
  }
  if (extension === "md" || extension === "markdown") {
    return <IconMarkdown size={size} aria-hidden="true" />;
  }
  return <IconFileText size={size} aria-hidden="true" />;
}

export function commandToneColor(type: "builtin" | "command"): string {
  return type === "builtin"
    ? "var(--mantine-color-grape-6, #be4bdb)"
    : "var(--mantine-color-indigo-6, #4c6ef5)";
}
