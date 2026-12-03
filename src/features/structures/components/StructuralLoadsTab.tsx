import { ChartTableWorkspace } from "../../../shared/ui/layout/ChartTableWorkspace";
import { Input, Select } from "@/shared/ui/FormControls";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { InspectorMode } from "../../../shared/model";
import type { AircraftGeometry } from "../../aircraft/model/types";
import type { AnalysisResult } from "../../analysis/model/types";
import { Badge } from "../../../shared/ui/Badge";
import { Button } from "../../../shared/ui/Button";
import { Card, CardBody, CardHeader } from "../../../shared/ui/Card";
import { InspectorDrawer } from "../../../shared/ui/inspector/InspectorDrawer";
import { ChartManagementTable } from "../../../shared/ui/table/ChartManagementTable";
import { DeleteConfirmationDialog } from "../../../shared/ui/table/DeleteConfirmationDialog";
import { RowActions } from "../../../shared/ui/table/RowActions";
import { createStructuralId, structuralSpan } from "../model/structuralWorkspace";
import type { StructuralDesign, StructuralLoadCase } from "../model/types";
import { createEllipticalLoadCase, createLoadCaseFromAerodynamicResult } from "../services/structuralLoadService";
import { StructuralLoadComparisonChart } from "./StructuralLoadComparisonChart";

type DeleteTarget =
  | { kind: "load-case"; id: string; label: string }
  | { kind: "distributed-load"; loadCaseId: string; index: number; label: string }
  | { kind: "point-load"; loadCaseId: string; id: string; label: string };

export function StructuralLoadsTab({ design, aircraft, grossMass = 100, aerodynamicResults, onSaveDesign, onRun, runningLoadCaseIds = [], onCancel = () => undefined }: {
  design: StructuralDesign;
  aircraft: AircraftGeometry;
  grossMass?: number;
  aerodynamicResults: readonly AnalysisResult[];
  onSaveDesign: (design: StructuralDesign) => void;
  onRun: (loadCase: StructuralLoadCase) => void;
  runningLoadCaseIds?: readonly string[];
  onCancel?: (loadCaseId: string) => void;
}) {
  const [displayedLoadIds, setDisplayedLoadIds] = useState(() => new Set(design.loadCases.map((loadCase) => loadCase.id)));
  const [detailLoadId, setDetailLoadId] = useState<string | null>(null);
  const [inspectorMode, setInspectorMode] = useState<InspectorMode>("detail");
  const editing = inspectorMode === "edit";
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null);
  const [selectedAerodynamicResultId, setSelectedAerodynamicResultId] = useState<string | null>(aerodynamicResults[0]?.id ?? null);
  const selectedAerodynamicResult = aerodynamicResults.find((result) => result.id === selectedAerodynamicResultId) ?? aerodynamicResults[0];
  const aerodynamicRows = selectedAerodynamicResult?.rows.filter((row) => row.spanwise) ?? [];
  const [selectedAerodynamicAlpha, setSelectedAerodynamicAlpha] = useState<number | null>(() => preferredAerodynamicAlpha(aerodynamicResults[0]));
  const detailLoad = design.loadCases.find((loadCase) => loadCase.id === detailLoadId);
  const displayedLoadCases = design.loadCases.filter((loadCase) => displayedLoadIds.has(loadCase.id));

  useEffect(() => {
    if (!aerodynamicResults.some((result) => result.id === selectedAerodynamicResultId)) setSelectedAerodynamicResultId(aerodynamicResults[0]?.id ?? null);
  }, [aerodynamicResults, selectedAerodynamicResultId]);
  useEffect(() => {
    if (!aerodynamicRows.some((row) => row.alpha === selectedAerodynamicAlpha)) setSelectedAerodynamicAlpha(preferredAerodynamicAlpha(selectedAerodynamicResult));
  }, [aerodynamicRows, selectedAerodynamicAlpha, selectedAerodynamicResult]);
  useEffect(() => {
    setDisplayedLoadIds((current) => new Set([...current].filter((id) => design.loadCases.some((loadCase) => loadCase.id === id))));
    if (detailLoadId && !design.loadCases.some((loadCase) => loadCase.id === detailLoadId)) setDetailLoadId(null);
  }, [design.loadCases, detailLoadId]);

  const update = (id: string, patch: Partial<StructuralLoadCase>) => onSaveDesign({
    ...design,
    loadCases: design.loadCases.map((item) => item.id === id ? { ...item, ...patch, status: "needs-review" } : item),
  });

  const addManual = () => onSaveDesign({
    ...design,
    loadCases: [...design.loadCases, {
      id: createStructuralId("load"),
      name: "手入力荷重",
      source: "manual",
      loadFactor: 1,
      safetyFactor: 1.5,
      distributedLoads: [
        { yPosition: 0, liftPerLength: 100, torquePerLength: 0 },
        { yPosition: structuralSpan(design) || aircraft.span / 2, liftPerLength: 0, torquePerLength: 0 },
      ],
      pointLoads: [],
      status: "not-run",
    }],
  });

  const addElliptical = () => onSaveDesign({
    ...design,
    loadCases: [...design.loadCases, createEllipticalLoadCase({
      aircraft,
      grossMass,
      loadCaseId: createStructuralId("load-elliptical"),
    })],
  });

  const confirmDelete = () => {
    if (!pendingDelete) return;
    if (pendingDelete.kind === "load-case") {
      onSaveDesign({ ...design, loadCases: design.loadCases.filter((item) => item.id !== pendingDelete.id) });
    } else if (pendingDelete.kind === "distributed-load") {
      const loadCase = design.loadCases.find((item) => item.id === pendingDelete.loadCaseId);
      if (loadCase) update(loadCase.id, { distributedLoads: loadCase.distributedLoads.filter((_, index) => index !== pendingDelete.index) });
    } else {
      const loadCase = design.loadCases.find((item) => item.id === pendingDelete.loadCaseId);
      if (loadCase) update(loadCase.id, { pointLoads: loadCase.pointLoads.filter((item) => item.id !== pendingDelete.id) });
    }
    setPendingDelete(null);
  };

  const chart = (
    <Card aria-label="荷重点グラフ">
      <CardHeader>
        <h2 className="font-semibold">荷重点グラフ</h2>
        <p className="mt-1 text-sm text-slate-500">チェックした荷重ケースの分布荷重を重ねて比較します。</p>
      </CardHeader>
      <CardBody><StructuralLoadComparisonChart loadCases={displayedLoadCases} /></CardBody>
    </Card>
  );
  const table = (
    <ChartManagementTable
      title="構造荷重ケース"
      description={`想定重量 ${grossMass.toLocaleString("ja-JP")} kg の楕円分布を初期基準にし、空力荷重と比較します。`}
      headerActions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" aria-label="想定重量から楕円分布を作成" onClick={addElliptical}><Plus size={15} />楕円分布</Button>
          <Button size="sm" variant="secondary" onClick={addManual}><Plus size={15} />手入力</Button>
          {selectedAerodynamicResult ? <>
            <Select aria-label="空力解析結果" value={selectedAerodynamicResult.id} onChange={(event) => { setSelectedAerodynamicResultId(event.target.value); setSelectedAerodynamicAlpha(preferredAerodynamicAlpha(aerodynamicResults.find((result) => result.id === event.target.value))); }} className="h-8 rounded border bg-white text-xs">
              {aerodynamicResults.map((result) => <option key={result.id} value={result.id}>{result.caseSnapshot?.name ?? result.caseId}</option>)}
            </Select>
            {aerodynamicRows.length ? <Select aria-label="空力運用点" value={selectedAerodynamicAlpha ?? ""} onChange={(event) => setSelectedAerodynamicAlpha(Number(event.target.value))} className="h-8 rounded border bg-white text-xs">
              {aerodynamicRows.map((row) => <option key={row.alpha} value={row.alpha}>α {row.alpha.toFixed(1)}° / CL {row.cl.toFixed(3)}</option>)}
            </Select> : null}
            <Button size="sm" onClick={() => onSaveDesign({ ...design, loadCases: [...design.loadCases, createLoadCaseFromAerodynamicResult({ result: selectedAerodynamicResult, aircraft, alphaDegrees: selectedAerodynamicAlpha ?? undefined })] })}><Plus size={15} />空力結果から作成</Button>
          </> : null}
        </div>
      }
      headings={["ケース", "荷重源", "荷重倍数", "安全係数", "最大分布荷重", "状態"]}
      resultView={{
        state: { displayedResultIds: [...displayedLoadIds] },
        show: (id) => setDisplayedLoadIds((current) => new Set([...current, id])),
        hide: (id) => setDisplayedLoadIds((current) => new Set([...current].filter((item) => item !== id))),
      }}
      emptyMessage="荷重ケースを作成してください。"
      rows={design.loadCases.map((loadCase) => {
        const running = runningLoadCaseIds.includes(loadCase.id);
        const runAction = { disabled: running, disabledReason: running ? "解析を実行中です" : undefined, onAction: () => onRun(loadCase) };
        return {
          id: loadCase.id,
          resultId: loadCase.id,
          cells: [
            <span className="font-medium text-slate-900">{loadCase.name}</span>,
            sourceLabel(loadCase.source),
            <Input aria-label={`${loadCase.name}の荷重倍数`} className="h-8 w-20 rounded border" type="number" step="0.1" value={loadCase.loadFactor} onChange={(event) => update(loadCase.id, { loadFactor: Number(event.target.value) })} />,
            <Input aria-label={`${loadCase.name}の安全係数`} className="h-8 w-20 rounded border" type="number" step="0.1" value={loadCase.safetyFactor} onChange={(event) => update(loadCase.id, { safetyFactor: Number(event.target.value) })} />,
            `${Math.max(0, ...loadCase.distributedLoads.map((load) => load.liftPerLength)).toFixed(1)} N/m`,
            <Badge tone={loadCase.status === "completed" ? "green" : loadCase.status === "needs-review" ? "amber" : "slate"}>{statusLabel(loadCase.status)}</Badge>,
          ],
          actions: {
            entityLabel: loadCase.name,
            detail: { active: detailLoadId === loadCase.id && !editing, onAction: () => { setInspectorMode("detail"); setDetailLoadId(loadCase.id); } },
            edit: { onAction: () => { setInspectorMode("edit"); setDetailLoadId(loadCase.id); } },
            run: loadCase.status === "not-run" ? runAction : undefined,
            rerun: loadCase.status !== "not-run" ? runAction : undefined,
            cancel: running ? { onAction: () => onCancel(loadCase.id) } : undefined,
            delete: { onAction: () => setPendingDelete({ kind: "load-case", id: loadCase.id, label: loadCase.name }) },
          },
        };
      })}
    />
  );
  const inspector = (
    <InspectorDrawer open={Boolean(detailLoad)} title={editing ? "構造荷重ケース編集" : "構造荷重ケース詳細"} subtitle={detailLoad?.name} closeLabel="構造荷重ケース詳細を閉じる" backLabel="荷重ケース一覧に戻る" width="wide" onClose={() => setDetailLoadId(null)} footer={!editing ? <div className="flex justify-end"><Button onClick={() => setInspectorMode("edit")}>編集</Button></div> : undefined}>
      <p className="mb-4 text-sm text-slate-500">{editing ? "変更は設計に即時反映されます。" : "閲覧専用です。変更するには「編集」を選んでください。"}</p>
      {detailLoad ? <fieldset disabled={!editing} className="min-w-0 space-y-5">
        {editing ? <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => update(detailLoad.id, { pointLoads: [...detailLoad.pointLoads, { id: createStructuralId("point-load"), yPosition: structuralSpan(design) || aircraft.span / 2, force: 0, torque: 0 }] })}><Plus size={15} />集中荷重</Button><Button size="sm" onClick={() => update(detailLoad.id, { distributedLoads: [...detailLoad.distributedLoads, { yPosition: structuralSpan(design) || aircraft.span / 2, liftPerLength: 0, torquePerLength: 0 }] })}><Plus size={15} />分布荷重点</Button></div> : null}
        <div>
          <h3 className="mb-2 text-sm font-semibold">分布荷重点</h3>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="px-2 py-2">Y位置 m</th><th>揚力 N/m</th><th>トルク Nm/m</th><th className="text-right">操作</th></tr></thead><tbody>
          {detailLoad.distributedLoads.map((load, index) => <tr key={`${load.yPosition}-${index}`} className="border-t"><td className="px-2 py-2"><Input aria-label={`荷重点${index + 1}の位置`} type="number" value={load.yPosition} onChange={(event) => updateDistributedLoadPoint(design, detailLoad, index, { yPosition: Number(event.target.value) }, onSaveDesign)} className="h-8 w-24 rounded border" /></td><td><Input aria-label={`荷重点${index + 1}の揚力`} type="number" value={load.liftPerLength} onChange={(event) => updateDistributedLoadPoint(design, detailLoad, index, { liftPerLength: Number(event.target.value) }, onSaveDesign)} className="h-8 w-28 rounded border" /></td><td><Input aria-label={`荷重点${index + 1}のトルク`} type="number" value={load.torquePerLength} onChange={(event) => updateDistributedLoadPoint(design, detailLoad, index, { torquePerLength: Number(event.target.value) }, onSaveDesign)} className="h-8 w-28 rounded border" /></td><td className="text-right"><RowActions entityLabel={`荷重点${index + 1}`} delete={{ disabled: detailLoad.distributedLoads.length <= 2, disabledReason: detailLoad.distributedLoads.length <= 2 ? "最低2点の分布荷重が必要です" : undefined, onAction: () => setPendingDelete({ kind: "distributed-load", loadCaseId: detailLoad.id, index, label: `荷重点${index + 1}` }) }} /></td></tr>)}
        </tbody></table></div>
        </div>
        {detailLoad.pointLoads.length ? <div className="overflow-x-auto"><h3 className="mb-2 text-sm font-semibold">集中荷重</h3><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="px-2 py-2">Y位置 m</th><th>荷重 N</th><th>トルク Nm</th><th className="text-right">操作</th></tr></thead><tbody>
          {detailLoad.pointLoads.map((load, index) => <tr key={load.id} className="border-t"><td className="px-2 py-2"><Input aria-label={`集中荷重${index + 1}の位置`} type="number" value={load.yPosition} onChange={(event) => updatePointLoad(design, detailLoad, load.id, { yPosition: Number(event.target.value) }, onSaveDesign)} className="h-8 w-24 rounded border" /></td><td><Input aria-label={`集中荷重${index + 1}の荷重`} type="number" value={load.force} onChange={(event) => updatePointLoad(design, detailLoad, load.id, { force: Number(event.target.value) }, onSaveDesign)} className="h-8 w-28 rounded border" /></td><td><Input aria-label={`集中荷重${index + 1}のトルク`} type="number" value={load.torque} onChange={(event) => updatePointLoad(design, detailLoad, load.id, { torque: Number(event.target.value) }, onSaveDesign)} className="h-8 w-28 rounded border" /></td><td className="text-right"><RowActions entityLabel={`集中荷重${index + 1}`} delete={{ onAction: () => setPendingDelete({ kind: "point-load", loadCaseId: detailLoad.id, id: load.id, label: `集中荷重${index + 1}` }) }} /></td></tr>)}
        </tbody></table></div> : null}
      </fieldset> : null}
    </InspectorDrawer>
  );

  return (
    <>
      <ChartTableWorkspace chart={chart} table={table} inspector={inspector} />
      <DeleteConfirmationDialog open={Boolean(pendingDelete)} title={deleteTitle(pendingDelete)} description={pendingDelete ? `「${pendingDelete.label}」を削除します。` : ""} onCancel={() => setPendingDelete(null)} onConfirm={confirmDelete} />
    </>
  );
}

function updateDistributedLoadPoint(design: StructuralDesign, loadCase: StructuralLoadCase, index: number, patch: Partial<StructuralLoadCase["distributedLoads"][number]>, onSave: (design: StructuralDesign) => void) {
  onSave({ ...design, loadCases: design.loadCases.map((item) => item.id === loadCase.id ? { ...item, status: "needs-review", distributedLoads: item.distributedLoads.map((load, itemIndex) => itemIndex === index ? { ...load, ...patch } : load).sort((left, right) => left.yPosition - right.yPosition) } : item) });
}

function updatePointLoad(design: StructuralDesign, loadCase: StructuralLoadCase, id: string, patch: Partial<StructuralLoadCase["pointLoads"][number]>, onSave: (design: StructuralDesign) => void) {
  onSave({ ...design, loadCases: design.loadCases.map((item) => item.id === loadCase.id ? { ...item, status: "needs-review", pointLoads: item.pointLoads.map((load) => load.id === id ? { ...load, ...patch } : load) } : item) });
}

function deleteTitle(target: DeleteTarget | null) {
  if (!target) return "削除";
  return target.kind === "load-case" ? "荷重ケースを削除" : target.kind === "distributed-load" ? "分布荷重点を削除" : "集中荷重を削除";
}

function sourceLabel(source: StructuralLoadCase["source"]) {
  return source === "aerodynamic" ? "空力結果" : source === "elliptical" ? "楕円分布" : "手入力";
}

function statusLabel(status: StructuralLoadCase["status"]) {
  return status === "completed" ? "完了" : status === "needs-review" ? "要確認" : "未実行";
}

function preferredAerodynamicAlpha(result: AnalysisResult | undefined) {
  return [...(result?.rows ?? [])].filter((row) => row.spanwise).sort((left, right) => right.cl - left.cl)[0]?.alpha ?? null;
}
