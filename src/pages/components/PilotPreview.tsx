import { useId, useMemo } from "react";
import type { AircraftGeometry, AircraftPosition } from "../../features/aircraft/model/types";
import { createAircraftAnalysisMesh } from "../../features/aircraft/model/aircraftMesh";
import type { WingMeshNode } from "../../features/aircraft/model/wingMesh";
import { calculatePilotMass, type StabilityMassModel } from "../../features/analysis/model/stabilityMass";
import { estimatePilotBody } from "../../features/analysis/model/pilotInertia";

type Point = { x: number; y: number };
type Projection = (point: AircraftPosition) => Point;
const postureLabels = { recumbent: "リカンベント", upright: "アップライト" };

export function PilotPreview({ aircraft, model }: { aircraft?: AircraftGeometry; model?: StabilityMassModel }) {
  const gridId = useId();
  const posture = model?.pilot.posture ?? "recumbent";
  const mesh = useMemo(() => {
    try { return aircraft ? createAircraftAnalysisMesh(aircraft) : undefined; }
    catch { return undefined; }
  }, [aircraft]);
  let properties;
  try { properties = model ? calculatePilotMass(model.pilot) : undefined; }
  catch { /* Invalid drafts must not produce NaN coordinates. */ }
  const pilotPosition = properties && Number.isFinite(properties.x) && Number.isFinite(properties.z)
    ? { x: properties.x, y: 0, z: properties.z } : undefined;
  let geometry;
  try { geometry = estimatePilotBody(60, model?.pilot.height ?? 1.7, posture); }
  catch { geometry = estimatePilotBody(60, 1.7, posture); }
  const origin = { x: 0, y: 0, z: 0 };
  const seat = pilotPosition && model?.pilot.seat ? model.pilot.seat : undefined;
  const anchor = seat ?? { x: (pilotPosition?.x ?? 0) - geometry.cg.x, z: (pilotPosition?.z ?? 0) - geometry.cg.z };
  const world = (point: AircraftPosition): AircraftPosition => ({ x: anchor.x + point.x, y: point.y, z: anchor.z + point.z });
  const bodySegments = geometry.segments;
  const body = [bodySegments[0].end, bodySegments[0].start, bodySegments[4].end, bodySegments[5].end].map(world);
  const head = bodySegments[1];
  const seatOutline = [bodySegments[0].end, { x: 0.05, y: 0, z: -0.08 }, { x: -0.15, y: 0, z: -0.08 }].map(world);
  const bounds = [...(mesh?.nodes ?? []), origin, ...bodySegments.flatMap((segment) => [world(segment.start), world(segment.end)])];
  const side = fit(bounds, (point) => ({ x: point.x, y: -point.z }), 65, 265);
  const surfaces = useMemo(() => {
    const groups = new Map<string, { wing: boolean; nodes: WingMeshNode[] }>();
    for (const panel of mesh?.panels ?? []) {
      const key = `${panel.surfaceId}/${panel.side}`;
      if (!groups.has(key)) groups.set(key, { wing: panel.surfaceId === aircraft?.id, nodes: [] });
      groups.get(key)!.nodes.push(...panel.corners);
    }
    return [...groups.entries()].map(([key, surface]) => {
      const vertical = aircraft?.tailSurfaces?.some((tail) => key.startsWith(`${tail.id}/`) && tail.orientation === "vertical");
      const edge = (fraction: number) => [...new Map(surface.nodes.filter((node) => node.chordFraction === fraction)
        .map((node) => [`${node.x}/${node.y}/${node.z}`, node])).values()]
        .sort((a, b) => vertical ? a.z - b.z : Math.abs(a.y) - Math.abs(b.y));
      return { key, wing: surface.wing, outline: [...edge(0), ...edge(1).reverse()] };
    });
  }, [aircraft, mesh]);
  const project = side.project;
  const root = project(origin);
  return <div className="space-y-2">
    <svg role="img" aria-label={`パイロット配置プレビュー（${postureLabels[posture]}）`} viewBox="0 0 900 350" className="max-h-[440px] w-full rounded-md bg-slate-950">
      <defs><pattern id={gridId} width="30" height="30" patternUnits="userSpaceOnUse"><path d="M 30 0 L 0 0 0 30" fill="none" stroke="#1e293b" /></pattern></defs>
      <rect width="900" height="350" fill={`url(#${gridId})`} />
      <text x="24" y="29" fill="#e2e8f0" fontSize="15" fontWeight="600">{postureLabels[posture]} / パイロット配置</text>
      <text x="876" y="29" textAnchor="end" fill="#94a3b8" fontSize="12">前方 ←　X後方 →</text>
      <g role="group" aria-label="側面図">
          <text x="24" y="57" fill="#cbd5e1" fontSize="12">側面図</text>
          {surfaces.map((surface) => <polygon key={surface.key} points={surface.outline.map((corner) => coordinates(project(corner))).join(" ")}
            fill={surface.wing ? "#fbbf2420" : "#818cf830"}
            stroke={surface.wing ? "#fbbf24" : "#a5b4fc"} strokeWidth="1.5" />)}
          <path d={`M ${root.x - 6} ${root.y} h 12 M ${root.x} ${root.y - 6} v 12`} stroke="#94a3b8" />
          <text x={root.x + 9} y={root.y - 9} fill="#94a3b8" fontSize="10">主翼根元前縁 (0, 0)</text>
            <polyline points={seatOutline.map((point) => coordinates(project(point))).join(" ")} fill="none" stroke="#a78bfa" strokeWidth="5" strokeLinecap="round" />
            <polyline aria-label="身体姿勢" points={body.map((point) => coordinates(project(point))).join(" ")} fill="none" stroke="#7dd3fc" strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" />
            {bodySegments.filter((segment) => !segment.sphere).map((segment, index) => <line key={index}
              x1={project(world(segment.start)).x} y1={project(world(segment.start)).y}
              x2={project(world(segment.end)).x} y2={project(world(segment.end)).y}
              stroke="#7dd3fc" strokeOpacity="0.65" strokeWidth={2 * segment.radius * side.scale} strokeLinecap="round" />)}
            <circle cx={project(world(head.start)).x} cy={project(world(head.start)).y} r={head.radius * side.scale} fill="#bae6fd" />
            {seat ? <path aria-label="着座基準" data-world-x={seat.x} data-world-z={seat.z}
              d={`M ${project(world(origin)).x - 6} ${project(world(origin)).y} h 12 M ${project(world(origin)).x} ${project(world(origin)).y - 6} v 12`} stroke="#f472b6" strokeWidth="2" /> : null}
            <path d={`M 26 294 h ${side.scale}`} stroke="#cbd5e1" strokeWidth="2" />
            <text x="26" y="311" fill="#94a3b8" fontSize="10">1 m / Z上方 ↑</text>
          {pilotPosition ? <circle aria-label="身体重心" data-world-x={pilotPosition.x} data-world-z={pilotPosition.z} cx={project(pilotPosition).x} cy={project(pilotPosition).y} r="5" fill="#38bdf8" stroke="#020617" strokeWidth="1.5" /> : null}
      </g>
      <text x="24" y="333" fill="#94a3b8" fontSize="11">黄: 主翼　薄紫: 尾翼　水色: 身体・重心　桃: 着座基準</text>
    </svg>
    {!pilotPosition ? <p className="text-sm text-slate-500">質量モデルを有効にして身体重心の位置を入力すると、機体に対する配置を確認できます。</p> : null}
    {aircraft && !mesh ? <p className="text-sm text-amber-800">機体形状を表示できません。主翼・尾翼の設定を確認してください。</p> : null}
    <p className="text-xs text-slate-500">身体は慣性計算と同じ部位配置で表示します。着座位置からの推定を有効にすると、股関節位置と身長・乗り方から身体重心を求めます。身長を省略した図は1.7 mの参考寸法です。座席は模式図です。</p>
  </div>;
}

function coordinates(point: Point) { return `${point.x},${point.y}`; }
function fit(points: AircraftPosition[], project: Projection, minimumY: number, maximumY: number) {
  const projected = points.map(project);
  const minX = Math.min(-0.3, ...projected.map((point) => point.x));
  const maxX = Math.max(0.3, ...projected.map((point) => point.x));
  const minY = Math.min(-0.3, ...projected.map((point) => point.y));
  const maxY = Math.max(0.3, ...projected.map((point) => point.y));
  const scale = Math.min(740 / Math.max(1, maxX - minX), (maximumY - minimumY - 30) / Math.max(1, maxY - minY));
  return { scale, project: (point: AircraftPosition) => {
    const mapped = project(point);
    return { x: 450 + (mapped.x - (minX + maxX) / 2) * scale, y: (minimumY + maximumY) / 2 + (mapped.y - (minY + maxY) / 2) * scale };
  } };
}
