import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Resource } from "../../stores/databaseStore";
import { solutionColumns, solutionInfo, type SolutionLink } from "./solutionLinks";
import { SolutionRelations } from "./SolutionRelations";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

const source: Resource = {
  id: "q", path: "C:\\math\\lemma.tex", kind: "file", collection: "math",
  metadata: { fileTypeId: "lemma" },
};
const draft: SolutionLink = {
  id: "1", number: 1, sourcePath: source.path, path: "C:\\math\\one.tex",
  title: "First", method: "Induction", kind: "proof", archived: false,
  finalized: false, preferred: false,
};
const final = { ...draft, id: "2", number: 2, path: "two.tex", title: "Second", finalized: true, preferred: true };
const archived = { ...final, id: "3", number: 3, path: "old.tex", title: "Old", archived: true };
const linked = { ...source, solutionLinks: [archived, draft, final] };

it("counts active proofs only, preserving manual status for unmanaged sources", () => {
  expect(solutionColumns(source)).toMatchObject({ solutionState: "incomplete", solutionCount: 0, draftCount: 0 });
  expect(solutionColumns({ ...source, metadata: { ...source.metadata, solvedProoved: true } }))
    .toMatchObject({ solutionState: "complete", solutionCount: 0 });
  expect(solutionColumns({ ...source, solutionLinks: [archived, draft] }))
    .toMatchObject({ solutionState: "inProgress", solutionCount: 0, draftCount: 1, solvedProoved: false });
  expect(solutionInfo(linked)).toMatchObject({ active: [draft, final], preferred: final });
  expect(solutionColumns(linked)).toMatchObject({ solutionState: "complete", solutionCount: 1, draftCount: 1 });
  expect(solutionColumns({ ...linked, path: archived.path })).toEqual({
    solutionState: "archived", solutionSource: "lemma.tex", solutionMethod: "Induction",
  });
  expect(source.metadata).toEqual({ fileTypeId: "lemma" });
});

it("navigates to the preferred, selected or archived proof and back to the owner", () => {
  const onOpen = vi.fn();
  const panel = (resource: Resource) => <MantineProvider>
    <SolutionRelations resource={resource} onOpen={onOpen} activeId={draft.id} />
  </MantineProvider>;
  const view = render(panel(linked));
  expect(screen.getByTitle(draft.path)).toHaveAttribute("aria-current", "true");
  fireEvent.click(screen.getByText("solution.manage"));
  fireEvent.click(screen.getByTitle(draft.path));
  fireEvent.click(screen.getByTitle(archived.path));
  view.rerender(panel({ ...linked, path: draft.path }));
  fireEvent.click(screen.getByText("lemma.tex"));
  expect(onOpen.mock.calls).toEqual([final, draft, archived, draft].map(({ id }) => [source.path, id]));
});
