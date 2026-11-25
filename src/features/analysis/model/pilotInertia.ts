import type { PilotPosture, StabilityInertia } from "./stabilityMass";

export type PilotBodyPoint = { x: number; y: number; z: number };
type Point = PilotBodyPoint;
type Segment = { fraction: number; start: Point; end: Point; radius: number; sphere?: boolean };
export interface PilotBody {
  /** Positions in metres relative to the hip/seat reference, X aft, Z up. */
  cg: Point;
  segments: { mass: number; start: Point; end: Point; radius: number; sphere?: boolean }[];
  inertia: StabilityInertia;
}

/** Engineering approximation, not a calibrated anthropometric regression.
 * Dimensions below are fractions of standing height; see docs/STABILITY_MASS_MODEL.md.
 * Returns body-CG inertia in aircraft axes (X aft, Z up), kg m².
 */
export function estimatePilotInertia(mass: number, height: number, posture: PilotPosture = "recumbent"): StabilityInertia {
  return estimatePilotBody(mass, height, posture).inertia;
}

export function estimatePilotBody(mass: number, height: number, posture: PilotPosture = "recumbent"): PilotBody {
  if (![mass, height].every((value) => Number.isFinite(value) && value > 0)
    || (posture !== "recumbent" && posture !== "upright")) throw new Error("慣性概算には正の体重・身長と有効な乗り方が必要です。");
  const radians = Math.PI / 180;
  const torsoAngle = (posture === "recumbent" ? 35 : 80) * radians;
  const shankAngle = (posture === "recumbent" ? 35 : 80) * radians;
  const hip = { x: 0, y: 0, z: 0 };
  const shoulder = { x: 0.30 * Math.cos(torsoAngle), y: 0, z: 0.30 * Math.sin(torsoAngle) };
  const head = { x: 0.40 * Math.cos(torsoAngle), y: 0, z: 0.40 * Math.sin(torsoAngle) };
  const segments: Segment[] = [
    { fraction: 0.50, start: hip, end: shoulder, radius: 0.09 },
    { fraction: 0.08, start: head, end: head, radius: 0.065, sphere: true },
  ];
  for (const side of [-1, 1]) {
    const armShoulder = { ...shoulder, y: side * 0.10 };
    const elbow = { x: shoulder.x - 0.16, y: armShoulder.y, z: shoulder.z - 0.10 };
    const hand = { x: elbow.x - 0.16, y: elbow.y, z: elbow.z - 0.06 };
    const legHip = { ...hip, y: side * 0.055 };
    const knee = { x: -0.245 * Math.cos(10 * radians), y: legHip.y, z: -0.245 * Math.sin(10 * radians) };
    const foot = { x: knee.x - 0.246 * Math.cos(shankAngle), y: knee.y, z: knee.z - 0.246 * Math.sin(shankAngle) };
    segments.push(
      { fraction: 0.03, start: armShoulder, end: elbow, radius: 0.025 },
      { fraction: 0.025, start: elbow, end: hand, radius: 0.025 },
      { fraction: 0.10, start: legHip, end: knee, radius: 0.045 },
      { fraction: 0.055, start: knee, end: foot, radius: 0.03 },
    );
  }
  const bodies = segments.map((segment) => ({ ...segment, center: {
    x: (segment.start.x + segment.end.x) / 2,
    y: (segment.start.y + segment.end.y) / 2,
    z: (segment.start.z + segment.end.z) / 2,
  } }));
  const cg = bodies.reduce((sum, body) => ({
    x: sum.x + body.fraction * body.center.x,
    y: sum.y + body.fraction * body.center.y,
    z: sum.z + body.fraction * body.center.z,
  }), { x: 0, y: 0, z: 0 });
  const inertia = { xx: 0, yy: 0, zz: 0, xz: 0 };
  for (const body of bodies) {
    const dx = body.end.x - body.start.x;
    const dz = body.end.z - body.start.z;
    const lengthSquared = dx * dx + dz * dz;
    const axial = body.sphere ? 0.4 * body.radius ** 2 : body.radius ** 2 / 2;
    const transverse = body.sphere ? axial : (lengthSquared + 3 * body.radius ** 2) / 12;
    const orientation = lengthSquared ? (axial - transverse) / lengthSquared : 0;
    const x = body.center.x - cg.x;
    const y = body.center.y - cg.y;
    const z = body.center.z - cg.z;
    inertia.xx += body.fraction * (transverse + orientation * dx * dx + y * y + z * z);
    inertia.yy += body.fraction * (transverse + x * x + z * z);
    inertia.zz += body.fraction * (transverse + orientation * dz * dz + x * x + y * y);
    inertia.xz += body.fraction * (orientation * dx * dz - x * z);
  }
  const scale = mass * height ** 2;
  for (const key of ["xx", "yy", "zz", "xz"] as const) inertia[key] *= scale;
  if (!Object.values(inertia).every(Number.isFinite) || Math.min(inertia.xx, inertia.yy, inertia.zz) <= 0) {
    throw new Error("体重・身長が大きすぎるか小さすぎて慣性を概算できません。");
  }
  const scalePoint = (point: Point): Point => ({ x: point.x * height, y: point.y * height, z: point.z * height });
  return {
    cg: scalePoint(cg), inertia,
    segments: segments.map(({ fraction, start, end, radius, sphere }) => ({
      mass: mass * fraction, start: scalePoint(start), end: scalePoint(end), radius: radius * height, ...(sphere ? { sphere } : {}),
    })),
  };
}
