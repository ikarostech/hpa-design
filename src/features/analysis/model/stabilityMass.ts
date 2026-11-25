import { estimatePilotBody } from "./pilotInertia";

/** Coordinates: wing-root leading edge, X aft, Z up, Y=0; SI units. */
export interface StabilityInertia {
  xx: number;
  yy: number;
  zz: number;
  /** Off-diagonal tensor entry -integral(x*z dm), kg m². */
  xz: number;
}

export type PilotPosture = "recumbent" | "upright";

export interface StabilityMassModel {
  /** Entire aircraft excluding the pilot; inertia about its own CG. */
  airframe?: { mass: number; x: number; z: number; inertia?: StabilityInertia };
  /** Fixed body on the center plane; absent height preserves legacy point-mass behavior. */
  pilot: { mass: number; x: number; z: number; height?: number; posture?: PilotPosture;
    /** Optional hip/seat reference. With height, overrides legacy manual body-CG x/z. */
    seat?: { x: number; z: number };
  };
}

export interface StabilityMassProperties {
  mass: number;
  x: number;
  z: number;
  inertia?: StabilityInertia;
}

type CompleteMassModel = StabilityMassModel & { airframe: NonNullable<StabilityMassModel["airframe"]> };

export function stabilityMassErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!record(value) || !record(value.pilot) || (value.airframe !== undefined && !record(value.airframe))) return ["パイロットの質量・位置を入力してください。"];
  if (value.pilot.posture !== undefined && value.pilot.posture !== "recumbent" && value.pilot.posture !== "upright") return ["乗り方はリカンベントまたはアップライトを選択してください。"];
  for (const body of [value.pilot, ...(record(value.airframe) ? [value.airframe] : [])]) {
    if (!finite(body.mass) || body.mass <= 0 || !finite(body.x) || !finite(body.z)) return ["質量は正、重心位置は有限の数値で入力してください。"];
  }
  if (value.pilot.height !== undefined) {
    if (!finite(value.pilot.height) || value.pilot.height <= 0) return ["身長は正の有限の数値 (m) で入力してください。"];
    try { estimatePilotBody(value.pilot.mass as number, value.pilot.height, value.pilot.posture as PilotPosture | undefined); }
    catch { return ["体重・身長から慣性を概算できません。入力値を確認してください。"]; }
  }
  if (value.pilot.seat !== undefined && (!record(value.pilot.seat) || !finite(value.pilot.seat.x) || !finite(value.pilot.seat.z) || value.pilot.height === undefined)) {
    return ["着座位置からの推定には有限の股関節位置X/Zと身長が必要です。"];
  }
  try {
    const pilot = calculatePilotMass(value.pilot as unknown as StabilityMassModel["pilot"]);
    if (![pilot.x, pilot.z].every(Number.isFinite)) return ["身体重心を計算できません。着座位置と身長を確認してください。"];
  } catch { return ["身体モデルを計算できません。入力値を確認してください。"];
  }
  if (!record(value.airframe)) return [];
  const inertiaErrors = stabilityInertiaErrors(value.airframe.inertia);
  if (inertiaErrors.length) return inertiaErrors;
  const result = combineMass(value as unknown as CompleteMassModel);
  return [result.mass, result.x, result.z, ...Object.values(result.inertia ?? {})].every(Number.isFinite)
    ? [] : ["質量・位置が大きすぎて計算できません。"];
}

export function stabilityMassPropertiesErrors(value: unknown): string[] {
  if (value === undefined) return [];
  if (!record(value) || !finite(value.mass) || value.mass <= 0 || !finite(value.x) || !finite(value.z)) return ["全機質量と重心位置が不正です。"];
  return stabilityInertiaErrors(value.inertia);
}

function stabilityInertiaErrors(inertia: unknown): string[] {
  if (inertia !== undefined) {
    if (!record(inertia) || ![inertia.xx, inertia.yy, inertia.zz, inertia.xz].every(finite)) return ["慣性テンソルを有限の数値で入力してください。"];
    const { xx, yy, zz, xz } = inertia as unknown as StabilityInertia;
    // Physical realizability: the second-moment matrix (trace(I)/2)E - I is PSD.
    const a = (yy + zz - xx) / 2;
    const b = (xx + zz - yy) / 2;
    const c = (xx + yy - zz) / 2;
    if (Math.min(xx, yy, zz) <= 0 || Math.min(a, b, c) < 0 || a * c < xz * xz) return ["慣性は正で、主慣性モーメントの三角不等式を満たす必要があります。"];
  }
  return [];
}

export function calculateStabilityMass(model: CompleteMassModel): StabilityMassProperties;
export function calculateStabilityMass(model: StabilityMassModel): StabilityMassProperties | undefined;
export function calculateStabilityMass(model: StabilityMassModel): StabilityMassProperties | undefined {
  const errors = stabilityMassErrors(model);
  if (errors.length || !model) throw new Error(errors.join(" ") || "質量モデルが必要です。");
  return model.airframe ? combineMass({ ...model, airframe: model.airframe }) : undefined;
}

function combineMass(model: CompleteMassModel): StabilityMassProperties {
  const { airframe } = model;
  const pilot = calculatePilotMass(model.pilot);
  const bodyInertia = pilot.inertia;
  const mass = airframe.mass + pilot.mass;
  const reducedMass = airframe.mass * (pilot.mass / mass);
  const dx = pilot.x - airframe.x;
  const dz = pilot.z - airframe.z;
  const result: StabilityMassProperties = {
    mass, x: airframe.x + pilot.mass / mass * dx, z: airframe.z + pilot.mass / mass * dz,
    ...(airframe.inertia ? { inertia: {
      xx: airframe.inertia.xx + (bodyInertia?.xx ?? 0) + reducedMass * dz ** 2,
      yy: airframe.inertia.yy + (bodyInertia?.yy ?? 0) + reducedMass * (dx ** 2 + dz ** 2),
      zz: airframe.inertia.zz + (bodyInertia?.zz ?? 0) + reducedMass * dx ** 2,
      xz: airframe.inertia.xz + (bodyInertia?.xz ?? 0) - reducedMass * dx * dz,
    } } : {}),
  };
  return result;
}

/** Resolve body CG in aircraft coordinates; legacy manual CG remains supported. */
export function calculatePilotMass(pilot: StabilityMassModel["pilot"]): StabilityMassProperties {
  if (![pilot.mass, pilot.x, pilot.z].every(Number.isFinite) || pilot.mass <= 0) throw new Error("パイロット質量・位置が不正です。");
  const body = pilot.height === undefined ? undefined : estimatePilotBody(pilot.mass, pilot.height, pilot.posture);
  if (pilot.seat && (!body || ![pilot.seat.x, pilot.seat.z].every(Number.isFinite))) throw new Error("着座位置と身長が必要です。");
  return { mass: pilot.mass,
    x: pilot.seat ? pilot.seat.x + body!.cg.x : pilot.x,
    z: pilot.seat ? pilot.seat.z + body!.cg.z : pilot.z,
    ...(body ? { inertia: body.inertia } : {}),
  };
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
