import { describe, expect, it } from "vitest";
import { estimatePilotBody, estimatePilotInertia } from "./pilotInertia";
import { stabilityMassPropertiesErrors } from "./stabilityMass";

describe("pilot body inertia estimate", () => {
  it("combines segments at a fixed hip reference and changes CG with posture", () => {
    const reclined = estimatePilotBody(60, 1.7, "recumbent");
    const upright = estimatePilotBody(60, 1.7, "upright");
    expect(reclined.segments.reduce((sum, segment) => sum + segment.mass, 0)).toBeCloseTo(60, 10);
    for (const axis of ["x", "y", "z"] as const) {
      const weighted = reclined.segments.reduce((sum, segment) => sum + segment.mass * (segment.start[axis] + segment.end[axis]) / 2, 0) / 60;
      expect(reclined.cg[axis]).toBeCloseTo(weighted, 10);
      expect(estimatePilotBody(60, 3.4).cg[axis]).toBeCloseTo(2 * reclined.cg[axis], 10);
    }
    expect(upright.cg.x).toBeLessThan(reclined.cg.x);
    expect(upright.cg.z).toBeGreaterThan(reclined.cg.z);
    expect(reclined.cg.y).toBeCloseTo(0, 12);
    expect(reclined.inertia).toEqual(estimatePilotInertia(60, 1.7));
  });
  it("estimates physically realizable body-CG inertia for both postures", () => {
    const recumbent = estimatePilotInertia(60, 1.7, "recumbent");
    const upright = estimatePilotInertia(60, 1.7, "upright");
    for (const inertia of [recumbent, upright]) {
      expect(stabilityMassPropertiesErrors({ mass: 60, x: 0, z: 0, inertia })).toEqual([]);
      for (const key of ["xx", "yy", "zz"] as const) expect(inertia[key]).toBeGreaterThan(0);
      expect(inertia.xz).toBeLessThan(0); // X aft / Z up: torso aft and above legs.
    }
    expect(upright.xx).toBeGreaterThan(recumbent.xx);
    expect(recumbent.zz).toBeGreaterThan(upright.zz);
  });

  it("scales linearly with mass and quadratically with height", () => {
    const base = estimatePilotInertia(60, 1.7, "recumbent");
    const twiceMass = estimatePilotInertia(120, 1.7, "recumbent");
    const twiceHeight = estimatePilotInertia(60, 3.4, "recumbent");
    for (const key of ["xx", "yy", "zz", "xz"] as const) {
      expect(twiceMass[key]).toBeCloseTo(2 * base[key], 10);
      expect(twiceHeight[key]).toBeCloseTo(4 * base[key], 10);
    }
    expect(estimatePilotInertia(60, 1.7)).toEqual(base);
  });

  it("rejects invalid dimensions and non-finite estimates", () => {
    for (const [mass, height] of [[0, 1.7], [-1, 1.7], [60, 0], [60, -1], [60, NaN], [Infinity, 1.7], [60, Number.MAX_VALUE]]) {
      expect(() => estimatePilotInertia(mass, height)).toThrow();
    }
  });
});
