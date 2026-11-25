import { Input, Select } from "../../../shared/ui/FormControls";
import { calculatePilotMass, calculateStabilityMass, stabilityMassErrors, type PilotPosture, type StabilityMassModel, type StabilityMassProperties } from "../model/stabilityMass";
import { estimatePilotInertia } from "../model/pilotInertia";

export function StabilityMassEditor({ model, cgX, cgZ, error, onChange, pilotOnly = false }: {
  model?: StabilityMassModel; cgX: number; cgZ: number; error?: string;
  pilotOnly?: boolean;
  onChange: (model: StabilityMassModel | undefined) => void;
}) {
  const numeric = (label: string, value: number, change: (value: number) => void) => <label key={label} className="grid gap-1 text-sm text-slate-700">
    <span>{label}</span><Input type="number" step="any" value={Number.isFinite(value) ? value : ""} onChange={(event) => change(event.currentTarget.valueAsNumber)} />
  </label>;
  const properties = model && !stabilityMassErrors(model).length ? calculateStabilityMass(model) : undefined;
  let pilotInertia;
  if (model?.pilot.height !== undefined) {
    try { pilotInertia = estimatePilotInertia(model.pilot.mass, model.pilot.height, model.pilot.posture); }
    catch { /* Invalid drafts show validation instead of a stale estimate. */ }
  }
  const airframe = model?.airframe;
  const pilotProperties = model && !stabilityMassErrors(model).length ? calculatePilotMass(model.pilot) : undefined;
  return <section aria-label="パイロットと質量" className="space-y-3 rounded-md border border-slate-200 p-3 sm:col-span-2">
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(model)} onChange={(event) => onChange(event.target.checked
      ? { ...(!pilotOnly ? { airframe: { mass: NaN, x: cgX, z: cgZ } } : {}), pilot: { mass: NaN, x: cgX, z: cgZ } } : undefined)} />パイロット込みの質量モデルを使用</label>
    {model ? <>
      <label className="grid gap-1 text-sm text-slate-700"><span>乗り方</span><Select value={model.pilot.posture ?? "recumbent"} onChange={(event) => onChange({ ...model, pilot: { ...model.pilot, posture: event.target.value as PilotPosture } })}>
        <option value="recumbent">リカンベント（寝かせた姿勢）</option><option value="upright">アップライト（起こした姿勢）</option>
      </Select></label>
      <p className="text-xs text-slate-500">位置は主翼根元前縁から後方X・上方Zが正、Y=0 m。{model.pilot.seat ? "着座基準は股関節の中心です。座面の表面位置とは異なります。" : "着座時の身体重心を指定します。"}</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(model.pilot.seat)} disabled={!model.pilot.seat && !pilotInertia} onChange={(event) => {
        const { seat: _seat, ...pilot } = model.pilot;
        onChange({ ...model, pilot: event.target.checked ? { ...pilot, seat: { x: pilot.x, z: pilot.z } }
          : { ...pilot, x: pilotProperties?.x ?? pilot.x, z: pilotProperties?.z ?? pilot.z } });
      }} />着座位置から身体重心を推定</label>
      <p className="text-xs text-slate-500">体重・身長を入力すると有効にできます。オンにした時点の位置を股関節位置として使い、乗り方・身長から身体重心を求めます。</p>
      <div className="grid gap-3 sm:grid-cols-2">{(pilotOnly || !airframe ? ["pilot"] as const : ["airframe", "pilot"] as const).map((key) => <fieldset key={key} className="space-y-2">
        <legend className="text-sm font-medium">{key === "airframe" ? "機体単体" : "パイロット"}</legend>
        {(["mass", "x", "z"] as const).map((field) => {
          const seat = key === "pilot" && field !== "mass" ? model.pilot.seat : undefined;
          const label = seat ? `着座基準（股関節）${field.toUpperCase()} (m)` : `${key === "airframe" ? "機体単体" : "パイロット"}${field === "mass" ? "質量 (kg)" : `重心 ${field.toUpperCase()} (m)`}`;
          return numeric(label, seat && field !== "mass" ? seat[field] : model[key]![field],
            (value) => onChange(seat ? { ...model, pilot: { ...model.pilot, seat: { ...seat, [field]: value } } }
              : { ...model, [key]: { ...model[key], [field]: value } }));
        })}
      </fieldset>)}</div>
      {numeric("パイロット身長 (m)", model.pilot.height ?? NaN, (height) => {
        const { height: _height, ...pilot } = model.pilot;
        onChange({ ...model, pilot: { ...pilot, ...(Number.isNaN(height) ? {} : { height }) } });
      })}
      {model.pilot.seat && pilotProperties ? <section aria-label="身体重心の推定" className="rounded-md bg-sky-50 p-3 text-sm">
        身体重心 X: {pilotProperties.x.toFixed(3)} m / Z: {pilotProperties.z.toFixed(3)} m（主翼根元前縁基準）
      </section> : null}
      {pilotInertia ? <section aria-label="パイロットの慣性概算" className="space-y-1 rounded-md bg-slate-50 p-3 text-sm">
        <p className="font-medium">身体重心まわりの慣性概算 (kg·m²)</p>
        <p>Ixx {pilotInertia.xx.toFixed(3)} / Iyy {pilotInertia.yy.toFixed(3)} / Izz {pilotInertia.zz.toFixed(3)} / Ixz {pilotInertia.xz.toFixed(3)}</p>
        <p className="text-xs text-slate-500">頭・胴体・左右の四肢による簡易剛体モデルです。機体軸と平行な軸で算出し、Ixz = −∫xz dm、Ixy = Iyz = 0 とします。個人差・ペダリングは含みません。{model.pilot.seat ? "身体重心は着座位置と姿勢から推定します。" : "身体重心の位置は入力値を使います。"}</p>
      </section> : model.pilot.height === undefined ? <p className="text-xs text-slate-500">身長未入力：身体自身の慣性は含まない集中質量近似です。身長を入力すると体重・乗り方から慣性を概算します。</p> : null}
      {!pilotOnly && airframe ? <><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(airframe.inertia)} onChange={(event) => {
        const { inertia: _inertia, ...body } = airframe;
        onChange({ ...model, airframe: { ...body, ...(event.target.checked ? { inertia: { xx: NaN, yy: NaN, zz: NaN, xz: 0 } } : {}) } });
      }} />機体単体の慣性を入力</label>
      {airframe.inertia ? <div className="grid gap-3 sm:grid-cols-2">
        <p className="text-xs text-slate-500 sm:col-span-2">機体単体重心まわり、機体軸と平行な軸で指定します。Ixzはテンソルの非対角成分 −∫xz dm（慣性乗積の符号に注意）。Ixy=Iyz=0を仮定します。</p>
        {(["xx", "yy", "zz", "xz"] as const).map((key) => numeric(`機体単体 I${key} (kg·m²)`, airframe.inertia![key], (value) => onChange({ ...model, airframe: { ...airframe, inertia: { ...airframe.inertia!, [key]: value } } })))}
      </div> : null}</> : null}
      {!pilotOnly && properties ? <StabilityMassSummary properties={properties} model={model} /> : null}
      {!airframe ? <p className="text-xs text-slate-500">パイロット情報のみを保存します。全機重心は未算出で、解析にはケースで指定した重心を使います。</p>
        : !pilotOnly ? <p className="text-xs text-slate-500">全機重心を静安定性解析に使用します。慣性は保存のみで、動安定性・操舵応答・パイロットの反応遅れはまだ評価しません。</p> : null}
    </> : null}
    {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
  </section>;
}

export function StabilityMassSummary({ properties, model }: { properties: StabilityMassProperties; model?: StabilityMassModel }) {
  return <div className="space-y-1 text-sm" aria-label="パイロット込みの質量特性">
    <p>全機質量: {properties.mass.toFixed(2)} kg / 全機重心 X: {properties.x.toFixed(3)} m・Z: {properties.z.toFixed(3)} m</p>
    {properties.inertia ? <p>全機重心まわりの慣性 (kg·m²): Ixx {properties.inertia.xx.toFixed(3)} / Iyy {properties.inertia.yy.toFixed(3)} / Izz {properties.inertia.zz.toFixed(3)} / Ixz {properties.inertia.xz.toFixed(3)}</p>
      : <p>慣性未算出（機体単体の慣性が未入力）</p>}
    <p className="text-xs text-slate-500">{model?.pilot.height !== undefined
      ? "全機慣性には体重・身長・乗り方から概算した身体重心まわりの慣性を加算します。動安定性・ペダリングは未評価です。"
      : "パイロット自身の身体重心まわりの慣性は含まない集中質量近似です。"}</p>
  </div>;
}
