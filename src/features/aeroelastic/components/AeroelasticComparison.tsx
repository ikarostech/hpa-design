import { Card, CardBody, CardHeader } from "../../../shared/ui/Card";
import type { StaticAeroelasticResult } from "../services/staticAeroelasticSolver";

const colors = ["#2563eb", "#0f766e", "#dc2626", "#7c3aed"];

export function AeroelasticComparison({ results }: { results: readonly StaticAeroelasticResult[] }) {
  const points = results.flatMap((result) => result.structuralResult.points);
  const maxY = Math.max(1, ...points.map((point) => point.yPosition));
  const min = Math.min(0, ...points.map((point) => point.deflection * 1000));
  const max = Math.max(0, ...points.map((point) => point.deflection * 1000));
  const range = max - min || 1;
  return <Card aria-label="連成結果の比較"><CardHeader><h2 className="font-semibold">連成結果の比較</h2><p className="mt-1 text-sm text-slate-500">チェックした保存済み結果の条件とたわみを比較します。主結果の詳細は下に表示します。</p></CardHeader><CardBody>
    {!results.length ? <p className="text-sm text-slate-500">結果一覧の「表示」を選んでください。</p> : <>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="px-2 py-2">結果</th><th>速度</th><th>迎角</th><th>最大たわみ</th><th>最大ねじれ</th></tr></thead><tbody>{results.map((result, index) => <tr key={result.id} className="border-t"><td className="px-2 py-2" style={{ color: colors[index % colors.length] }}>{result.id}</td><td>{result.speed.toFixed(2)} m/s</td><td>{result.alphaDegrees.toFixed(2)}°</td><td>{(result.structuralResult.summary.maxDeflection * 1000).toFixed(1)} mm</td><td>{result.structuralResult.summary.maxTwist.toFixed(2)}°</td></tr>)}</tbody></table></div>
      <p className="mt-3 text-xs text-slate-500">横軸: 半翼幅 (m) / 縦軸: たわみ (mm)</p>
      <svg role="img" aria-label="連成結果のたわみ比較" viewBox="0 0 800 220" className="h-64 w-full">
        <line x1="45" y1="185" x2="760" y2="185" stroke="#cbd5e1" />
        <line x1="45" y1="35" x2="45" y2="185" stroke="#cbd5e1" />
        <text x="8" y="35" fontSize="12" fill="#64748b">{max.toFixed(1)}</text><text x="8" y="185" fontSize="12" fill="#64748b">{min.toFixed(1)}</text>
        <text x="45" y="208" fontSize="12" fill="#64748b">0 m</text><text x="760" y="208" textAnchor="end" fontSize="12" fill="#64748b">{maxY.toFixed(2)} m</text>
        {results.map((result, index) => <polyline key={result.id} aria-label={result.id} fill="none" stroke={colors[index % colors.length]} strokeWidth="2" points={result.structuralResult.points.map((point) => `${45 + point.yPosition / maxY * 715},${185 - (point.deflection * 1000 - min) / range * 150}`).join(" ")} />)}
      </svg>
    </>}
  </CardBody></Card>;
}
