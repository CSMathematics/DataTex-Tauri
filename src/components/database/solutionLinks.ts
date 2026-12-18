import type { Resource } from "../../stores/databaseStore";
import type { SolutionFile } from "../workspace/useSolutionLibrary";

// Lightweight references only. The editor loads TeX on entering solution mode.
export interface SolutionLink {
  id: string;
  sourcePath: string;
  path: string;
  kind: "solution" | "proof";
  number: number;
  title: string;
  method?: string | null;
  finalized: boolean;
  preferred: boolean;
  archived: boolean;
}

export type OpenSolution = (sourcePath: string, id?: string) => void;

export function solutionLinks(sourcePath: string, files: SolutionFile[]): SolutionLink[] {
  return files.flatMap((file) => file.path ? [{
    sourcePath, path: file.path, id: file.id, kind: file.kind, number: file.number,
    title: file.title, method: file.metadata?.solutionMethod,
    finalized: file.finalized, preferred: !!file.preferred, archived: file.archived,
  }] : []);
}

export function solutionInfo(resource: Resource) {
  const links = resource.solutionLinks ?? [];
  const answer = links.find((link) => link.path === resource.path);
  const owned = links.filter((link) => link.sourcePath === resource.path);
  const active = owned.filter((link) => !link.archived);
  const final = active.filter((link) => link.finalized);
  const preferred = final.find((link) => link.preferred);
  return { answer, owned, active, final, preferred };
}

export function solutionStatus(link: SolutionLink) {
  return link.archived ? "archived" : link.finalized ? "final" : "draft";
}

export function solutionColumns(resource: Resource) {
  if (resource.kind !== "file") return {};
  const { answer, owned, active, final } = solutionInfo(resource);
  if (answer) return {
    solutionState: solutionStatus(answer), solutionMethod: answer.method,
    solutionSource: answer.sourcePath.split(/[/\\]/).pop(),
  };
  if (!owned.length && !["exercise", "theorem", "lemma", "proposition"].includes(resource.metadata?.fileTypeId)) {
    return {};
  }
  const solved = owned.length ? final.length > 0 : !!resource.metadata?.solvedProoved;
  return {
    solvedProoved: solved, solutionCount: final.length, draftCount: active.length - final.length,
    solutionState: solved ? "complete" : active.length ? "inProgress" : "incomplete",
  };
}
