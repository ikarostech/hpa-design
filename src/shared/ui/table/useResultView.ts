import { useState } from "react";
import type { ResultViewController, ResultViewState } from "../../model";

export function useResultView(ids: readonly string[], initialPrimaryId = ids[0] ?? null): ResultViewController<string> {
  const [selection, setSelection] = useState<ResultViewState<string> | null>(null);
  const state = selection ?? { displayedResultIds: initialPrimaryId ? [initialPrimaryId] : [], primaryResultId: initialPrimaryId, compareMode: false };
  const update = (change: (current: ResultViewState<string>) => ResultViewState<string>) => setSelection((current) => change(current ?? state));
  const displayedResultIds = state.displayedResultIds.filter((id) => ids.includes(id));
  const primaryResultId = state.primaryResultId === null ? null : ids.includes(state.primaryResultId) ? state.primaryResultId : ids[0] ?? null;
  return {
    state: { displayedResultIds, primaryResultId, compareMode: displayedResultIds.length > 1 },
    show: (id) => update((current) => ({ ...current, displayedResultIds: current.displayedResultIds.includes(id) ? current.displayedResultIds : [...current.displayedResultIds, id] })),
    hide: (id) => update((current) => ({ ...current, displayedResultIds: current.displayedResultIds.filter((item) => item !== id) })),
    setPrimary: (id) => update((current) => ({ ...current, primaryResultId: id })),
    clear: () => setSelection({ displayedResultIds: [], primaryResultId: null, compareMode: false }),
  };
}
