import { describe, expect, it } from "vitest";
import type { CarbonMaterial, StructuralDesign } from "../features/structures/model/types";
import { executeStructuralAnalysis } from "../features/structures/services/structuralAnalysis";
import { aircraftGeometry, airfoilPolars, airfoils, analysisCases, analysisResult } from "../mocks/mockData";
import { designDocumentExporter, designDocumentImporter, formatValidationIssues, parseDesignDocument } from "./designDocumentTransfer";

const document = {
  schemaVersion: 6 as const,
  name: "Imported Glider",
  airfoils: [],
  polars: [],
  airfoilAnalysisRuns: [],
  aircraft: { id: "geo-1", span: 4, rootChord: 1, tipChord: 0.5, taperRatio: 0.5, twist: 0, dihedral: 0, sweep: 0, incidence: 0, wingArea: 3, aspectRatio: 5.333, mac: 0.78, staticMargin: 8, sections: [] },
  analysisCases: [],
  analysisResults: [],
  carbonMaterials: [],
  structuralDesigns: [],
  structuralResults: [],
};

describe("design document transfer", () => {
  it("round-trips seat references and validates their required height", async () => {
    const model = { pilot: { mass: 60, height: 1.7, x: 0, z: 0, seat: { x: 1, z: -1 } } };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export({ ...document, stabilityMassModel: model }));
    expect(restored.stabilityMassModel).toEqual(model);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    expect((await designDocumentImporter.validate({ ...restored, stabilityMassModel: { pilot: { ...model.pilot, height: undefined } } })).valid).toBe(false);
  });
  it("round-trips pilot-only settings without requiring airframe mass", async () => {
    const model = { pilot: { mass: 60, height: 1.7, x: 1, z: -1, posture: "upright" as const } };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export({ ...document, stabilityMassModel: model }));
    expect(restored.stabilityMassModel).toEqual(model);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    const invalid = await designDocumentImporter.validate({ ...restored, stabilityMassModel: { pilot: { ...model.pilot, height: -1 } } });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues?.map((issue) => issue.path?.join("."))).toContain("stabilityMassModel");
  });
  it("round-trips and validates project-level pilot settings", async () => {
    const model = { airframe: { mass: 40, x: 0, z: 0 }, pilot: { mass: 60, x: 1, z: -1, posture: "upright" as const } };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export({ ...document, stabilityMassModel: model }));
    expect(restored.stabilityMassModel).toEqual(model);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    const validation = await designDocumentImporter.validate({ ...restored, stabilityMassModel: { ...model, pilot: { ...model.pilot, mass: -1 } } });
    expect(validation.valid).toBe(false);
    expect(validation.issues?.map((issue) => issue.path?.join("."))).toContain("stabilityMassModel");
  });
  it("round-trips pilot mass models and rejects invalid mass inputs in cases and snapshots", async () => {
    const massModel = { airframe: { mass: 40, x: 0, z: 0 }, pilot: { mass: 60, x: 1, z: -2 } };
    const analysisCase = { id: "pilot", name: "Pilot", method: "VLM" as const, scope: "aircraft" as const, massModel,
      geometryId: document.aircraft.id, alphaStart: 0, alphaEnd: 0, alphaStep: 1, speed: 10, altitude: 0, reynolds: 100000, status: "completed" as const };
    const input = { ...document, analysisCases: [analysisCase], analysisResults: [] };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export(input));
    expect(restored.analysisCases[0].massModel).toEqual(massModel);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    const invalid = { ...massModel, pilot: { mass: -1, x: 0, z: 0 } };
    const validation = await designDocumentImporter.validate({ ...input, analysisCases: [{ ...analysisCase, massModel: invalid }],
      analysisResults: [{ id: "r", caseId: analysisCase.id, clMax: 0, cdMin: 0, maxLD: 0, cm0: 0,
        status: "completed", rows: [], caseSnapshot: { ...analysisCase, massModel: invalid } }] });
    expect(validation.valid).toBe(false);
    expect(validation.issues?.map((issue) => issue.path?.join("."))).toEqual(expect.arrayContaining([
      "analysisCases.0.massModel", "analysisResults.0.caseSnapshot.massModel",
    ]));
    const badResult = await designDocumentImporter.validate({ ...input, analysisResults: [{ id: "r", caseId: analysisCase.id,
      clMax: 0, cdMin: 0, maxLD: 0, cm0: 0, status: "completed", rows: [], massProperties: { mass: -1, x: 0, z: 0 } }] });
    expect(badResult.valid).toBe(false);
    expect(badResult.issues?.map((issue) => issue.path?.join("."))).toContain("analysisResults.0.massProperties");
  });
  it("rejects removed fin arrangements in imported projects", async () => {
    const input = { ...document, aircraft: { ...document.aircraft, tailSurfaces: [{
      id: "legacy-fin", name: "Legacy fin", orientation: "vertical" as const,
      rootPosition: { x: 4, y: 1, z: 0 }, incidence: 0, symmetric: false,
      isDoubleFin: true, isSymmetricFin: false, sections: [],
    }] } };
    const validation = await designDocumentImporter.validate(input);
    expect(validation.valid).toBe(false);
    expect(validation.issues?.some((issue) => issue.message.includes("Double Fin"))).toBe(true);
  });
  it("round-trips selected stability geometry and rejects malformed saved designs", async () => {
    const analysisCase = { id: "selected", name: "Selected design", method: "VLM" as const, scope: "aircraft" as const,
      geometryId: document.aircraft.id, alphaStart: 0, alphaEnd: 0, alphaStep: 1, speed: 10, altitude: 0, reynolds: 100000,
      status: "not-run" as const, stabilityGeometry: { ...document.aircraft, tailSurfaces: [] } };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export({ ...document, analysisCases: [analysisCase] }));
    expect(restored.analysisCases[0].stabilityGeometry).toEqual(analysisCase.stabilityGeometry);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    const invalid = { ...restored, analysisCases: [{ ...analysisCase, stabilityGeometry: { ...document.aircraft, span: NaN } }] };
    const validation = await designDocumentImporter.validate(invalid);
    expect(validation.valid).toBe(false);
    expect(validation.issues?.map((issue) => issue.path?.join("."))).toContain("analysisCases.0.stabilityGeometry.span");
  });
  it("round-trips manual shapes and rejects malformed shapes in cases and result snapshots", async () => {
    const analysisCase = { id: "manual", name: "Manual", method: "VLM" as const, scope: "aircraft" as const,
      geometryId: document.aircraft.id, alphaStart: 0, alphaEnd: 0, alphaStep: 1, speed: 10, altitude: 0, reynolds: 100000,
      status: "completed" as const, stabilityShape: { kind: "manual" as const, elasticAxisChordFraction: 0.35,
        points: [{ yPosition: 0, deflection: 0, twist: 0 }, { yPosition: 2, deflection: 0.2, twist: -2 }] } };
    const input = { ...document, analysisCases: [analysisCase] };
    const restored = await designDocumentImporter.parse(await designDocumentExporter.export(input));
    expect(restored.analysisCases[0].stabilityShape).toEqual(analysisCase.stabilityShape);
    expect((await designDocumentImporter.validate(restored)).valid).toBe(true);
    const invalidShape = { kind: "manual", elasticAxisChordFraction: 2, points: [null, { yPosition: 0, deflection: Infinity, twist: 0 }] };
    const invalid = { ...input, analysisCases: [{ ...analysisCase, stabilityShape: invalidShape }],
      analysisResults: [{ id: "r", caseId: analysisCase.id, clMax: 0, cdMin: 0, maxLD: 0, cm0: 0, status: "completed",
        rows: [], caseSnapshot: { ...analysisCase, stabilityShape: { kind: "fsi", wingMesh: {} } } }] };
    const validation = await designDocumentImporter.validate(invalid as unknown as typeof restored);
    expect(validation.valid).toBe(false);
    expect(validation.issues?.map((i) => i.path?.join("."))).toEqual(expect.arrayContaining([
      "analysisCases.0.stabilityShape", "analysisResults.0.caseSnapshot.stabilityShape",
    ]));
  });
  it("rejects nonfinite lateral stability derivatives and vertical CG inputs", async () => {
    const analysisCase = { id: "stability", name: "Stability", method: "VLM" as const, scope: "aircraft" as const,
      cgZ: Number.NaN, alphaStart: 0, alphaEnd: 0, alphaStep: 1, speed: 10, altitude: 0, reynolds: 100000,
      geometryId: document.aircraft.id, status: "completed" as const };
    const result = { id: "stability-result", caseId: analysisCase.id, clMax: 0, cdMin: 0, maxLD: 0, cm0: 0,
      status: "completed" as const, rows: [{ caseId: analysisCase.id, alpha: 0, cl: 0, cd: 0, cm: 0, ld: 0,
        cgZ: Infinity, crBeta: Number.NaN, cyBeta: Infinity, status: "completed" as const }] };
    const validation = await designDocumentImporter.validate({ ...document, analysisCases: [analysisCase], analysisResults: [result] });
    expect(validation.valid).toBe(false);
    expect((validation.issues ?? []).map((issue) => issue.path?.join("."))).toEqual(expect.arrayContaining([
      "analysisCases.0.cgZ", "analysisResults.0.rows.0.cgZ", "analysisResults.0.rows.0.crBeta", "analysisResults.0.rows.0.cyBeta",
    ]));
  });
  it("rejects a spar position outside the local chord", async () => {
    const invalid = { ...document, aircraft: { ...document.aircraft, sparChordFraction: 1.2,
      tailSurfaces: [{ id: "tail-1", name: "Tail", orientation: "horizontal" as const, rootPosition: { x: 4, y: 0, z: 0 }, incidence: 0,
        symmetric: true, isDoubleFin: false, isSymmetricFin: false, sparChordFraction: -0.1, sections: [] }] } };
    const validation = await designDocumentImporter.validate(invalid);

    expect(validation.valid).toBe(false);
    expect((validation.issues ?? []).map((issue) => issue.path?.join("."))).toEqual(expect.arrayContaining([
      "aircraft.sparChordFraction", "aircraft.tailSurfaces.0.sparChordFraction",
    ]));
  });
  it("validates whole-aircraft case fields and per-surface result values", async () => {
    const analysisCase = { id: "coupled", name: "Coupled", method: "VLM" as const, scope: "aircraft" as const,
      beta: 3, alphaStart: 2, alphaEnd: 2, alphaStep: 1, speed: 10, altitude: 0, reynolds: 100000,
      geometryId: document.aircraft.id, status: "completed" as const };
    const result = { id: "coupled-result", caseId: analysisCase.id, clMax: 0.2, cdMin: 0.01, maxLD: 20, cm0: 0,
      status: "completed" as const, rows: [{ caseId: analysisCase.id, alpha: 2, cl: 0.2, cd: 0.01, cm: 0, ld: 20,
        cy: 0.01, cr: 0, cn: 0.02, cdi: 0.01, status: "completed" as const,
        surfaceLoads: [{ surfaceId: document.aircraft.id, cl: 0.2, cy: 0.01, cm: 0, cr: 0, cn: 0.02 }] }] };
    const input = { ...document, analysisCases: [analysisCase], analysisResults: [result] };
    expect((await designDocumentImporter.validate(input)).valid).toBe(true);
    const invalid = { ...input, analysisCases: [{ ...analysisCase, scope: "other", beta: Number.NaN }],
      analysisResults: [{ ...result, rows: [{ ...result.rows[0], surfaceLoads: [{ ...result.rows[0].surfaceLoads[0], cl: Number.NaN }] }] }] };
    const validation = await designDocumentImporter.validate(invalid as unknown as typeof input);
    expect(validation.valid).toBe(false);
    expect((validation.issues ?? []).map((issue) => issue.path?.join("."))).toEqual(expect.arrayContaining([
      "analysisCases.0.scope", "analysisCases.0.beta", "analysisResults.0.rows.0.surfaceLoads.0.cl",
    ]));
  });
  it("migrates version 5 tail surfaces to the XFLR5 section schema", () => {
    const migrated = parseDesignDocument(JSON.stringify({
      ...document,
      schemaVersion: 5,
      aircraft: {
        ...document.aircraft,
        tailSurfaces: [{
          id: "tail-1",
          name: "Horizontal tail",
          orientation: "horizontal",
          rootPosition: { x: 4, y: 0, z: 0.2 },
          incidence: 0,
          sections: [{
            id: "tail-root",
            spanPosition: 0,
            chord: 0.8,
            xOffset: 0,
            twist: 0,
            airfoilId: "af-1",
            chordwisePanels: 8,
            spanwisePanels: 6,
            chordwiseDistribution: "cosine",
            spanwiseDistribution: "cosine",
          }],
        }],
      },
    }));

    expect(migrated).toMatchObject({
      schemaVersion: 6,
      aircraft: {
        tailSurfaces: [{
          symmetric: true,
          isDoubleFin: false,
          isSymmetricFin: false,
          sections: [{ dihedral: 0, leftAirfoilId: "af-1", rightAirfoilId: "af-1" }],
        }],
      },
    });
    expect("airfoilId" in migrated.aircraft.tailSurfaces![0].sections[0]).toBe(false);
    expect("controlSurface" in migrated.aircraft.tailSurfaces![0]).toBe(false);
  });

  it("converts version 4 saved result and mesh angles from radians to degrees", () => {
    const old = {
      ...document,
      schemaVersion: 4,
      structuralResults: [{ points: [{ rotation: Math.PI / 6, twist: -Math.PI / 4 }], summary: { maxTwist: Math.PI / 4 } }],
      aeroelasticResults: [{
        structuralResult: { points: [{ rotation: Math.PI / 3, twist: Math.PI / 2 }], summary: { maxTwist: Math.PI / 2 } },
        iterations: [{ maxTwist: Math.PI / 6 }],
        undeformedMesh: { strips: [{ dihedral: Math.PI / 6, quarterChordSweep: -Math.PI / 4, twist: -3 }] },
        deformedMesh: { strips: [{ dihedral: Math.PI / 3, quarterChordSweep: Math.PI / 4, twist: 3 }] },
      }],
    };
    const migrated = parseDesignDocument(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(6);
    expect(migrated.structuralResults[0].points[0].rotation).toBeCloseTo(30);
    expect(migrated.structuralResults[0].points[0].twist).toBeCloseTo(-45);
    expect(migrated.structuralResults[0].summary.maxTwist).toBeCloseTo(45);
    expect(migrated.aeroelasticResults![0].structuralResult.points[0].rotation).toBeCloseTo(60);
    expect(migrated.aeroelasticResults![0].structuralResult.points[0].twist).toBeCloseTo(90);
    expect(migrated.aeroelasticResults![0].iterations[0].maxTwist).toBeCloseTo(30);
    expect(migrated.aeroelasticResults![0].undeformedMesh.strips[0].dihedral).toBeCloseTo(30);
    expect(migrated.aeroelasticResults![0].undeformedMesh.strips[0].quarterChordSweep).toBeCloseTo(-45);
    expect(migrated.aeroelasticResults![0].undeformedMesh.strips[0].twist).toBe(-3);
    expect(migrated.aeroelasticResults![0].deformedMesh.strips[0].dihedral).toBeCloseTo(60);
    expect(migrated.aeroelasticResults![0].deformedMesh.strips[0].quarterChordSweep).toBeCloseTo(45);
    expect(migrated.aeroelasticResults![0].deformedMesh.strips[0].twist).toBe(3);
    expect(parseDesignDocument(JSON.stringify(migrated)).structuralResults[0].points[0].rotation).toBeCloseTo(30);
  });
  it("round-trips an exported design file", async () => {
    const text = await designDocumentExporter.export(document);
    const imported = await designDocumentImporter.parse(text);

    expect(await designDocumentImporter.validate(imported)).toEqual({ valid: true });
    expect(imported).toMatchObject({ name: "Imported Glider", aircraft: { id: "geo-1" } });
  });

  it("round-trips saved structural results including infinite reserve factors", async () => {
    const material: CarbonMaterial = {
      id: "carbon-1", name: "Carbon", e1: 120e9, e2: 8e9, g12: 4e9, nu12: 0.3,
      tensileStrength1: 1200e6, compressiveStrength1: 700e6, tensileStrength2: 40e6,
      compressiveStrength2: 120e6, shearStrength12: 60e6, density: 1550,
      plyThickness: 0.000125, reductionFactor: 0.8,
    };
    const loadCase = {
      id: "load-1", name: "No load", source: "manual" as const, loadFactor: 1, safetyFactor: 1,
      distributedLoads: [], pointLoads: [], status: "completed" as const,
    };
    const design: StructuralDesign = {
      id: "spar-1", name: "Main spar",
      sections: [{ id: "root", length: 1, outerDiameter: 0.1, plies: [{ id: "axial", materialId: material.id, angle: 0, count: 4 }] }],
      loadCases: [loadCase],
    };
    const result = executeStructuralAnalysis({ design, loadCase, materials: [material], resultId: "result-1", sampleCount: 3 });
    const text = await designDocumentExporter.export({ ...document, carbonMaterials: [material], structuralDesigns: [design], structuralResults: [result] });
    const imported = await designDocumentImporter.parse(text);

    expect(imported.structuralResults[0].summary.minReserveFactor).toBe(Number.POSITIVE_INFINITY);
    expect(imported.structuralResults[0].points[0].bendingReserveFactor).toBe(Number.POSITIVE_INFINITY);
    expect(await designDocumentImporter.validate(imported)).toEqual({ valid: true });
  });

  it("migrates version 1 wing sections to the XFLR5-style schema", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      schemaVersion: 1,
      airfoils: [{ id: "af-1", name: "NACA0012", thicknessRatio: 12, maxCamber: 0, leadingEdgeRadius: 1, trailingEdgeThickness: 0, coordinates: [{ x: 0, upper: 0, lower: 0 }, { x: 0.5, upper: 0.1, lower: -0.1 }, { x: 1, upper: 0, lower: 0 }] }],
      aircraft: {
        ...document.aircraft,
        sweep: 10,
        sections: [
          { id: "root", spanPosition: 0, chord: 1, twist: 0, dihedral: 5, airfoilId: "af-1", controlSurface: "none" },
          { id: "tip", spanPosition: 2, chord: 0.5, twist: -2, dihedral: 0, airfoilId: "af-1", controlSurface: "aileron" },
        ],
      },
    }));

    expect(imported).toMatchObject({
      schemaVersion: 6,
      aircraft: {
        sections: [
          expect.objectContaining({ yPosition: 0, xOffset: 0, chordwisePanels: 12, spanwisePanels: 8 }),
          expect.objectContaining({ yPosition: 2, xOffset: expect.closeTo(2 * Math.tan(10 * Math.PI / 180), 5) }),
        ],
      },
    });
    expect(await designDocumentImporter.validate(imported)).toEqual({ valid: true });
  });

  it("accepts the populated document used to initialize the application", async () => {
    const imported = await designDocumentImporter.parse(await designDocumentExporter.export({
      schemaVersion: 6,
      name: "LongRange UAV",
      airfoils,
      polars: airfoilPolars,
      airfoilAnalysisRuns: [{
        id: "run-initial-polars",
        name: "Initial Polar analysis",
        airfoilIds: Array.from(new Set(airfoilPolars.map((polar) => polar.airfoilId))),
        polarIds: airfoilPolars.map((polar) => polar.id),
        createdAt: "2026-06-21T00:00:00.000Z",
        reynolds: 300000,
        mach: 0.04,
        alphaStart: -6,
        alphaEnd: 18,
        alphaStep: 2,
        status: "complete",
      }],
      aircraft: aircraftGeometry,
      analysisCases,
      analysisResults: [analysisResult],
      carbonMaterials: [],
      structuralDesigns: [],
      structuralResults: [],
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({ valid: true });
  });

  it("validates aerodynamic span distribution coordinates and values", async () => {
    const analysisCase = { id: "case-1", name: "Cruise", method: "VLM", alphaStart: 4, alphaEnd: 4, alphaStep: 1, speed: 20, altitude: 0, reynolds: 300000, geometryId: document.aircraft.id, status: "completed" };
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      analysisCases: [analysisCase],
      analysisResults: [{
        id: "result-1", caseId: analysisCase.id, clMax: 0.5, cdMin: 0.03, maxLD: 16, cm0: -0.04, status: "completed",
        rows: [{
          caseId: analysisCase.id, alpha: 4, cl: 0.5, cd: 0.03, cm: -0.04, ld: 16, status: "completed",
          spanwise: { axis: { key: "semi-span", unit: "m" }, reference: { side: "right", origin: "centerline", alphaDegrees: 4, speed: 20, density: 1.225, elasticAxisChordFraction: 0.35 }, samples: [{ position: "bad", values: { liftPerLength: 100 } }] },
        }],
      }],
    }));

    const validation = await designDocumentImporter.validate(imported);

    expect(validation).toMatchObject({ valid: false });
    if (!validation.valid) expect(validation.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ["analysisResults", "0", "rows", "0", "spanwise", "samples", "0", "position"] }),
      expect.objectContaining({ path: ["analysisResults", "0", "rows", "0", "spanwise", "samples", "0", "values", "dragPerLength"] }),
    ]));
  });

  it("migrates version 3 interpolation stations to constant-length tube sections", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      schemaVersion: 3,
      structuralDesigns: [{
        id: "spar-1", name: "Main spar", loadCases: [],
        stations: [
          { id: "root", yPosition: 0, outerDiameter: 0.08, plies: [] },
          { id: "mid", yPosition: 0.8, outerDiameter: 0.06, plies: [] },
          { id: "tip", yPosition: 1.6, outerDiameter: 0.04, plies: [] },
        ],
      }],
    }));

    expect(imported).toMatchObject({
      schemaVersion: 6,
      structuralDesigns: [{
        id: "spar-1",
        sections: [
          expect.objectContaining({ id: "root", length: 0.4, outerDiameter: 0.08 }),
          expect.objectContaining({ id: "mid", length: 0.8, outerDiameter: 0.06 }),
          expect.objectContaining({ id: "tip", length: 0.4, outerDiameter: 0.04 }),
        ],
      }],
    });
    expect("stations" in imported.structuralDesigns[0]).toBe(false);
  });

  it("rejects a file without the design document schema", async () => {
    const imported = await designDocumentImporter.parse('{"name":"Missing schema"}');

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["schemaVersion"], message: "対応していない設計ファイルのバージョンです。", severity: "error" }),
      ]),
    });
  });

  it("rejects malformed document structures with field paths", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      polars: undefined,
      aircraft: { ...document.aircraft, span: "four" },
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["polars"], severity: "error" }),
        expect.objectContaining({ path: ["aircraft", "span"], severity: "error" }),
      ]),
    });
  });

  it("validates optional conceptual design requirements when present", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      conceptualDesign: { grossMass: 100, cruiseSpeed: 0, maximumWingspan: 30, groundHeight: 1, sustainablePower: 250 },
    }));

    const validation = await designDocumentImporter.validate(imported);

    expect(validation).toMatchObject({ valid: false });
    if (!validation.valid) expect(validation.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ["conceptualDesign", "cruiseSpeed"] }),
    ]));
  });

  it("rejects invalid partial-ply angle and upper/lower width", async () => {
    const material = { id: "carbon", name: "Carbon", e1: 120e9, e2: 8e9, g12: 4e9, nu12: 0.3, tensileStrength1: 1200e6, compressiveStrength1: 700e6, tensileStrength2: 40e6, compressiveStrength2: 120e6, shearStrength12: 60e6, density: 1550, plyThickness: 0.000125, reductionFactor: 0.8 };
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      carbonMaterials: [material],
      structuralDesigns: [{
        id: "spar", name: "Main spar", loadCases: [],
        sections: [{ id: "root", length: 1, outerDiameter: 0.1, plies: [{ id: "cap", materialId: material.id, angle: 0, count: 1, partialAngle: 120, partialWidth: -0.01 }] }],
      }],
    }));

    const validation = await designDocumentImporter.validate(imported);

    expect(validation).toMatchObject({ valid: false });
    if (!validation.valid) expect(validation.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ["structuralDesigns", "0", "sections", "0", "plies", "0", "partialAngle"] }),
      expect.objectContaining({ path: ["structuralDesigns", "0", "sections", "0", "plies", "0", "partialWidth"] }),
    ]));
  });

  it("distinguishes invalid JSON from schema validation errors", async () => {
    await expect(designDocumentImporter.parse('{"name":')).rejects.toThrow("JSON");
  });

  it("formats validation errors with their document paths", () => {
    expect(formatValidationIssues([
      { path: ["aircraft", "span"], message: "有限の数値である必要があります。", severity: "error" },
      { message: "配列である必要があります。", severity: "error" },
    ])).toBe("aircraft.span: 有限の数値である必要があります。\n配列である必要があります。");
  });

  it("rejects duplicate IDs and unknown airfoil references", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      airfoils: [
        { id: "af-1", name: "First", thicknessRatio: 12, maxCamber: 0, leadingEdgeRadius: 1, trailingEdgeThickness: 0, coordinates: [{ x: 0, upper: 0, lower: 0 }, { x: 0.5, upper: 0.1, lower: -0.1 }, { x: 1, upper: 0, lower: 0 }] },
        { id: "af-1", name: "Duplicate", thicknessRatio: 12, maxCamber: 0, leadingEdgeRadius: 1, trailingEdgeThickness: 0, coordinates: [{ x: 0, upper: 0, lower: 0 }, { x: 0.5, upper: 0.1, lower: -0.1 }, { x: 1, upper: 0, lower: 0 }] },
      ],
      polars: [{ id: "pol-1", airfoilId: "missing-airfoil", caseName: "Test", reynolds: 300000, mach: 0.04, alphaStart: -4, alphaEnd: 12, alphaStep: 2, ncrit: 9, convergedPoints: 9, requestedPoints: 9, status: "complete", points: [] }],
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["airfoils", "1", "id"], severity: "error" }),
        expect.objectContaining({ path: ["polars", "0", "airfoilId"], severity: "error" }),
      ]),
    });
  });

  it("rejects a wing section that references a missing airfoil", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      aircraft: {
        ...document.aircraft,
        sections: [{ id: "section-1", yPosition: 0, chord: 1, xOffset: 0, twist: 0, dihedral: 0, airfoilId: "missing-airfoil", chordwisePanels: 12, spanwisePanels: 8, chordwiseDistribution: "cosine", spanwiseDistribution: "uniform" }],
      },
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["aircraft", "sections", "0", "airfoilId"], severity: "error" }),
      ]),
    });
  });

  it("rejects an XFLR5 tail section that references a missing airfoil", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      aircraft: {
        ...document.aircraft,
        tailSurfaces: [{
          id: "tail-1", name: "Horizontal tail", orientation: "horizontal",
          rootPosition: { x: 4, y: 0, z: 0.2 }, incidence: 0,
          symmetric: true, isDoubleFin: false, isSymmetricFin: false,
          sections: [{
            id: "root", spanPosition: 0, chord: 0.8, xOffset: 0, dihedral: 0, twist: 0,
            leftAirfoilId: "missing-airfoil", rightAirfoilId: "missing-airfoil",
            chordwisePanels: 8, spanwisePanels: 6,
            chordwiseDistribution: "cosine", spanwiseDistribution: "cosine",
          }],
        }],
      },
    }));

    expect(await designDocumentImporter.validate(imported)).toMatchObject({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["aircraft", "tailSurfaces", "0", "sections", "0", "rightAirfoilId"], severity: "error" }),
      ]),
    });
  });

  it("rejects non-integer or out-of-range wing panel counts", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      aircraft: {
        ...document.aircraft,
        sections: [{ id: "section-1", yPosition: 0, chord: 1, xOffset: 0, twist: 0, dihedral: 0, airfoilId: "missing-airfoil", chordwisePanels: 0, spanwisePanels: 2.5, chordwiseDistribution: "cosine", spanwiseDistribution: "uniform" }],
      },
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["aircraft", "sections", "0", "chordwisePanels"], severity: "error" }),
        expect.objectContaining({ path: ["aircraft", "sections", "0", "spanwisePanels"], severity: "error" }),
      ]),
    });
  });

  it("rejects references to missing aircraft geometry and analysis cases", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      analysisCases: [{ id: "case-1", name: "Cruise", method: "LLT", alphaStart: -2, alphaEnd: 8, alphaStep: 2, speed: 20, altitude: 0, reynolds: 300000, geometryId: "missing-geometry", status: "not-run" }],
      analysisResults: [{ id: "result-1", caseId: "missing-case", clMax: 1, cdMin: 0.01, maxLD: 20, cm0: 0, status: "completed", rows: [] }],
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["analysisCases", "0", "geometryId"], severity: "error" }),
        expect.objectContaining({ path: ["analysisResults", "0", "caseId"], severity: "error" }),
      ]),
    });
  });

  it("validates saved aeroelastic result references", async () => {
    const imported = await designDocumentImporter.parse(JSON.stringify({
      ...document,
      aeroelasticResults: [{
        id: "coupled-1",
        createdAt: "2026-08-15T00:00:00.000Z",
        status: "converged",
        reviewStatus: "current",
        structuralDesignId: "missing-structure",
        materialIds: [],
      }],
    }));

    expect(await designDocumentImporter.validate(imported)).toEqual({
      valid: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ["aeroelasticResults", "0", "structuralDesignId"], severity: "error" }),
      ]),
    });
  });
});
