import { useState } from "react";
import type { AircraftGeometry } from "../features/aircraft/model/types";
import { PilotPreview } from "./components/PilotPreview";
import { Card, CardHeader, CardBody } from "../shared/ui/Card";
import { StabilityMassEditor } from "../features/analysis/components/StabilityMassEditor";
import { stabilityMassErrors, type StabilityMassModel } from "../features/analysis/model/stabilityMass";
import { Button } from "../shared/ui/Button";
import { SaveStateNotice } from "../shared/ui/SaveStateNotice";
import { PageTemplate } from "../shared/ui/layout/PageTemplate";
import { StabilityDesignTabs } from "./StabilityDesignTabs";

export function PilotDesignPage({ model, onSave, aircraft }: {
  aircraft?: AircraftGeometry;
  model?: StabilityMassModel;
  onSave: (model: StabilityMassModel | undefined) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(model));
  const errors = stabilityMassErrors(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(model);
  return <PageTemplate title="パイロット" tabs={<StabilityDesignTabs />}
    description="パイロットの乗り方・体重・身長・着座位置を設定し、身体重心と慣性を概算します。保存した設定は新しい安定性解析ケースへ引き継ぎます。"
    actions={<>
      <Button variant="secondary" aria-label="変更を取り消す" disabled={!dirty} onClick={() => setDraft(structuredClone(model))}>キャンセル</Button>
      <Button aria-label="パイロット設定を保存" disabled={!dirty || Boolean(errors.length)} onClick={() => {
        if (!errors.length) onSave(draft ? structuredClone(draft) : undefined);
      }}>保存</Button>
    </>}
    notices={<SaveStateNotice mode="manual" dirty={dirty} valid={!errors.length} />}
  >
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <div><h2 className="font-semibold text-slate-950">パイロット配置プレビュー</h2><p className="mt-1 text-sm text-slate-500">乗り方と、主翼・尾翼に対する身体重心の位置を確認します。</p></div>
        </CardHeader>
        <CardBody><PilotPreview aircraft={aircraft} model={draft} /></CardBody>
      </Card>
      <StabilityMassEditor pilotOnly model={draft} cgX={0} cgZ={0} error={errors.join(" ") || undefined} onChange={setDraft} />
      <p className="text-sm text-slate-600">保存済みの解析ケースは作成時の質量・着座位置を保持します。比較用の個別条件は解析ケースの編集で変更できます。プロジェクトJSONへの書き出しは別途行ってください。</p>
    </div>
  </PageTemplate>;
}
