import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AircraftGeometry } from "../../aircraft/model/types";
import type { CarbonMaterial, StructuralDesign } from "../../structures/model/types";
import type { AirfoilPolar } from "../../airfoils/model/types";
import { AeroelasticAnalysisPanel } from "./AeroelasticAnalysisPanel";
import { executeStaticAeroelasticAnalysis } from "../services/staticAeroelasticSolver";
import { JobProvider } from "../../../shared/jobs/JobProvider";
import { JobStatusButton } from "../../../shared/jobs/JobStatusButton";
import type { ReactNode } from "react";

function render(ui: ReactNode) { return rtlRender(<JobProvider>{ui}</JobProvider>); }

const aircraft: AircraftGeometry = {
  id: "wing", span: 2, rootChord: 0.8, tipChord: 0.6, taperRatio: 0.75, twist: 0, dihedral: 0, sweep: 0, incidence: 0, wingArea: 1.4, aspectRatio: 2.857, mac: 0.705, staticMargin: 0,
  sections: [
    { id: "root", yPosition: 0, chord: 0.8, xOffset: 0, twist: 0, dihedral: 0, airfoilId: "af", chordwisePanels: 2, spanwisePanels: 3, chordwiseDistribution: "uniform", spanwiseDistribution: "uniform" },
    { id: "tip", yPosition: 1, chord: 0.6, xOffset: 0, twist: 0, dihedral: 0, airfoilId: "af", chordwisePanels: 2, spanwisePanels: 3, chordwiseDistribution: "uniform", spanwiseDistribution: "uniform" },
  ],
};
const material: CarbonMaterial = { id: "carbon", name: "Carbon", e1: 140e9, e2: 9e9, g12: 5e9, nu12: 0.3, tensileStrength1: 1500e6, compressiveStrength1: 800e6, tensileStrength2: 50e6, compressiveStrength2: 150e6, shearStrength12: 80e6, density: 1550, plyThickness: 0.0002, reductionFactor: 0.8 };
const design: StructuralDesign = { id: "spar", name: "Main spar", sections: [{ id: "tube", length: 1, outerDiameter: 0.1, plies: [{ id: "p0", materialId: material.id, angle: 0, count: 20 }, { id: "p45", materialId: material.id, angle: 45, count: 4 }] }], loadCases: [] };

afterEach(cleanup);

describe("AeroelasticAnalysisPanel", () => {
  it("selects historical FSI results without losing the source of stability evaluation", () => {
    const saved = executeStaticAeroelasticAnalysis({ resultId: "saved-source", aircraft, structuralDesign: design, materials: [material], density: 1.225, speed: 7.4, elasticAxisChordFraction: 0.4, condition: { mode: "fixed-alpha", alphaDegrees: 5 } });
    const older = { ...saved, id: "older-source", speed: 6 };
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[saved, older]} onSaveResult={vi.fn()} renderResultExtension={(result) => <output aria-label="評価元の連成結果">{result?.id}</output>} />);
    fireEvent.click(screen.getByRole("button", { name: /older-source.*を詳細表示/ }));
    const detail = screen.getByRole("dialog", { name: "連成解析結果詳細" });
    expect(within(detail).getByText("6.00 m/s")).toBeTruthy();
    expect(screen.getByLabelText("評価元の連成結果").textContent).toBe("saved-source");
    fireEvent.click(within(detail).getByRole("button", { name: "連成解析結果詳細を閉じる" }));
    fireEvent.click(screen.getByRole("radio", { name: /older-source.*を主結果にする/ }));
    expect(screen.getByLabelText("評価元の連成結果").textContent).toBe("older-source");
    fireEvent.click(screen.getByRole("checkbox", { name: /older-source.*をグラフに表示/ }));
    expect(screen.getByRole("region", { name: "連成結果の比較" }).textContent).toContain("6.00 m/s");
    expect(screen.getByRole("region", { name: "連成結果の比較" }).textContent).toContain("7.40 m/s");
  });
  it("passes the displayed saved or newly computed result to the result extension", async () => {
    const user = userEvent.setup();
    const saved = executeStaticAeroelasticAnalysis({ resultId: "saved-source", aircraft, structuralDesign: design, materials: [material], density: 1.225, speed: 7.4, elasticAxisChordFraction: 0.4, condition: { mode: "fixed-alpha", alphaDegrees: 5 } });
    const next = { ...saved, id: "new-source" };
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[saved]}
      analysisRunner={{ run: async () => next }} onSaveResult={vi.fn()}
      renderResultExtension={(result) => <output aria-label="評価元の連成結果">{result?.id}</output>} />);
    expect(screen.getByLabelText("評価元の連成結果").textContent).toBe("saved-source");
    await user.click(screen.getByRole("button", { name: "連成解析を実行" }));
    await waitFor(() => expect(screen.getByLabelText("評価元の連成結果").textContent).toBe("new-source"));
  });
  it("shows estimated L/D and spanwise graphs for a saved coupled result", () => {
    const result = executeStaticAeroelasticAnalysis({ resultId: "saved", aircraft, structuralDesign: design, materials: [material], density: 1.225, speed: 7.4, elasticAxisChordFraction: 0.4, condition: { mode: "fixed-alpha", alphaDegrees: 5 } });
    const polar: AirfoilPolar = { id: "polar-af", airfoilId: "af", caseName: "test", reynolds: 400_000, mach: 0, alphaStart: -10, alphaEnd: 20, alphaStep: 30, ncrit: 9, convergedPoints: 2, requestedPoints: 2, status: "complete", points: [{ alpha: -10, cl: 0, cd: 0.02, cm: 0 }, { alpha: 20, cl: 1, cd: 0.04, cm: 0 }] };
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[result]} polars={[polar]} onSaveResult={vi.fn()} />);

    expect(screen.getByText("推定 L/D").parentElement?.textContent).toMatch(/\d+\.\d+/);
    expect(screen.getByText(/Polar の Cd と連成解析の CDi から推定/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "FSI 翼幅方向の揚力分布" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "FSI 翼幅方向の抗力分布" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "FSI 翼幅方向のたわみ分布" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "FSI 翼幅方向の安全率分布" })).toBeTruthy();
    expect(screen.getByText("最大ねじれ", { selector: "p" }).parentElement?.textContent).toContain(`${result.structuralResult.summary.maxTwist.toFixed(2)}°`);
  });

  it("explains why L/D cannot be estimated without matching Polars", () => {
    const result = executeStaticAeroelasticAnalysis({ resultId: "saved-no-polar", aircraft, structuralDesign: design, materials: [material], density: 1.225, speed: 7.4, elasticAxisChordFraction: 0.4, condition: { mode: "fixed-alpha", alphaDegrees: 5 } });
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[result]} onSaveResult={vi.fn()} />);

    expect(screen.getByText("推定 L/D").parentElement?.textContent).toContain("—");
    expect(screen.getByText(/対応する Polar がないため L\/D を推定できません/)).toBeTruthy();
  });

  it("starts fixed-angle analysis at 7.4 m/s and 5 degrees", () => {
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[]} onSaveResult={vi.fn()} />);

    expect((screen.getByLabelText("速度 (m/s)") as HTMLInputElement).value).toBe("7.4");
    expect((screen.getByLabelText("迎角 (°)") as HTMLInputElement).value).toBe("5");
  });

  it("explains why analysis is unavailable without a structural design", () => {
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[]} structuralDesigns={[]} results={[]} onSaveResult={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "空力構造連成" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "連成解析を実行" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/構造設計を作成/)).toBeTruthy();
  });

  it("runs and presents a converged coupled result", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    render(<AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[]} analysisRunner={{ run: async (input) => executeStaticAeroelasticAnalysis(input) }} onSaveResult={save} />);

    await user.click(screen.getByRole("button", { name: "連成解析を実行" }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(screen.getAllByText("収束").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: "変形前後の主翼形状" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "翼幅方向の空力・曲げ分布" })).toBeNull();
    expect(screen.queryByRole("img", { name: "翼幅方向のねじり分布" })).toBeNull();
    expect(screen.getByRole("heading", { name: "反復履歴" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /を出力形式から選択/ })).toBeTruthy();
  });

  it("registers and reports a coupled-analysis job while the worker is running", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    const result = executeStaticAeroelasticAnalysis({ resultId: "fsi-worker", aircraft, structuralDesign: design, materials: [material], density: 1.225, speed: 10, elasticAxisChordFraction: 0.4, condition: { mode: "fixed-alpha", alphaDegrees: 4 } });
    let finish!: (value: typeof result) => void;
    let reportProgress!: (progress: { completed: number; total: number; message?: string }) => void;
    const pending = new Promise<typeof result>((resolve) => { finish = resolve; });
    const analysisRunner = { run: vi.fn((_input, _signal, onProgress) => { reportProgress = onProgress; return pending; }) };
    render(<><JobStatusButton /><AeroelasticAnalysisPanel aircraft={aircraft} materials={[material]} structuralDesigns={[design]} results={[]} analysisRunner={analysisRunner} onSaveResult={save} /></>);

    await user.click(screen.getByRole("button", { name: "連成解析を実行" }));

    expect(screen.getByRole("button", { name: "連成解析をキャンセル" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "解析中 1" })).toBeTruthy();
    reportProgress({ completed: 2, total: 50, message: "連成反復 2/50" });
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("連成反復 2/50"));
    expect(save).not.toHaveBeenCalled();

    finish(result);
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: "fsi-worker" })));
  });
});
