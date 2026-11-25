import { describe, expect, it } from "vitest";
import type { AirfoilPolar } from "../../airfoils/model/types";
import { AnalysisExecutionCancelledError, executeAnalysisCase } from "./analysisExecutionService";
import { calculateLltCoefficients } from "./lltSolver";
import { calculateVlmCoefficients } from "./vlmSolver";
import { createWingAnalysisMesh } from "./wingAnalysisMesh";
import { createStabilityWingMesh } from "./stabilityShape";
import type { AnalysisCase, StabilityShape } from "../model/types";
import { estimatePilotInertia } from "../model/pilotInertia";
import { calculateStabilityMass } from "../model/stabilityMass";

const sectionDefaults = { xOffset: 0, chordwisePanels: 4, spanwisePanels: 4, chordwiseDistribution: "cosine" as const, spanwiseDistribution: "uniform" as const };
const aircraft = {
  id: "aircraft-1", span: 4, rootChord: 1, tipChord: 0.5, taperRatio: 0.5,
  twist: 0, dihedral: 0, sweep: -3.576, incidence: 0, wingArea: 3, aspectRatio: 16 / 3, mac: 0.78,
  staticMargin: 8,
  sections: [
    { ...sectionDefaults, id: "root", yPosition: 0, chord: 1, twist: 0, dihedral: 0, airfoilId: "af-1" },
    { ...sectionDefaults, id: "tip", yPosition: 2, chord: 0.5, twist: 0, dihedral: 0, airfoilId: "af-2" },
  ],
};

const analysisCase = {
  id: "case-1", name: "Cruise", method: "LLT" as const,
  alphaStart: -2, alphaEnd: 2, alphaStep: 2, speed: 20, altitude: 100, reynolds: 400000,
  geometryId: aircraft.id, status: "not-run" as const,
};

const createPolar = (id: string, airfoilId: string, liftOffset: number): AirfoilPolar => ({
  id,
  airfoilId,
  caseName: `${airfoilId}-400k`,
  reynolds: 400000,
  mach: 0,
  alphaStart: -6,
  alphaEnd: 6,
  alphaStep: 3,
  ncrit: 9,
  convergedPoints: 5,
  requestedPoints: 5,
  status: "complete",
  points: [-6, -3, 0, 3, 6].map((alpha) => ({ alpha, cl: alpha * 0.1 + liftOffset, cd: 0.01 + (alpha * 0.1 + liftOffset) ** 2 * 0.02, cm: -0.04 })),
});

const polars = [createPolar("polar-1", "af-1", 0), createPolar("polar-2", "af-2", 0.2)];

describe("executeAnalysisCase", () => {
  it("evaluates seat-based CG and freezes the body model without altering manual aircraft CG for pilot-only input", async () => {
    const massModel = { airframe: { mass: 40, x: 0, z: 0, inertia: { xx: 100, yy: 80, zz: 120, xz: 10 } },
      pilot: { mass: 60, height: 1.7, x: 99, z: 99, seat: { x: 1, z: -1 } } };
    const solve = (model: AnalysisCase["massModel"]) => executeAnalysisCase({ aircraft,
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", alphaStart: 2, alphaEnd: 2, cgX: 0.3, cgZ: -0.2, massModel: model },
      createId: () => "seat", onProgress: () => undefined });
    const result = await solve(massModel);
    const properties = calculateStabilityMass(massModel);
    expect(result.rows[0].cgX).toBeCloseTo(properties.x, 10);
    expect(result.rows[0].cgZ).toBeCloseTo(properties.z, 10);
    expect(result.massProperties?.inertia).toEqual(properties.inertia);
    const pilotOnly = await solve({ pilot: massModel.pilot });
    expect(pilotOnly.massProperties).toBeUndefined();
    expect(pilotOnly.rows[0].cgX).toBe(0.3);
    massModel.pilot.seat.x = 10;
    expect(result.caseSnapshot?.massModel?.pilot.seat?.x).toBe(1);
  });
  it("freezes height and posture and includes estimated body inertia in the result", async () => {
    const massModel = { airframe: { mass: 40, x: 0, z: 0, inertia: { xx: 100, yy: 80, zz: 120, xz: 10 } },
      pilot: { mass: 60, height: 1.7, posture: "upright" as const, x: 1, z: -2 } };
    const result = await executeAnalysisCase({ aircraft, analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft",
      alphaStart: 2, alphaEnd: 2, massModel }, createId: () => "body-inertia", onProgress: () => undefined });
    const body = estimatePilotInertia(60, 1.7, "upright");
    for (const [key, translated] of Object.entries({ xx: 196, yy: 200, zz: 144, xz: 58 })) {
      const axis = key as keyof typeof body;
      expect(result.massProperties?.inertia?.[axis]).toBeCloseTo(translated + body[axis], 10);
    }
    massModel.pilot.height = 2;
    expect(result.caseSnapshot?.massModel?.pilot.height).toBe(1.7);
    expect(result.caseSnapshot?.massModel?.pilot.posture).toBe("upright");
  });
  it("retains pilot-only inputs while using the specified whole-aircraft CG", async () => {
    const massModel = { pilot: { mass: 60, x: 1, z: -1 } };
    const result = await executeAnalysisCase({ aircraft, analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft",
      alphaStart: 2, alphaEnd: 2, cgX: 0.3, cgZ: -0.2, massModel }, createId: () => "pilot-only", onProgress: () => undefined });
    expect(result.massProperties).toBeUndefined();
    expect(result.rows[0].cgX).toBe(0.3);
    expect(result.rows[0].cgZ).toBe(-0.2);
    expect(result.caseSnapshot?.massModel).toEqual(massModel);
  });
  it("evaluates stability about the pilot-inclusive CG and freezes the mass inputs and inertia", async () => {
    const massModel = { airframe: { mass: 40, x: 0, z: 0, inertia: { xx: 100, yy: 80, zz: 120, xz: 10 } },
      pilot: { mass: 60, x: 1, z: -2 } };
    const base = { ...analysisCase, scope: "aircraft" as const, method: "VLM" as const, alphaStart: 4, alphaEnd: 4, beta: 3 };
    const solve = (settings: AnalysisCase) => executeAnalysisCase({ aircraft,
      analysisCase: settings, createId: () => "pilot", onProgress: () => undefined });
    const result = await solve({ ...base, cgX: 99, cgZ: 99, massModel });
    const reference = await solve({ ...base, cgX: 0.6, cgZ: -1.2 });
    expect(result.rows[0].cgX).toBeCloseTo(0.6);
    expect(result.rows[0].cgZ).toBeCloseTo(-1.2);
    for (const key of ["cm", "cr", "cn", "crBeta", "cnBeta"] as const) expect(result.rows[0][key]).toBeCloseTo(reference.rows[0][key]!, 10);
    expect(result.massProperties?.inertia).toEqual({ xx: 196, yy: 200, zz: 144, xz: 58 });
    const moved = await solve({ ...base, massModel: { ...massModel, pilot: { ...massModel.pilot, x: 0 } } });
    expect(moved.rows[0].cm).not.toBeCloseTo(result.rows[0].cm, 6);
    massModel.pilot.x = 8;
    expect(result.caseSnapshot?.massModel?.pilot.x).toBe(1);
    await expect(solve({ ...base, massModel: { ...massModel, pilot: { mass: -1, x: 0, z: 0 } } })).rejects.toThrow(/質量/);
    await expect(solve({ ...base, scope: "wing", massModel })).rejects.toThrow(/全機/);
  });
  it("preserves the original VLM sweep including wing/tail coupling and lateral derivatives", async () => {
    const geometry = { ...aircraft, span: 20, rootChord: 1.2, tipChord: 0.7, taperRatio: 0.7 / 1.2,
      incidence: 2, wingArea: 19, aspectRatio: 400 / 19, mac: 1,
      sections: aircraft.sections.map((section, index) => ({ ...section, yPosition: index * 10,
        chord: index ? 0.7 : 1.2, dihedral: 5, chordwisePanels: 2, spanwisePanels: 3,
        spanwiseDistribution: "cosine" as const })),
      tailSurfaces: (["horizontal", "vertical"] as const).map((orientation, index) => ({
        id: orientation, name: orientation, orientation, rootPosition: { x: 6, y: 0, z: 0.3 },
        incidence: 0, symmetric: true, isDoubleFin: false, isSymmetricFin: false,
        sections: [0, index ? 1 : 2].map((spanPosition, i) => ({
          id: `tail-${i}`, spanPosition, chord: i ? 0.4 : 0.7, xOffset: 0, dihedral: 0, twist: 0,
          leftAirfoilId: "af-1", rightAirfoilId: "af-1", chordwisePanels: 2, spanwisePanels: 2,
          chordwiseDistribution: "cosine" as const, spanwiseDistribution: "cosine" as const,
        })),
      })),
    };
    const result = await executeAnalysisCase({ aircraft: geometry,
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", alphaStart: -4, alphaEnd: 16,
        alphaStep: 10, beta: 2, cgX: 0.4, cgZ: -0.3 },
      createId: () => "characterization", onProgress: () => undefined });
    // Captured from the original per-condition Gauss-Jordan solver before optimization.
    const expected = [
      [-0.23791664807850604, 0.0012132559243474223, 0.16553997230800943, 0.004719759880851666,
        -0.0038827341462893436, 0.001358145844321743, 0.0388368928444682, -0.11102881963188788, 0.13496400958013197],
      [0.8435782517915561, 0.010215666574194019, -0.19399778424805675, 0.004754017240397386,
        -0.0037929209182788804, 0.000018070497123370394, 0.0005167353442641163, -0.10846056326469489, 0.1359436167463094],
      [1.8994414533521247, 0.05149065249743712, -0.7845093594333581, 0.004643826191742417,
        -0.0035878617074770586, -0.001322553912985976, -0.03781912289789475, -0.10259678756639519, 0.1327926459084388],
    ];
    const keys = ["cl", "cd", "cm", "cy", "cr", "cn", "cnBeta", "crBeta", "cyBeta"] as const;
    expect(result.rows).toHaveLength(expected.length);
    result.rows.forEach((row, index) => keys.forEach((key, column) => {
      expect(row[key]).toBeCloseTo(expected[index][column], 10);
    }));
  });
  it("runs the selected case geometry even after the current main-wing design changes", async () => {
    const input = { analysisCase: { ...analysisCase, method: "VLM" as const, scope: "aircraft" as const,
      alphaStart: 0, alphaEnd: 0, stabilityGeometry: aircraft },
      aircraft, createId: () => "selected-design", onProgress: () => undefined };
    const original = await executeAnalysisCase(input);
    const rerun = await executeAnalysisCase({ ...input, aircraft: { ...aircraft, incidence: 15 } });
    expect(rerun.aircraftSnapshot?.incidence).toBe(aircraft.incidence);
    expect(rerun.rows[0].cl).toBeCloseTo(original.rows[0].cl, 8);
  });
  it("uses the selected manual or frozen FSI shape in the complete-aircraft stability calculation", async () => {
    const geometry = { ...aircraft, incidence: 2, sections: aircraft.sections.map((s) => ({ ...s, chordwisePanels: 1 })) };
    const manual: StabilityShape = { kind: "manual", elasticAxisChordFraction: 0.35,
      points: [{ yPosition: 0, deflection: 0, twist: 0 }, { yPosition: 2, deflection: 0.4, twist: -2 }] };
    const solve = (stabilityShape?: StabilityShape) => executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", alphaStart: 0, alphaEnd: 0, stabilityShape },
      aircraft: geometry, createId: () => "shape-result", onProgress: () => undefined,
    });
    const rigid = await solve();
    const deformed = await solve(manual);
    expect(Math.abs(deformed.rows[0].crBeta!)).toBeGreaterThan(Math.abs(rigid.rows[0].crBeta!) + 0.01);
    const fsi: StabilityShape = { kind: "fsi", resultId: "fsi-1", createdAt: "2026-10-16T00:00:00Z", speed: analysisCase.speed,
      alphaDegrees: 0, aircraftSnapshot: geometry, wingMesh: createStabilityWingMesh(geometry, manual) };
    const importedFsi = JSON.parse(JSON.stringify(fsi));
    const frozen = await solve(importedFsi);
    expect(frozen.rows[0].crBeta).toBeCloseTo(deformed.rows[0].crBeta!, 8);
    expect(frozen.rows[0].cl).toBeCloseTo(deformed.rows[0].cl, 8);
    expect(frozen.caseSnapshot?.stabilityShape).toEqual(importedFsi);
    manual.points[1].deflection = 9;
    expect(deformed.caseSnapshot?.stabilityShape).not.toEqual(manual);
    await expect(solve({ ...fsi, speed: 99 })).rejects.toThrow(/速度/);
    await expect(solve({ ...fsi, wingMesh: { nodes: [], panels: [], strips: [] } })).rejects.toThrow(/メッシュ/);
    await expect(solve({ kind: "manual", elasticAxisChordFraction: 0.35, points: [
      { yPosition: 0, deflection: 0, twist: 0 }, { yPosition: 1, deflection: 0.1, twist: 0 },
    ] })).rejects.toThrow(/半幅/);
  });
  it("measures dihedral effect and side-force slope from the complete aircraft", async () => {
    const solve = async (dihedral: number, cgZ = 0) => (await executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", beta: 0, cgZ, alphaStart: 0, alphaEnd: 0 },
      aircraft: { ...aircraft, sections: aircraft.sections.map((section) => ({ ...section, dihedral, chordwisePanels: 1 })) },
      createId: () => "dihedral", onProgress: () => undefined,
    })).rows[0];
    const flat = await solve(0);
    const raised = await solve(10);
    const lowered = await solve(-10);
    expect(flat.crBeta).toBeCloseTo(0, 8);
    expect(Math.abs(raised.crBeta!)).toBeGreaterThan(0.01);
    expect(lowered.crBeta).toBeCloseTo(-raised.crBeta!, 6);
    // Positive beta is a positive Y inflow in this solver, rather than the conventional aircraft sideslip.
    expect(raised.cyBeta).toBeGreaterThan(0);
    expect(raised.crBeta).toBeLessThan(0);
    expect(raised.cr).toBeCloseTo(0, 8);
    expect(raised.cy).toBeCloseTo(0, 8);
    const higherCg = await solve(10, 0.5);
    expect(higherCg.crBeta! - raised.crBeta!).toBeCloseTo(0.5 * raised.cyBeta! / aircraft.span, 8);
    expect(higherCg.cyBeta).toBeCloseTo(raised.cyBeta!, 8);
    expect(higherCg.cgZ).toBe(0.5);
  });
  it("solves the complete aircraft and stores per-surface loads with the geometry snapshot", async () => {
    const tail = {
      id: "tail-1", name: "Tail", orientation: "horizontal" as const,
      rootPosition: { x: 4, y: 0, z: 0 }, incidence: 0, symmetric: true, isDoubleFin: false, isSymmetricFin: false,
      sections: [0, 1].map((spanPosition, index) => ({
        id: `tail-${index}`, spanPosition, chord: 0.7, xOffset: 0, dihedral: 0, twist: 0,
        leftAirfoilId: "af-1", rightAirfoilId: "af-1", chordwisePanels: 1, spanwisePanels: 2,
        chordwiseDistribution: "uniform" as const, spanwiseDistribution: "uniform" as const,
      })),
    };
    const geometry = { ...aircraft, sections: aircraft.sections.map((section) => ({ ...section, chordwisePanels: 1, spanwisePanels: 2 })), tailSurfaces: [tail] };
    const result = await executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", beta: 3, cgX: 0.4, alphaStart: 5, alphaEnd: 5 },
      aircraft: geometry, polars: [], createId: () => "whole-aircraft", onProgress: () => undefined,
    });
    const row = result.rows[0];
    expect(result.caseSnapshot).toMatchObject({ scope: "aircraft", beta: 3 });
    expect(result.aircraftSnapshot?.tailSurfaces).toEqual([tail]);
    expect(result.airfoilIds).toEqual(["af-1", "af-2"]);
    expect(result.polarIds).toEqual([]);
    expect(row.surfaceLoads?.map((load) => load.surfaceId)).toEqual(["aircraft-1", "tail-1"]);
    expect(row.surfaceLoads!.reduce((sum, load) => sum + load.cl, 0)).toBeCloseTo(row.cl, 4);
    expect(row.cy).toBeTypeOf("number");
    expect(row.cd).toBeCloseTo(row.cdi!, 8);
    expect(row.spanwise).toBeUndefined();
    expect(row.cnBeta).toBeTypeOf("number");
    expect(row.cgX).toBeCloseTo(0.4);
    const forwardCg = await executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM", scope: "aircraft", beta: 3, cgX: 0.2, alphaStart: 5, alphaEnd: 5 },
      aircraft: geometry, polars: [], createId: () => "forward-cg", onProgress: () => undefined,
    });
    expect(row.cm).toBeGreaterThan(forwardCg.rows[0].cm);
    expect(row.cl).toBeCloseTo(forwardCg.rows[0].cl, 8);
  });

  it("runs both supported methods with the section mesh and reports incremental progress", async () => {
    const progress: number[] = [];

    const result = await executeAnalysisCase({
      analysisCase,
      aircraft,
      polars,
      createId: () => "result-1",
      onProgress: ({ completed }) => progress.push(completed),
    });
    const vlmResult = await executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM" },
      aircraft,
      polars,
      createId: () => "result-2",
      onProgress: () => undefined,
    });

    expect(result).toMatchObject({
      id: "result-1",
      caseId: analysisCase.id,
      status: "completed",
      caseSnapshot: analysisCase,
      aircraftSnapshot: aircraft,
      airfoilIds: ["af-1", "af-2"],
      polarIds: ["polar-1", "polar-2"],
    });
    expect(result.rows).toHaveLength(3);
    expect(progress).toEqual([1, 2, 3]);
    expect(vlmResult.rows[2].cl).not.toBe(result.rows[2].cl);
  });

  it.each(["LLT", "VLM"] as const)("stores a conservative semi-span distribution for every %s operating point", async (method) => {
    const result = await executeAnalysisCase({
      analysisCase: { ...analysisCase, method, alphaStart: 2, alphaEnd: 2 },
      aircraft,
      polars,
      createId: () => `${method}-spanwise`,
      onProgress: () => undefined,
    });

    const row = result.rows[0];
    const distribution = row.spanwise!;
    const integrated = (key: "liftPerLength" | "dragPerLength") => distribution.samples.reduce(
      (sum, sample) => sum + sample.values[key] * sample.values.stationWidth,
      0,
    );
    const integratedProfileDrag = distribution.samples.reduce(
      (sum, sample) => sum + sample.values.profileDragPerLength * sample.values.stationWidth,
      0,
    );
    const density = distribution.reference.density;
    const dynamicPressureArea = density * analysisCase.speed ** 2 * aircraft.wingArea / 2;

    expect(distribution.axis).toEqual({ key: "semi-span", unit: "m", label: "半翼幅" });
    expect(distribution.reference).toMatchObject({ side: "right", origin: "centerline", alphaDegrees: 2, speed: analysisCase.speed });
    expect(distribution.samples).toHaveLength(createWingAnalysisMesh(aircraft.sections).strips.length);
    expect(integrated("liftPerLength")).toBeCloseTo(dynamicPressureArea * row.cl / 2, 5);
    expect(integrated("dragPerLength")).toBeCloseTo(dynamicPressureArea * row.cd / 2, 5);
    expect(integratedProfileDrag).toBeGreaterThan(0);
    expect(distribution.samples.every((sample) => Math.abs(sample.values.inducedDragPerLength + sample.values.profileDragPerLength - sample.values.dragPerLength) < 1e-9)).toBe(true);
    expect(distribution.samples.every((sample) => Number.isFinite(sample.values.torqueAboutElasticAxisPerLength))).toBe(true);
  });

  it("reflects geometric twist and sweep in the calculated lift", async () => {
    const baseline = await executeAnalysisCase({ analysisCase, aircraft, polars, createId: () => "baseline", onProgress: () => undefined });
    const twisted = await executeAnalysisCase({
      analysisCase,
      aircraft: { ...aircraft, sections: [aircraft.sections[0], { ...aircraft.sections[1], twist: -6 }] },
      polars,
      createId: () => "twisted",
      onProgress: () => undefined,
    });
    const swept = await executeAnalysisCase({
      analysisCase,
      aircraft: { ...aircraft, sections: [aircraft.sections[0], { ...aircraft.sections[1], xOffset: 1.2 }] },
      polars,
      createId: () => "swept",
      onProgress: () => undefined,
    });
    const dihedral = await executeAnalysisCase({
      analysisCase,
      aircraft: { ...aircraft, sections: [{ ...aircraft.sections[0], dihedral: 30 }, aircraft.sections[1]] },
      polars,
      createId: () => "dihedral",
      onProgress: () => undefined,
    });

    expect(twisted.rows[1].cl).toBeLessThan(baseline.rows[1].cl);
    expect(Math.abs(swept.rows[2].cl)).toBeLessThan(Math.abs(baseline.rows[2].cl));
    expect(Math.abs(dihedral.rows[2].cl)).toBeLessThan(Math.abs(baseline.rows[2].cl));
  });

  it.each(["wing", "aircraft"] as const)("stops %s analysis without producing a result when the job is cancelled", async (scope) => {
    const controller = new AbortController();

    await expect(executeAnalysisCase({
      analysisCase: { ...analysisCase, scope, method: scope === "aircraft" ? "VLM" : analysisCase.method },
      aircraft,
      polars,
      signal: controller.signal,
      createId: () => "result-1",
      onProgress: () => controller.abort(),
    })).rejects.toBeInstanceOf(AnalysisExecutionCancelledError);
  });

  it("uses the vortex-lattice solution for a VLM analysis case", async () => {
    const vlmCase = { ...analysisCase, method: "VLM" as const, alphaStart: 2, alphaEnd: 2 };
    const expected = calculateVlmCoefficients(aircraft, createWingAnalysisMesh(aircraft.sections), 2);

    const result = await executeAnalysisCase({
      analysisCase: vlmCase,
      aircraft,
      createId: () => "vlm-result",
      onProgress: () => undefined,
    });

    expect(result.rows[0].cl).toBeCloseTo(expected.cl, 4);
    expect(result.rows[0].cd).toBeCloseTo(expected.cdi, 5);
    expect(result.rows[0].cm).toBeCloseTo(expected.cm, 4);
  });

  it("reports a finite zero lift-to-drag ratio at the inviscid zero-lift condition", async () => {
    const result = await executeAnalysisCase({
      analysisCase: { ...analysisCase, method: "VLM", alphaStart: 0, alphaEnd: 0 },
      aircraft,
      createId: () => "zero-lift-result",
      onProgress: () => undefined,
    });

    expect(result.rows[0]).toMatchObject({ cl: 0, cd: 0, ld: 0 });
  });

  it("uses the lifting-line solution for an LLT analysis case", async () => {
    const lltCase = { ...analysisCase, alphaStart: 2, alphaEnd: 2 };
    const expected = calculateLltCoefficients(aircraft, 2);

    const result = await executeAnalysisCase({
      analysisCase: lltCase,
      aircraft,
      createId: () => "llt-result",
      onProgress: () => undefined,
    });

    expect(result.rows[0].cl).toBeCloseTo(expected.cl, 4);
    expect(result.rows[0].cd).toBeCloseTo(expected.cdi, 5);
  });

  it("uses the converged points from a partially converged XFoil polar", async () => {
    const partialPolar = { ...polars[0], status: "needs-review" as const };
    const singleAirfoilAircraft = {
      ...aircraft,
      sections: aircraft.sections.map((section) => ({ ...section, airfoilId: partialPolar.airfoilId })),
    };
    const inviscid = calculateLltCoefficients(singleAirfoilAircraft, 2);

    const result = await executeAnalysisCase({
      analysisCase: { ...analysisCase, alphaStart: 2, alphaEnd: 2 },
      aircraft: singleAirfoilAircraft,
      polars: [partialPolar],
      createId: () => "partial-polar-result",
      onProgress: () => undefined,
    });

    expect(result.polarIds).toEqual([partialPolar.id]);
    expect(result.rows[0].cd).toBeGreaterThan(inviscid.cdi);
  });
});
