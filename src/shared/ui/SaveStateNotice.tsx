export function SaveStateNotice({ mode, dirty, valid = true }: { mode: "manual" | "automatic"; dirty?: boolean; valid?: boolean }) {
  const message = mode === "automatic"
    ? valid ? "変更は設計に自動反映されます。" : "入力に誤りがあるため、変更はまだ設計に反映されていません。"
    : dirty === undefined ? "変更は「保存」で設計に反映します。" : dirty ? "未保存の変更があります。「保存」で設計に反映します。" : "設計に反映済みです。変更後は「保存」で確定してください。";
  return <p className={`text-xs ${!valid || dirty ? "text-amber-800" : "text-slate-500"}`}>{message}</p>;
}
