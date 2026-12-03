import { Input, Select } from "@/shared/ui/FormControls";
import { Play, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import type { ResultViewController } from "@/shared/model";
import type { Airfoil, AirfoilAnalysisRun } from "../model/types";
import { Badge } from "../../../shared/ui/Badge";
import { Button } from "../../../shared/ui/Button";
import { ChartManagementTable } from "../../../shared/ui/table/ChartManagementTable";

interface AirfoilAnalysisCaseTableProps {
  runs: AirfoilAnalysisRun[];
  airfoils: Airfoil[];
  displayedRuns: ResultViewController<string>;
  comparisonLimitReached: boolean;
  maxComparisonRuns: number;
  onCreateRun: () => void;
  onOpenDetail: (run: AirfoilAnalysisRun) => void;
  onRetryRun: (run: AirfoilAnalysisRun) => void;
  onDuplicateRun: (run: AirfoilAnalysisRun) => void;
  onRenameRun: (run: AirfoilAnalysisRun, name: string) => void;
  onDeleteRun: (run: AirfoilAnalysisRun) => void;
  onExportRun: (run: AirfoilAnalysisRun, format: "csv" | "json") => void;
}

export function AirfoilAnalysisCaseTable(props: AirfoilAnalysisCaseTableProps) {
  const {
    runs,
    airfoils,
    displayedRuns,
    comparisonLimitReached,
    maxComparisonRuns,
    onCreateRun,
    onOpenDetail,
    onRetryRun,
    onDuplicateRun,
    onRenameRun,
    onDeleteRun,
    onExportRun,
  } = props;
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | AirfoilAnalysisRun["status"]>("all");
  const [sort, setSort] = useState<"newest" | "reynolds" | "mach">("newest");
  const filteredRuns = useMemo(() => runs
    .filter((run) => {
      const airfoilNames = run.airfoilIds
        .map((id) => airfoils.find((airfoil) => airfoil.id === id)?.name ?? id)
        .join(" ");
      return (status === "all" || run.status === status)
        && `${run.name} ${airfoilNames} ${run.reynolds} ${run.mach}`.toLowerCase().includes(query.toLowerCase());
    })
    .sort((left, right) => {
      if (sort === "newest") return right.createdAt.localeCompare(left.createdAt);
      return sort === "reynolds" ? right.reynolds - left.reynolds : right.mach - left.mach;
    }), [airfoils, query, runs, sort, status]);
  const getAirfoilNames = (ids: string[]) => ids
    .map((id) => airfoils.find((airfoil) => airfoil.id === id)?.name)
    .filter(Boolean)
    .join(", ");

  return <ChartManagementTable
    title="解析ケース"
    description="表示、主結果、履歴、出力を管理します。"
    headerActions={<Button variant="secondary" onClick={onCreateRun}><Play size={15} />解析を開始</Button>}
    headerControls={<>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="解析ケースを検索" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="翼型、Re、Mach、ケース名" className="rounded-md border border-slate-300 text-sm" />
        <Select aria-label="解析ケースの状態で絞り込み" value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="rounded-md border border-slate-300 text-sm">
          <option value="all">すべての状態</option><option value="complete">完了</option><option value="needs-review">要確認</option>
        </Select>
        <Select aria-label="解析ケースの並び順" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="rounded-md border border-slate-300 text-sm">
          <option value="newest">新しい順</option><option value="reynolds">Reynolds 順</option><option value="mach">Mach 順</option>
        </Select>
      </div>
      {comparisonLimitReached ? <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">比較は最大 {maxComparisonRuns} 件です。1つ外してから追加してください。</p> : null}
    </>}
    headings={["ケース名・日時", "翼型", "Re", "Mach", "α範囲", "状態"]}
    tableClassName="min-w-[920px]"
    resultView={displayedRuns}
    emptyMessage="条件に一致する解析ケース はありません。解析を開始して結果を追加してください。"
    rows={filteredRuns.map((run) => ({
      id: run.id,
      resultId: run.id,
      cells: [
        <><Input aria-label={`${run.name}の名前`} className="w-36 rounded border border-transparent bg-transparent hover:border-slate-300 focus:border-blue-400" value={run.name} onChange={(event) => onRenameRun(run, event.target.value)} /><div className="mt-1 text-xs text-slate-500">{new Date(run.createdAt).toLocaleString("ja-JP")}</div></>,
        getAirfoilNames(run.airfoilIds),
        run.reynolds.toLocaleString("ja-JP"),
        run.mach,
        formatAlphaRange(run.alphaStart, run.alphaEnd, run.alphaStep),
        <Badge tone={run.status === "complete" ? "green" : "amber"}>{run.status === "complete" ? "完了" : "要確認"}</Badge>,
      ],
      actions: {
        entityLabel: run.name,
        detail: { onAction: () => onOpenDetail(run) },
        rerun: { onAction: () => onDuplicateRun(run) },
        export: { options: [{ key: "csv", label: "CSV", onAction: () => onExportRun(run, "csv") }, { key: "json", label: "JSON", onAction: () => onExportRun(run, "json") }] },
        delete: { onAction: () => onDeleteRun(run) },
      },
      notice: run.failures?.length ? <div className="flex items-center justify-between gap-3"><span>失敗: {run.failures.map((failure) => `${airfoils.find((airfoil) => airfoil.id === failure.airfoilId)?.name ?? failure.airfoilId} — ${failure.message}`).join(" / ")}</span><Button size="sm" variant="secondary" onClick={() => onRetryRun(run)}><RotateCcw size={14} />失敗分を再試行</Button></div> : null,
    }))}
  />;
}

function formatAlphaRange(start: number, end: number, step: number) {
  return `${start}° to ${end}° (${step}° step)`;
}
