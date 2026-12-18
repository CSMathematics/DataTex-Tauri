import { invoke } from "@tauri-apps/api/core";
import i18n from "../i18n";
import { useTabsStore } from "../stores/useTabsStore";
import { useDatabaseStore } from "../stores/databaseStore";

type Move = { from: string; to: string };

/** Return true when the linked-file workflow handled or cancelled the move. */
export async function moveLinkedSource(from: string, to: string): Promise<boolean> {
  if (!/\.tex$/i.test(from)) return false;
  const expected = await invoke<Move[]>("plan_solution_move_cmd", { from, to });
  if (!expected.length) return false;
  const { message } = await import("@tauri-apps/plugin-dialog");
  const buttons = {
    yes: i18n.t("solution.moveAll"), no: i18n.t("solution.moveSource"), cancel: i18n.t("common.cancel"),
  };
  const preview = expected.map((pair) => `${pair.from}\n→ ${pair.to}`).join("\n\n");
  const answer = await message(`${i18n.t("solution.movePrompt")}\n\n${preview}`, {
    title: i18n.t("solution.manage"), buttons,
  });
  if (answer !== buttons.yes && answer !== buttons.no) return true;
  const together = answer === buttons.yes;
  await invoke("move_solution_source_cmd", { from, to, expected, together });
  useDatabaseStore.setState((state) => ({ solutionRevision: state.solutionRevision + 1 }));
  for (const pair of [{ from, to }, ...(together ? expected : [])]) {
    useTabsStore.getState().renameTab(pair.from, pair.to, pair.to.split(/[\\/]/).pop()!);
  }
  await useDatabaseStore.getState().fetchResourcesForLoadedCollections();
  return true;
}
