import { SaveStateNotice } from "@/shared/ui/SaveStateNotice";
import { Input } from "@/shared/ui/FormControls";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AircraftGeometry } from "../features/aircraft/model/types";
import type { AnalysisResult } from "../features/analysis/model/types";
import { StructuralDesignTab } from "../features/structures/components/StructuralDesignTab";
import { StructuralLoadsTab } from "../features/structures/components/StructuralLoadsTab";
import { StructuralResultsTab } from "../features/structures/components/StructuralResultsTab";
import { createDefaultStructuralDesign, createStructuralId } from "../features/structures/model/structuralWorkspace";
import type { CarbonMaterial, StructuralAnalysisResult, StructuralDesign, StructuralLoadCase } from "../features/structures/model/types";
import { StructuralAnalysisCancelledError, webStructuralAnalysisRunner, type StructuralAnalysisRunner } from "../features/structures/services/webStructuralAnalysisRunner";
import { useJobs } from "../shared/jobs/JobProvider";
import type { Job, InspectorState, FormState } from "../shared/model";
import { Button } from "../shared/ui/Button";
import { Card, CardBody, CardHeader } from "../shared/ui/Card";
import { InspectorDrawer } from "../shared/ui/inspector/InspectorDrawer";
import { RowActions } from "../shared/ui/table/RowActions";
import { PageTemplate } from "../shared/ui/layout/PageTemplate";
import { DeleteConfirmationDialog } from "../shared/ui/table/DeleteConfirmationDialog";

interface StructuresPageProps {
  aircraft: AircraftGeometry;
  aerodynamicResults: readonly AnalysisResult[];
  grossMass?: number;
  materials: readonly CarbonMaterial[];
  designs: readonly StructuralDesign[];
  results: readonly StructuralAnalysisResult[];
  onSaveMaterial: (material: CarbonMaterial) => void;
  onRemoveMaterial: (materialId: string) => void;
  onSaveDesign: (design: StructuralDesign) => void;
  onRemoveDesign: (designId: string) => void;
  onSaveResult: (result: StructuralAnalysisResult) => void;
  analysisRunner?: StructuralAnalysisRunner;
}

type StructuralAnalysisJob = Job<string, StructuralAnalysisResult, { designId: string; loadCaseId: string }> & {
  kind: "structural-analysis";
  settings: { designId: string; loadCaseId: string };
};

type Tab = "構造案" | "基準荷重" | "単独解析";

export function StructuresPage(props: StructuresPageProps) {
  const { aircraft, aerodynamicResults, grossMass = 100, materials, designs, results, onSaveMaterial, onRemoveMaterial, onSaveDesign, onRemoveDesign, onSaveResult, analysisRunner = webStructuralAnalysisRunner } = props;
  const jobs = useJobs();
  const controllers = useRef(new Map<string, AbortController>());
  const [activeTab, setActiveTab] = useState<Tab>("構造案");
  const [selectedDesignId, setSelectedDesignId] = useState<string | null>(designs[0]?.id ?? null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(designs[0]?.sections[0]?.id ?? null);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [pendingDesignDeleteId, setPendingDesignDeleteId] = useState<string | null>(null);
  const [inspector, setInspector] = useState<InspectorState<string>>({ open: false, mode: "detail", targetId: null });
  const [draftName, setDraftName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!designs.some((design) => design.id === selectedDesignId)) setSelectedDesignId(designs[0]?.id ?? null);
  }, [designs, selectedDesignId]);

  const design = designs.find((item) => item.id === selectedDesignId) ?? designs[0];
  const inspectedDesign = designs.find((item) => item.id === inspector.targetId);
  const pendingDesignDelete = designs.find((item) => item.id === pendingDesignDeleteId);
  const nameForm: FormState<{ name: string }> = { value: { name: draftName }, initialValue: { name: inspectedDesign?.name ?? "" }, errors: draftName.trim() ? {} : { name: "名前を入力してください。" }, dirty: draftName !== inspectedDesign?.name, valid: Boolean(draftName.trim()), submitting: false };
  const openDesign = (item: StructuralDesign, mode: "detail" | "edit") => { setDraftName(item.name); setInspector({ open: true, mode, targetId: item.id }); };
  const designResults = results.filter((result) => result.designId === design?.id);
  const result = designResults.find((item) => item.id === selectedResultId) ?? designResults[0];
  const runningJobs = jobs.jobs.filter(hasStructuralSettings).filter((job) => job.status === "running");

  const saveDesign = (next: StructuralDesign) => {
    setError(null);
    onSaveDesign(next);
  };

  const run = async (loadCase: StructuralLoadCase) => {
    if (!design) return;
    if (runningJobs.some((job) => job.settings.loadCaseId === loadCase.id)) return;
    const jobId = createStructuralId("job-structural-analysis");
    const controller = new AbortController();
    const startedAt = new Date().toISOString();
    controllers.current.set(jobId, controller);
    jobs.createJob<StructuralAnalysisJob>({
      id: jobId,
      kind: "structural-analysis",
      name: `${loadCase.name} 構造解析`,
      status: "running",
      createdAt: startedAt,
      startedAt,
      progress: { completed: 0, total: 1, message: "構造解析を実行中…" },
      settings: { designId: design.id, loadCaseId: loadCase.id },
    });
    try {
      const next = await analysisRunner.run({ design, loadCase, materials, resultId: createStructuralId("structural-result") }, controller.signal);
      onSaveResult(next);
      setSelectedResultId(next.id);
      setActiveTab("単独解析");
      jobs.completeJob<StructuralAnalysisJob>(jobId, { result: next, progress: { completed: 1, total: 1, message: "構造解析が完了しました" } });
    } catch (cause) {
      if (cause instanceof StructuralAnalysisCancelledError) jobs.cancelJob(jobId);
      else {
        const message = cause instanceof Error ? cause.message : "構造解析に失敗しました。";
        setError(message);
        jobs.failJob(jobId, message);
      }
    } finally {
      controllers.current.delete(jobId);
    }
  };

  const createDesign = () => {
    const next = createDefaultStructuralDesign(aircraft, materials[0]);
    onSaveDesign(next);
    setSelectedDesignId(next.id);
  };

  return <>
    <PageTemplate
      title="構造設計"
      description="想定重量の楕円分布を基準荷重として構造案を作り、空力荷重との違い、強度、重量、変形を評価します。"
      tabs={<div role="tablist" className="flex border-b border-slate-200">{(["構造案", "基準荷重", "単独解析"] as const).map((tab) => <button role="tab" aria-selected={activeTab === tab} key={tab} onClick={() => setActiveTab(tab)} className={`px-4 py-2 text-sm font-medium ${activeTab === tab ? "border-b-2 border-blue-600 text-blue-700" : "text-slate-500"}`}>{tab}</button>)}</div>}
      notices={<><SaveStateNotice mode="automatic" />{runningJobs.length ? <div role="status" aria-live="polite" className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">{runningJobs[0].settings.loadCaseId ? `${design?.loadCases.find((item) => item.id === runningJobs[0].settings.loadCaseId)?.name ?? "構造荷重ケース"}を解析中…` : "構造解析を実行中…"}</div> : null}{error ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}</>}
    >
      <Card aria-label="構造案一覧">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">構造案一覧</h2><p className="mt-1 text-sm text-slate-500">作業する構造案を選択します。寸法・積層・荷重の変更は設計に即時反映されます。</p></div><Button size="sm" aria-label="構造案を追加" onClick={createDesign}><Plus size={15} />構造案を追加</Button></CardHeader>
        <CardBody>{designs.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="px-2 py-2">選択</th><th>構造案名</th><th>パイプ数</th><th>荷重ケース数</th><th className="text-right">操作</th></tr></thead><tbody>{designs.map((item) => <tr key={item.id} className={`border-t ${item.id === design?.id ? "bg-blue-50" : ""}`}><td className="px-2 py-3"><Input type="radio" name="structural-design" aria-label={`${item.name}を選択`} checked={item.id === design?.id} onChange={() => setSelectedDesignId(item.id)} /></td><td>{item.name}</td><td>{item.sections.length}</td><td>{item.loadCases.length}</td><td className="text-right"><RowActions entityLabel={item.name} detail={{ onAction: () => openDesign(item, "detail") }} edit={{ onAction: () => openDesign(item, "edit") }} delete={{ onAction: () => setPendingDesignDeleteId(item.id) }} /></td></tr>)}</tbody></table></div> : <p className="py-5 text-sm text-slate-500">「構造案を追加」から最初の構造案を作成してください。</p>}</CardBody>
      </Card>
      {!design
        ? <EmptyDesign onCreate={createDesign} />
        : activeTab === "構造案"
          ? <StructuralDesignTab design={design} designs={designs} materials={materials} selectedSectionId={selectedSectionId} onSelectSection={setSelectedSectionId} onSaveDesign={saveDesign} onSaveMaterial={onSaveMaterial} onRemoveMaterial={onRemoveMaterial} />
          : activeTab === "基準荷重"
            ? <StructuralLoadsTab design={design} aircraft={aircraft} grossMass={grossMass} aerodynamicResults={aerodynamicResults.filter((result) => result.caseSnapshot?.scope !== "aircraft")} onSaveDesign={saveDesign} onRun={(loadCase) => void run(loadCase)} runningLoadCaseIds={runningJobs.map((job) => job.settings.loadCaseId)} onCancel={(loadCaseId) => { const job = runningJobs.find((item) => item.settings.loadCaseId === loadCaseId); if (job) controllers.current.get(job.id)?.abort(); }} />
            : <StructuralResultsTab results={designResults} result={result} onSelectResult={setSelectedResultId} />}
    </PageTemplate>
    <InspectorDrawer open={inspector.open && Boolean(inspectedDesign)} title={inspector.mode === "edit" ? "構造案編集" : "構造案詳細"} subtitle={inspectedDesign?.name} closeLabel="構造案詳細を閉じる" backLabel="構造案一覧に戻る" onClose={() => setInspector((current) => ({ ...current, open: false }))} footer={inspectedDesign ? <div className="flex justify-end gap-2">{inspector.mode === "edit" ? <><Button variant="secondary" onClick={() => setInspector((current) => ({ ...current, open: false }))}>キャンセル</Button><Button disabled={!nameForm.valid || !nameForm.dirty} onClick={() => { onSaveDesign({ ...inspectedDesign, name: draftName.trim() }); setInspector((current) => ({ ...current, open: false })); }}>保存</Button></> : <Button onClick={() => openDesign(inspectedDesign, "edit")}>編集</Button>}</div> : undefined}>
      {inspectedDesign ? <div className="space-y-4">{inspector.mode === "edit" ? <label className="grid gap-1 text-sm">構造案名<Input aria-label="構造案名" value={draftName} onChange={(event) => setDraftName(event.target.value)} className="h-9 rounded-md border" /><span className="text-xs text-slate-500">{nameForm.dirty ? "未保存の変更があります。「保存」で確定します。" : "変更後に「保存」で確定します。"}</span></label> : <p className="text-sm">構造案名: {inspectedDesign.name}</p>}<p className="text-sm">パイプ {inspectedDesign.sections.length}本・荷重ケース {inspectedDesign.loadCases.length}件</p><p className="text-sm text-slate-500">寸法・積層は「構造案」、荷重条件は「基準荷重」で編集します。</p></div> : null}
    </InspectorDrawer>
    <DeleteConfirmationDialog
      open={Boolean(pendingDesignDelete)}
      title="構造案を削除"
      description={pendingDesignDelete ? `「${pendingDesignDelete.name}」と、その荷重ケース、関連する解析結果も削除します。` : ""}
      onCancel={() => setPendingDesignDeleteId(null)}
      onConfirm={() => {
        if (pendingDesignDelete) onRemoveDesign(pendingDesignDelete.id);
        setPendingDesignDeleteId(null);
      }}
    />
  </>;
}

function hasStructuralSettings(job: Job<string, unknown, unknown>): job is StructuralAnalysisJob {
  return job.kind === "structural-analysis" && typeof job.settings === "object" && job.settings !== null && "designId" in job.settings && "loadCaseId" in job.settings;
}

function EmptyDesign({ onCreate }: { onCreate: () => void }) {
  return <Card><CardBody className="py-10 text-center"><p className="text-sm text-slate-500">構造設計がありません。</p><Button className="mt-4" onClick={onCreate}>最初の構造設計を作成</Button></CardBody></Card>;
}
