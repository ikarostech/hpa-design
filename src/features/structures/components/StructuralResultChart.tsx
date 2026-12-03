import { formatChartNumber } from "../../../shared/lib/chartNumber";

export function StructuralResultChart({ points = [], series, label, unit = "" }: { points?: readonly { x: number; value: number }[]; series?: readonly { id: string; label: string; points: readonly { x: number; value: number }[] }[]; label: string; unit?: string }) {
  const lines = series ?? [{ id: "result", label, points }];
  const allPoints = lines.flatMap((line) => [...line.points]).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.value));
  if (!allPoints.length) return <p className="text-sm text-slate-500">表示できるデータがありません。</p>;
  const maxX = Math.max(...allPoints.map((point) => point.x), 1);
  const min = Math.min(...allPoints.map((point) => point.value));
  const max = Math.max(...allPoints.map((point) => point.value));
  const range = max - min || 1;
  const colors = ["#2563eb", "#0f766e", "#dc2626", "#7c3aed"];
  return <div>
    {series ? <div className="mb-2 flex flex-wrap gap-3 text-xs text-slate-600">{lines.map((line, index) => <span key={line.id} style={{ color: colors[index % colors.length] }}>{line.label}</span>)}</div> : null}
    <svg viewBox="0 0 800 220" className="h-64 w-full" role="img" aria-label={label}>
      <line x1="40" y1="190" x2="760" y2="190" stroke="#cbd5e1" />
      <line x1="40" y1="40" x2="40" y2="190" stroke="#cbd5e1" />
      {lines.map((line, index) => <polyline key={line.id} points={line.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.value)).map((point) => `${40 + point.x / maxX * 720},${190 - (point.value - min) / range * 150}`).join(" ")} fill="none" stroke={colors[index % colors.length]} strokeWidth="3" />)}
      <text x="45" y="30" fontSize="12" fill="#64748b">max {formatChartNumber(max)}{unit}</text>
      <text x="760" y="208" textAnchor="end" fontSize="12" fill="#64748b">Y {formatChartNumber(maxX)} m</text>
    </svg>
  </div>;
}

export function formatStructuralNumber(value: number, digits: number) {
  return Number.isFinite(value) ? value.toFixed(digits) : "∞";
}
