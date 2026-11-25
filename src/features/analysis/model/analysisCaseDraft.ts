import type { AnalysisCase, AnalysisMethod } from "./types";
import { stabilityShapeErrors } from "./stabilityShape";
import { stabilityMassErrors } from "./stabilityMass";

export type AnalysisCaseDraft = Omit<AnalysisCase, "id" | "status">;

export type AnalysisCaseDraftValidation =
  | { valid: true; errors: {} }
  | { valid: false; errors: Partial<Record<keyof AnalysisCaseDraft, string>> };

export function createAnalysisCaseDraft(analysisCase: AnalysisCase): AnalysisCaseDraft {
  const { id: _id, status: _status, ...draft } = analysisCase;
  return structuredClone(draft);
}

export function validateAnalysisCaseDraft(
  draft: AnalysisCaseDraft,
  geometryIds: ReadonlySet<string>,
): AnalysisCaseDraftValidation {
  const errors: Partial<Record<keyof AnalysisCaseDraft, string>> = {};
  const massErrors = stabilityMassErrors(draft.massModel);
  if (draft.massModel && draft.scope !== "aircraft") massErrors.push("質量モデルは全機安定性解析で使用してください。");
  if (massErrors.length) errors.massModel = massErrors.join(" ");
  if (!draft.name.trim()) errors.name = "Enter a case name.";
  if (!isAnalysisMethod(draft.method)) errors.method = "Choose LLT or VLM.";
  if (draft.scope !== undefined && draft.scope !== "wing" && draft.scope !== "aircraft") errors.scope = "Choose wing or whole aircraft.";
  if (draft.scope === "aircraft" && draft.method !== "VLM") errors.method = "Whole-aircraft analysis requires VLM.";
  if (draft.beta !== undefined && !Number.isFinite(draft.beta)) errors.beta = "Enter a finite sideslip angle.";
  if (draft.cgX !== undefined && !Number.isFinite(draft.cgX)) errors.cgX = "Enter a finite center-of-gravity position.";
  if (draft.cgZ !== undefined && !Number.isFinite(draft.cgZ)) errors.cgZ = "Enter a finite vertical center-of-gravity position.";
  const shapeErrors = stabilityShapeErrors(draft.stabilityShape);
  if (draft.scope !== "aircraft" && draft.stabilityShape && draft.stabilityShape.kind !== "rigid") shapeErrors.push("変形形状は全機安定性解析で使用してください。");
  if (shapeErrors.length) errors.stabilityShape = shapeErrors.join(" ");
  if (draft.stabilityShape?.kind === "fsi" && Math.abs(draft.speed - draft.stabilityShape.speed) > 1e-6) errors.speed = "FSI形状と解析速度を一致させてください。";
  if (!Number.isFinite(draft.alphaStart)) errors.alphaStart = "Enter a finite start angle.";
  if (!Number.isFinite(draft.alphaEnd) || draft.alphaEnd < draft.alphaStart) errors.alphaEnd = "End angle must be at least the start angle.";
  if (!Number.isFinite(draft.alphaStep) || draft.alphaStep <= 0) errors.alphaStep = "Angle step must be positive.";
  if (!Number.isFinite(draft.speed) || draft.speed <= 0) errors.speed = "Speed must be positive.";
  if (!Number.isFinite(draft.altitude) || draft.altitude < 0) errors.altitude = "Altitude cannot be negative.";
  if (!Number.isFinite(draft.reynolds) || draft.reynolds <= 0) errors.reynolds = "Reynolds number must be positive.";
  if (!geometryIds.has(draft.geometryId)) errors.geometryId = "Select an available aircraft geometry.";
  return Object.keys(errors).length ? { valid: false, errors } : { valid: true, errors: {} };
}

export function createAnalysisCase(id: string, draft: AnalysisCaseDraft): AnalysisCase {
  return { id, ...structuredClone(draft), name: draft.name.trim(), status: "not-run" };
}

export function updateAnalysisCase(current: AnalysisCase, draft: AnalysisCaseDraft): AnalysisCase {
  const next = { ...current, ...structuredClone(draft), name: draft.name.trim() };
  return hasAnalysisInputsChanged(current, next) ? { ...next, status: "needs-review" } : next;
}

function hasAnalysisInputsChanged(left: AnalysisCase, right: AnalysisCase) {
  return ([...new Set([...Object.keys(createAnalysisCaseDraft(left)), ...Object.keys(createAnalysisCaseDraft(right))])] as Array<keyof AnalysisCaseDraft>)
    .some((key) => JSON.stringify(left[key]) !== JSON.stringify(right[key]));
}

function isAnalysisMethod(method: string): method is AnalysisMethod {
  return method === "LLT" || method === "VLM";
}
