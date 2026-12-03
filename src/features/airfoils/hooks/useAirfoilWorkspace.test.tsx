import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JobProvider } from "../../../shared/jobs/JobProvider";
import type { AirfoilAnalysisRun } from "../model/types";
import type { AirfoilWorkspaceData } from "../model/workspace";
import { useAirfoilWorkspace } from "./useAirfoilWorkspace";

describe("useAirfoilWorkspace result selection", () => {
  it("changes the primary result without changing the comparison selection", () => {
    const runs: AirfoilAnalysisRun[] = ["first", "second"].map((id) => ({ id, name: id, airfoilIds: [], polarIds: [], createdAt: "2026-10-24T00:00:00Z", reynolds: 300000, mach: 0, alphaStart: 0, alphaEnd: 4, alphaStep: 1, status: "complete" }));
    const data: AirfoilWorkspaceData = {
      designName: "test", airfoils: [], polars: [], analysisRuns: runs,
      airfoilRepository: { list: async () => [], get: async () => null, save: async (item) => item, remove: async () => undefined },
      getAirfoilReferences: () => [], saveAnalysis: () => undefined, updateAnalysisRun: () => undefined, removeAnalysisRun: () => undefined,
    };
    const { result } = renderHook(() => useAirfoilWorkspace(data), { wrapper: JobProvider });
    act(() => result.current.selection.displayedRuns.setPrimary("second"));
    expect(result.current.selection.displayedRuns.state.primaryResultId).toBe("second");
    expect(result.current.selection.displayedRuns.state.displayedResultIds).toEqual(["first"]);
  });
});
