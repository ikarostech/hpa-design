import { describe, expect, it } from "vitest";
import { calculatePilotMass, calculateStabilityMass, stabilityMassErrors } from "./stabilityMass";
import { estimatePilotBody, estimatePilotInertia } from "./pilotInertia";

describe("pilot-inclusive stability mass", () => {
  it("uses seat-based body CG and inertia for whole-aircraft mass properties", () => {
    const pilot = { mass: 60, height: 1.7, x: 99, z: 99, seat: { x: 1, z: -1 } };
    const body = estimatePilotBody(60, 1.7);
    const resolved = calculatePilotMass(pilot);
    expect(resolved.x).toBeCloseTo(1 + body.cg.x, 10);
    expect(resolved.z).toBeCloseTo(-1 + body.cg.z, 10);
    expect(resolved.inertia).toEqual(body.inertia);
    const airframe = { mass: 40, x: 0, z: 0, inertia: { xx: 100, yy: 80, zz: 120, xz: 10 } };
    const result = calculateStabilityMass({ airframe, pilot });
    const manual = calculateStabilityMass({ airframe, pilot: { ...pilot, seat: undefined, x: resolved.x, z: resolved.z } });
    expect(result).toEqual(manual);
    expect(calculateStabilityMass({ airframe, pilot: { ...pilot, posture: "upright" } }).x).not.toBe(result.x);
    const moved = calculatePilotMass({ ...pilot, seat: { x: 3, z: 4 } });
    expect(moved.x - resolved.x).toBeCloseTo(2, 10);
    expect(moved.z - resolved.z).toBeCloseTo(5, 10);
    expect(moved.inertia).toEqual(resolved.inertia);
  });
  it("rejects malformed seat references and seat models without height", () => {
    for (const seat of [null, {}, { x: NaN, z: 0 }, { x: 0, z: Infinity }, { x: "0", z: 0 }]) {
      expect(stabilityMassErrors({ pilot: { mass: 60, height: 1.7, x: 0, z: 0, seat } }).length).toBeGreaterThan(0);
    }
    expect(stabilityMassErrors({ pilot: { mass: 60, x: 0, z: 0, seat: { x: 0, z: 0 } } }).length).toBeGreaterThan(0);
  });
  it("accepts pilot-only inputs without inventing whole-aircraft mass properties", () => {
    const pilotOnly = { pilot: { mass: 60, x: 1, z: -1, posture: "upright" as const } };
    expect(stabilityMassErrors(pilotOnly)).toEqual([]);
    expect(calculateStabilityMass(pilotOnly)).toBeUndefined();
    expect(stabilityMassErrors({ ...pilotOnly, pilot: { ...pilotOnly.pilot, mass: 0 } }).length).toBeGreaterThan(0);
  });
  const model = {
    airframe: { mass: 40, x: 0, z: 0, inertia: { xx: 100, yy: 80, zz: 120, xz: 10 } },
    pilot: { mass: 60, x: 1, z: -2 },
  };
  it("adds body-CG inertia to the translated mass properties without moving the specified CG", () => {
    const pilot = { ...model.pilot, height: 1.7, posture: "upright" as const };
    const result = calculateStabilityMass({ ...model, pilot });
    const pointMass = calculateStabilityMass(model);
    const body = estimatePilotInertia(60, 1.7, "upright");
    expect(result.mass).toBe(pointMass.mass);
    expect(result.x).toBe(pointMass.x);
    expect(result.z).toBe(pointMass.z);
    for (const key of ["xx", "yy", "zz", "xz"] as const) {
      expect(result.inertia![key]).toBeCloseTo(pointMass.inertia![key] + body[key], 10);
    }
    expect(calculateStabilityMass({ ...model, pilot, airframe: { mass: 40, x: 0, z: 0 } }).inertia).toBeUndefined();
  });
  it("validates optional height even for pilot-only settings", () => {
    for (const height of [0, -1, NaN, Infinity, "1.7", Number.MAX_VALUE]) {
      expect(stabilityMassErrors({ pilot: { ...model.pilot, height } }).length).toBeGreaterThan(0);
    }
    expect(stabilityMassErrors({ pilot: { ...model.pilot, height: 1.7 } })).toEqual([]);
  });
  it("accepts both seating postures without estimating a different CG and rejects unknown postures", () => {
    for (const posture of ["recumbent", "upright"] as const) {
      const seated = { ...model, pilot: { ...model.pilot, posture } };
      expect(stabilityMassErrors(seated)).toEqual([]);
      expect(calculateStabilityMass(seated)).toEqual(calculateStabilityMass(model));
    }
    expect(stabilityMassErrors({ ...model, pilot: { ...model.pilot, posture: "standing" } })).not.toEqual([]);
  });
  it("combines CG and inertia about the combined CG using the parallel-axis theorem", () => {
    const result = calculateStabilityMass(model);
    expect(result.mass).toBe(100);
    expect(result.x).toBeCloseTo(0.6);
    expect(result.z).toBeCloseTo(-1.2);
    expect(result.inertia).toEqual({ xx: 196, yy: 200, zz: 144, xz: 58 });
    // XZ is the tensor entry -integral(x*z dm), not the positive product of inertia.
    const shifted = calculateStabilityMass({ airframe: { ...model.airframe, x: 10, z: 3 },
      pilot: { ...model.pilot, x: 11, z: 1 } });
    expect(shifted.inertia).toEqual(result.inertia);
  });
  it("does not invent total inertia when airframe inertia is unknown", () => {
    expect(calculateStabilityMass({ ...model, airframe: { mass: 40, x: 0, z: 0 } }).inertia).toBeUndefined();
    expect(calculateStabilityMass({ ...model, pilot: { ...model.pilot, x: 0, z: 0 } }).inertia).toEqual(model.airframe.inertia);
  });
  it("rejects invalid masses, positions and physically impossible inertia", () => {
    for (const invalid of [null, { ...model, pilot: { ...model.pilot, mass: -1 } },
      { ...model, airframe: { ...model.airframe, mass: Number.MAX_VALUE }, pilot: { ...model.pilot, mass: Number.MAX_VALUE } },
      { ...model, airframe: { ...model.airframe, x: Infinity } },
      { ...model, airframe: { ...model.airframe, inertia: { xx: 1, yy: 1, zz: 9, xz: 0 } } },
      { ...model, airframe: { ...model.airframe, inertia: { xx: 2, yy: 2, zz: 2, xz: 3 } } },
    ]) {
      expect(stabilityMassErrors(invalid).length).toBeGreaterThan(0);
      expect(() => calculateStabilityMass(invalid as typeof model)).toThrow();
    }
  });
});
