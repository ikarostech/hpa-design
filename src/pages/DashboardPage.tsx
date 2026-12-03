import { Input } from "@/shared/ui/FormControls";
import { ArrowRight, Download, FileUp, Library, Plane, Radar } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { DesignDocument } from "../app/designDocument";
import { Button } from "../shared/ui/Button";
import { Card, CardBody, CardHeader } from "../shared/ui/Card";
import { MetricCard } from "../shared/ui/MetricCard";
import { PageTemplate } from "../shared/ui/layout/PageTemplate";

interface DashboardPageProps {
  document: DesignDocument;
  isDirty: boolean;
  onImportFile: (file: File) => Promise<void>;
  onExport: () => void;
}

export function DashboardPage({ document, isDirty, onImportFile, onExport }: DashboardPageProps) {
  const navigate = useNavigate();
  const [importError, setImportError] = useState<string | null>(null);

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      await onImportFile(file);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "設計ファイルを読み込めませんでした。");
    } finally {
      event.target.value = "";
    }
  };

  return (
    <PageTemplate
      title="設計概要"
      description="現在開いている設計ファイルを編集します。プロジェクトの切り替えはありません。"
      actions={<Button onClick={() => navigate("/aerodynamics/airfoils")}>空力設計を開く <ArrowRight size={16} /></Button>}
    >

      <Card className="overflow-hidden">
        <CardBody className="grid gap-5 bg-gradient-to-br from-blue-600 to-sky-500 p-6 text-white md:grid-cols-[1fr_auto]">
          <div>
            <p className="text-sm text-blue-100">現在の設計ファイル</p>
            <h2 className="mt-1 text-3xl font-semibold">{document.name}</h2>
            <p className="mt-3 text-sm leading-6 text-blue-50">GitHub Pages などの静的ホスティングでも、JSON ファイルを読み込み、ブラウザ内で設計を編集して再び書き出せます。</p>
          </div>
          <div className="flex flex-wrap content-start gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-medium text-blue-700 shadow-sm hover:bg-blue-50">
              <FileUp size={16} /> 設計ファイルを読み込む
              <Input className="sr-only" type="file" accept="application/json,.json" onChange={importFile} />
            </label>
            <Button variant="secondary" onClick={onExport}><Download size={16} /> 設計ファイルを書き出す</Button>
          </div>
        </CardBody>
      </Card>

      {isDirty && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">未保存の変更があります。設計ファイルを書き出して保存してください。</p>}

      {importError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{importError}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <MetricCard label="翼型" value={document.airfoils.length.toString()} detail="現在のライブラリ" icon={<Library size={18} />} />
        <MetricCard label="Polar" value={document.polars.length.toString()} detail="翼型解析結果" icon={<Radar size={18} />} />
        <MetricCard label="機体" value={`${document.aircraft.wingArea.toFixed(2)} m²`} detail={`翼幅 ${document.aircraft.span.toFixed(2)} m`} icon={<Plane size={18} />} />
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <ActionCard title="1. 空力設計" detail="翼型、主翼形状、剛体翼の空力解析をまとめて進めます。" action="空力設計へ" onClick={() => navigate("/aerodynamics/airfoils")} />
        <ActionCard title="2. 構造設計" detail="想定荷重から構造案を作成し、強度と変形を評価します。" action="構造設計へ" onClick={() => navigate("/structures")} />
        <ActionCard title="3. 安定性設計" detail="仮のたわみで素早く検討し、FSI後は収束した形状で静安定性を比較します。" action="安定性設計へ" onClick={() => navigate("/stability")} />
        <ActionCard title="4. FSI" detail="空力設計と構造設計を連成し、変形後の性能を確認します。" action="FSIへ" onClick={() => navigate("/fsi")} />
      </div>
    </PageTemplate>
  );
}

function ActionCard({ title, detail, action, onClick }: { title: string; detail: string; action: string; onClick: () => void }) {
  return <Card><CardHeader><h2 className="font-semibold text-slate-950">{title}</h2></CardHeader><CardBody><p className="min-h-12 text-sm text-slate-500">{detail}</p><Button className="mt-4 w-full" variant="secondary" onClick={onClick}>{action}</Button></CardBody></Card>;
}
