import { create } from "zustand";

export interface ToolApprovalDetail {
  label: string;
  value: string;
}

export interface ToolApprovalDiff {
  path: string;
  before: string;
  after: string;
  isNew?: boolean;
}

export interface PendingToolApproval {
  id: string;
  tool: string;
  title: string;
  summary: string;
  details?: ToolApprovalDetail[];
  diff?: ToolApprovalDiff;
}

interface ApprovalState {
  pending: PendingToolApproval | null;
  requestApproval: (request: Omit<PendingToolApproval, "id">) => Promise<boolean>;
  approve: () => void;
  reject: () => void;
  cancelAll: () => void;
}

interface QueuedApproval {
  request: PendingToolApproval;
  resolve: (approved: boolean) => void;
}

const queue: QueuedApproval[] = [];
const resolvers = new Map<string, (approved: boolean) => void>();
let approvalSequence = 0;

function nextApprovalId(): string {
  approvalSequence += 1;
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${approvalSequence}`;
  return `approval-${random}`;
}

function showNextApproval(
  set: (partial: { pending: PendingToolApproval | null }) => void,
): void {
  const next = queue.shift();
  if (!next) {
    set({ pending: null });
    return;
  }
  resolvers.set(next.request.id, next.resolve);
  set({ pending: next.request });
}

function finishApproval(
  approved: boolean,
  get: () => ApprovalState,
  set: (partial: { pending: PendingToolApproval | null }) => void,
): void {
  const pending = get().pending;
  if (!pending) return;
  const resolve = resolvers.get(pending.id);
  resolvers.delete(pending.id);
  set({ pending: null });
  resolve?.(approved);
  showNextApproval(set);
}

export const useAIApprovalStore = create<ApprovalState>((set, get) => ({
  pending: null,
  requestApproval: (input) =>
    new Promise<boolean>((resolve) => {
      const request: PendingToolApproval = {
        ...input,
        id: nextApprovalId(),
      };
      if (get().pending) {
        queue.push({ request, resolve });
        return;
      }
      resolvers.set(request.id, resolve);
      set({ pending: request });
    }),
  approve: () => finishApproval(true, get, set),
  reject: () => finishApproval(false, get, set),
  cancelAll: () => {
    const pending = get().pending;
    if (pending) {
      const resolve = resolvers.get(pending.id);
      resolvers.delete(pending.id);
      resolve?.(false);
    }
    while (queue.length > 0) {
      const item = queue.shift();
      item?.resolve(false);
    }
    set({ pending: null });
  },
}));
