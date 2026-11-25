import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useResultView } from "./useResultView";

describe("useResultView", () => {
  it("initializes results arriving after an empty render without repopulating a cleared view", () => {
    const { result, rerender } = renderHook(({ ids }) => useResultView(ids), { initialProps: { ids: [] as string[] } });
    rerender({ ids: ["first", "second"] });
    expect(result.current.state.displayedResultIds).toEqual(["first"]);
    act(() => result.current.setPrimary("second"));
    expect(result.current.state.displayedResultIds).toEqual(["first"]);
    act(() => result.current.clear());
    rerender({ ids: ["first", "second", "third"] });
    expect(result.current.state.primaryResultId).toBeNull();
    expect(result.current.state.displayedResultIds).toEqual([]);
  });
  it("keeps comparison visibility independent of the primary result and clears both", () => {
    const { result } = renderHook(() => useResultView(["first", "second"]));
    act(() => result.current.setPrimary("second"));
    expect(result.current.state.primaryResultId).toBe("second");
    expect(result.current.state.displayedResultIds).toEqual(["first"]);
    act(() => result.current.show("second"));
    expect(result.current.state.compareMode).toBe(true);
    act(() => result.current.clear());
    expect(result.current.state).toEqual({ primaryResultId: null, displayedResultIds: [], compareMode: false });
  });

  it("drops unavailable results from display and falls back when the primary disappears", () => {
    const { result, rerender } = renderHook(({ ids }) => useResultView(ids), { initialProps: { ids: ["first", "second"] } });
    act(() => result.current.show("second"));
    rerender({ ids: ["second"] });
    expect(result.current.state).toEqual({ primaryResultId: "second", displayedResultIds: ["second"], compareMode: false });
  });
});
