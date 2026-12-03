import type { InspectorState } from "../../../shared/model";
import { InspectorDrawer } from "../../../shared/ui/inspector/InspectorDrawer";
import { Select } from "@/shared/ui/FormControls";
import { useMemo, useState } from "react";
import { ResultHistoryTable } from "../../../shared/ui/table/ResultHistoryTable";
import { useResultView } from "../../../shared/ui/table/useResultView";
import { RowActions } from "../../../shared/ui/table/RowActions";
import { Card, CardBody, CardHeader } from "../../../shared/ui/Card";
import { MetricCard } from "../../../shared/ui/MetricCard";
import type { StructuralAnalysisResult } from "../model/types";
import { createStructuralResultCsv, createStructuralSummary } from "../services/structuralLoadService";
import { StructuralPropertiesCharts } from "./StructuralPropertiesCharts";
import { formatStructuralNumber, StructuralResultChart } from "./StructuralResultChart";

type ResultQuantity = "shearForce" | "bendingMoment" | "torque" | "deflection" | "twist" | "minReserveFactor";

export function StructuralResultsTab({ results, result, onSelectResult }: {
  results: readonly StructuralAnalysisResult[];
  result: StructuralAnalysisResult | undefined;
  onSelectResult: (id: string) => void;
}) {
  const [inspector, setInspector] = useState<InspectorState<string>>({ open: false, mode: "detail", targetId: null });
  const detail = results.find((item) => item.id === inspector.targetId);
  const [quantity, setQuantity] = useState<ResultQuantity>("bendingMoment");
  const view = useResultView(results.map((item) => item.id), result?.id);
  const chart = useMemo(
    () => result?.points.map((point) => ({ x: point.yPosition, value: point[quantity] })) ?? [],
    [quantity, result],
  );
  const sampledPoints = result?.points.filter((_, index) => index % Math.max(1, Math.floor(result.points.length / 30)) === 0) ?? [];

  if (!result) {
    return <Card><CardBody><p className="text-sm text-slate-500">構造解析結果はまだありません。解析済みの結果が保存されると、ここに表示されます。</p></CardBody></Card>;
  }

  return <div className="space-y-5">
    <ResultHistoryTable title="構造解析結果一覧" items={results} getId={(item) => item.id} getLabel={resultLabel}
      view={{ ...view, setPrimary: (id) => { view.setPrimary(id); onSelectResult(id); } }}
      headers={<><th>最大たわみ (mm)</th><th>最小安全率（概要）</th></>}
      renderCells={(item) => <><td>{(item.summary.maxDeflection * 1000).toFixed(1)}</td><td>{formatStructuralNumber(item.summary.minReserveFactor, 2)}</td></>}
      renderActions={(item) => <RowActions entityLabel={resultLabel(item)} detail={{ onAction: () => setInspector({ open: true, mode: "detail", targetId: item.id }) }} export={{ options: [
        { key: "csv", label: "CSV", onAction: () => download(`${item.designSnapshot.name}.csv`, "text/csv;charset=utf-8", createStructuralResultCsv(item)) },
        { key: "markdown", label: "Markdown", onAction: () => download(`${item.designSnapshot.name}.md`, "text/markdown;charset=utf-8", createStructuralSummary(item)) },
      ] }} />} />
    <InspectorDrawer open={inspector.open && Boolean(detail)} title="構造解析結果詳細" subtitle={detail ? resultLabel(detail) : undefined} closeLabel="構造解析結果詳細を閉じる" backLabel="構造解析結果一覧に戻る" onClose={() => setInspector((current) => ({ ...current, open: false }))}>
      {detail ? <dl className="space-y-3 text-sm"><dt className="text-slate-500">構造案</dt><dd>{detail.designSnapshot.name}</dd><dt className="text-slate-500">荷重ケース</dt><dd>{detail.loadCaseSnapshot.name}</dd><dt className="text-slate-500">最大たわみ</dt><dd>{(detail.summary.maxDeflection * 1000).toFixed(1)} mm</dd><dt className="text-slate-500">最大ねじれ</dt><dd>{detail.summary.maxTwist.toFixed(2)}°</dd><dt className="text-slate-500">最小安全率</dt><dd>{formatStructuralNumber(detail.summary.minReserveFactor, 2)}</dd></dl> : null}
    </InspectorDrawer>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <MetricCard label="最小安全率" value={formatStructuralNumber(result.summary.minReserveFactor, 2)} detail={`${result.summary.governingPosition.toFixed(2)} m / ${displayFailureMode(result.summary.governingMode)}`} />
      <MetricCard label="最大たわみ" value={`${(result.summary.maxDeflection * 1000).toFixed(1)} mm`} />
      <MetricCard label="最大ねじれ" value={`${result.summary.maxTwist.toFixed(2)}°`} />
      <MetricCard label="パイプ重量" value={`${result.summary.mass.toFixed(3)} kg`} detail="片翼" />
      <MetricCard label="支配ケース" value={result.summary.governingLoadCase} detail={statusLabel(result.status)} />
    </div>
    <section className="rounded-md border border-amber-200 bg-amber-50 p-3" aria-label="解析の適用範囲">
      <p className="text-sm font-medium text-amber-900">解析の適用範囲</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">
        {(result.summary.analysisWarnings ?? ["線形積層理論によるHashin初期層破壊評価です。"]).map((warning) => <li key={warning}>{warning}</li>)}
      </ul>
    </section>
    <Card>
      <CardHeader>
        <h2 className="font-semibold">パイプ固有特性</h2>
        <p className="mt-1 text-xs text-slate-500">積層の剛性分担、引張・圧縮、曲げ・ねじりを組み合わせたHashin初期層破壊と、薄肉円管の弾性安定性を評価します。</p>
      </CardHeader>
      <CardBody><StructuralPropertiesCharts result={result} /></CardBody>
    </Card>
    <Card>
      <CardHeader><h2 className="font-semibold">パイプ特性一覧</h2></CardHeader>
      <CardBody><div className="max-h-96 overflow-auto"><table className="w-full min-w-[900px] text-left text-sm">
        <thead className="sticky top-0 bg-white text-xs text-slate-500"><tr><th className="px-2 py-2">Y</th><th>外径</th><th>板厚</th><th>曲げ剛性 EI</th><th>ねじり剛性 GJ</th><th>曲げ耐荷重</th><th>ねじり耐荷重</th><th>線密度</th></tr></thead>
        <tbody>{sampledPoints.map((point) => <tr key={point.yPosition} className="border-t"><td className="px-2 py-2">{point.yPosition.toFixed(3)} m</td><td>{(point.outerDiameter * 1000).toFixed(1)} mm</td><td>{(point.thickness * 1000).toFixed(2)} mm</td><td>{point.ei.toExponential(3)} Nm²</td><td>{point.gj.toExponential(3)} Nm²</td><td>{formatOptional(point.bendingMomentCapacity, "Nm")}</td><td>{formatOptional(point.torqueCapacity, "Nm")}</td><td>{point.linearMass.toFixed(3)} kg/m</td></tr>)}</tbody>
      </table></div></CardBody>
    </Card>
    <Card>
      <CardHeader className="flex items-center justify-between">
        <h2 className="font-semibold">荷重ケース応答</h2>
        <Select aria-label="表示量" value={quantity} onChange={(event) => setQuantity(event.target.value as ResultQuantity)} className="h-8 rounded border bg-white text-sm">
          <option value="shearForce">せん断力</option><option value="bendingMoment">曲げモーメント</option><option value="torque">ねじりモーメント</option><option value="deflection">たわみ</option><option value="twist">ねじれ</option><option value="minReserveFactor">安全率</option>
        </Select>
      </CardHeader>
      <CardBody><StructuralResultChart points={chart} series={results.filter((item) => view.state.displayedResultIds.includes(item.id)).map((item) => ({ id: item.id, label: resultLabel(item), points: item.points.map((point) => ({ x: point.yPosition, value: quantity === "deflection" ? point.deflection * 1000 : point[quantity] })) }))} label={quantityLabel[quantity]} unit={quantityUnit[quantity]} /></CardBody>
    </Card>
    <Card>
      <CardHeader><h2 className="font-semibold">荷重応答一覧</h2></CardHeader>
      <CardBody><div className="max-h-96 overflow-auto"><table className="w-full min-w-[1100px] text-left text-sm">
        <thead className="sticky top-0 bg-white text-xs text-slate-500"><tr><th className="px-2 py-2">Y (m)</th><th>荷重 (N/m)</th><th>せん断力 (N)</th><th>曲げ (Nm)</th><th>たわみ</th><th>ねじれ</th><th>軸応力</th><th>せん断応力</th><th>安全率</th><th>局部座屈安全率</th><th>Brazier安全率</th><th>判定</th></tr></thead>
        <tbody>{sampledPoints.map((point) => <tr key={point.yPosition} className="border-t"><td className="px-2 py-2">{point.yPosition.toFixed(3)}</td><td>{point.distributedLoad.toFixed(1)}</td><td>{point.shearForce.toFixed(1)}</td><td>{point.bendingMoment.toFixed(1)}</td><td>{(point.deflection * 1000).toFixed(2)} mm</td><td>{point.twist.toFixed(3)}°</td><td>{(point.axialStress / 1e6).toFixed(1)} MPa</td><td>{(point.shearStress / 1e6).toFixed(1)} MPa</td><td>{formatStructuralNumber(point.minReserveFactor, 2)}</td><td>{formatOptionalNumber(point.localBucklingReserveFactor)}</td><td>{formatOptionalNumber(point.brazierReserveFactor)}</td><td>{displayFailureMode(point.criticalMode)}</td></tr>)}</tbody>
      </table></div></CardBody>
    </Card>
  </div>;
}

function formatOptional(value: number | undefined, unit: string) {
  return Number.isFinite(value) ? `${value!.toFixed(1)} ${unit}` : "—";
}

function formatOptionalNumber(value: number | undefined) {
  return value === undefined ? "-" : formatStructuralNumber(value, 2);
}

function statusLabel(status: "not-run" | "completed" | "needs-review") {
  return status === "completed" ? "完了" : status === "needs-review" ? "要確認" : "未実行";
}

function displayFailureMode(mode: string) {
  return mode === "Excel準拠曲げ" ? "曲げ" : mode;
}

function download(fileName: string, mimeType: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const quantityLabel: Record<ResultQuantity, string> = { shearForce: "せん断力 (N)", bendingMoment: "曲げモーメント (Nm)", torque: "ねじりモーメント (Nm)", deflection: "たわみ (mm)", twist: "ねじれ (°)", minReserveFactor: "安全率" };
const quantityUnit: Record<ResultQuantity, string> = { shearForce: "N", bendingMoment: "Nm", torque: "Nm", deflection: "mm", twist: "°", minReserveFactor: "" };
function resultLabel(result: StructuralAnalysisResult) { return `${result.loadCaseSnapshot.name} / ${new Date(result.createdAt).toLocaleString("ja-JP")} / ${result.id}`; }
