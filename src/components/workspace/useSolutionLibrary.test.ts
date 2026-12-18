import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { recoveryKey, selectedKey } from "../../services/solutionRecovery";
import type { AppTab } from "../../stores/useTabsStore";
import { useSolutionLibrary, type SolutionFile } from "./useSolutionLibrary";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../stores/databaseStore", () => ({ useDatabaseStore: { setState: vi.fn() } }));

const source = "/math/question.tex";
const tabs: AppTab[] = [{ id: source, type: "editor", title: "question.tex" }];
const mount = () => renderHook(() => useSolutionLibrary(source, true, tabs, vi.fn()));
const first: SolutionFile = {
  id: "one", path: "/math/one.tex", title: "First", content: "A", number: 1,
  kind: "solution", archived: false, finalized: true,
};
const second = { ...first, id: "two", path: "/math/two.tex", number: 2, preferred: true };

afterEach(() => {
  cleanup();
  invoke.mockReset();
  localStorage.clear();
});

it("uses the preferred answer as fallback, preserving explicit selection during organization and restart", async () => {
  invoke.mockResolvedValue({ items: [first, second], defaultKind: "solution" });
  const { result, unmount } = mount();
  await waitFor(() => expect(result.current.current?.id).toBe("two"));
  act(() => result.current.choose("one"));
  invoke.mockResolvedValue({ items: [second, first], defaultKind: "solution" });
  await act(async () => { await result.current.change({ type: "move", up: true }, "two"); });
  expect(result.current.current?.id).toBe("one");
  expect(result.current.items[0].number).toBe(2);
  unmount();
  const restart = mount();
  await waitFor(() => expect(restart.result.current.current?.id).toBe("one"));
  restart.unmount();
  invoke.mockResolvedValue({ items: [second], defaultKind: "solution" });
  const fallback = mount();
  await waitFor(() => expect(fallback.result.current.current?.id).toBe("two"));
});

it("keeps local proof edits across linking and failed first save, clearing them only on successful registration", async () => {
  const defaults = { fieldId: "algebra", customTags: ["Source"], buildCommand: "xelatex" };
  const catalog = { items: [], defaultKind: "proof", defaults };
  localStorage.setItem(recoveryKey(source), "unsaved");
  invoke.mockResolvedValueOnce(catalog);
  const { result } = mount();
  await waitFor(() => expect(result.current.current?.kind).toBe("proof"));
  const draft = result.current.current!;
  expect(draft.metadata).toEqual({ ...defaults, customTags: [] });
  invoke.mockImplementationOnce(async (_, { id }) => ({
    ...catalog, items: [{ ...first, id, linked: true, finalized: false }],
  }));
  await act(async () => { await result.current.link("proof", "Existing", first.path!); });
  expect(result.current.current?.linked).toBe(true);
  act(() => result.current.choose(draft.id));
  const details = { title: "Proof", metadata: { ...defaults, solutionMethod: "Induction" } };
  invoke.mockRejectedValueOnce("SOLUTION_CONFLICT");
  await act(async () => { expect(await result.current.save("unsaved", "", false, details)).toBe(false); });
  expect(localStorage.getItem(recoveryKey(source))).toBe("unsaved");
  invoke.mockResolvedValueOnce({ ...catalog, items: [{ ...draft, ...details, path: "/math/proof.tex" }] });
  await act(async () => { expect(await result.current.save("unsaved", "", false, details)).toBe(true); });
  expect(invoke).toHaveBeenLastCalledWith("change_solution_cmd", {
    sourcePath: source, id: draft.id, action: { ...details, type: "create", kind: "proof", finalized: false, content: "unsaved" },
  });
  expect(localStorage.getItem(recoveryKey(source))).toBeNull();
  expect(localStorage.getItem(selectedKey(source))).toBe(draft.id);
});
