import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PilotPreview } from "./PilotPreview";
import { calculatePilotMass } from "../../features/analysis/model/stabilityMass";

afterEach(cleanup);

describe("PilotPreview", () => {
  it("draws the calculated CG and shared segment geometry at the seat reference", () => {
    const pilot = { mass: 60, height: 1.7, x: 99, z: 99, seat: { x: 1, z: -1 } };
    const { rerender } = render(<PilotPreview model={{ pilot }} />);
    const cg = calculatePilotMass(pilot);
    expect(Number(screen.getByLabelText("身体重心").getAttribute("data-world-x"))).toBeCloseTo(cg.x, 10);
    expect(Number(screen.getByLabelText("身体重心").getAttribute("data-world-z"))).toBeCloseTo(cg.z, 10);
    expect(screen.getByLabelText("着座基準").getAttribute("data-world-x")).toBe("1");
    const pose = screen.getByLabelText("身体姿勢").getAttribute("points");
    rerender(<PilotPreview model={{ pilot: { ...pilot, posture: "upright" } }} />);
    expect(screen.getByLabelText("身体姿勢").getAttribute("points")).not.toBe(pose);
    expect(Number(screen.getByLabelText("身体重心").getAttribute("data-world-x"))).not.toBe(cg.x);
    expect(screen.getByLabelText("着座基準").getAttribute("data-world-x")).toBe("1");
  });
  const model = { airframe: { mass: 40, x: 0, z: 0 }, pilot: { mass: 60, x: 1, z: -1 } };
  it("shows only the pilot position in the side view", () => {
    render(<PilotPreview model={model} />);
    const side = within(screen.getByRole("group", { name: "側面図" }));
    const pilot = side.getByLabelText("身体重心");
    expect(Number.isFinite(Number(pilot.getAttribute("cx")))).toBe(true);
    expect(side.queryByLabelText("機体単体重心")).toBeNull();
    expect(side.queryByLabelText("全機重心")).toBeNull();
    expect(screen.queryByRole("group", { name: "上面図" })).toBeNull();
  });
  it("changes the drawn body pose and responds to edited seating coordinates", () => {
    const { rerender } = render(<PilotPreview model={model} />);
    const pose = screen.getByLabelText("身体姿勢").getAttribute("points");
    rerender(<PilotPreview model={{ ...model, pilot: { ...model.pilot, posture: "upright" } }} />);
    expect(screen.getByLabelText("身体姿勢").getAttribute("points")).not.toBe(pose);
    const before = screen.getAllByLabelText("身体重心")[0].getAttribute("cx");
    rerender(<PilotPreview model={{ ...model, pilot: { ...model.pilot, x: 2 } }} />);
    expect(screen.getAllByLabelText("身体重心")[0].getAttribute("cx")).not.toBe(before);
  });
  it("does not draw invalid coordinates as a valid CG", () => {
    const { container } = render(<PilotPreview model={{ ...model, pilot: { ...model.pilot, x: NaN } }} />);
    expect(screen.queryByLabelText("全機重心")).toBeNull();
    expect(screen.getByText(/位置を入力/)).toBeTruthy();
    expect(container.querySelector("svg")?.outerHTML).not.toMatch(/NaN|Infinity/);
  });
});
