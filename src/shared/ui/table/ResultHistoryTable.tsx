import { Input } from "@/shared/ui/FormControls";
import type { ReactNode } from "react";
import type { ResultViewController } from "../../model";
import { Card, CardBody, CardHeader } from "../Card";

export function ResultHistoryTable<T>({ title, items, getId, getLabel, view, headers, renderCells, renderActions }: {
  title: string;
  items: readonly T[];
  getId: (item: T) => string;
  getLabel: (item: T) => string;
  view: ResultViewController<string>;
  headers: ReactNode;
  renderCells: (item: T) => ReactNode;
  renderActions: (item: T) => ReactNode;
}) {
  return <Card aria-label={title}>
    <CardHeader><h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm text-slate-500">「表示」でグラフを比較し、「主結果」で詳細を確認します。</p></CardHeader>
    <CardBody><div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="text-xs text-slate-500"><tr><th className="px-2 py-2">表示</th><th>主結果</th><th>結果名・日時</th>{headers}<th className="text-right">操作</th></tr></thead>
      <tbody>{items.map((item) => {
        const id = getId(item);
        const label = getLabel(item);
        return <tr key={id} className={`border-t ${view.state.primaryResultId === id ? "bg-blue-50" : ""}`}>
          <td className="px-2 py-3"><Input type="checkbox" aria-label={`${label}をグラフに表示`} checked={view.state.displayedResultIds.includes(id)} onChange={(event) => event.target.checked ? view.show(id) : view.hide(id)} /></td>
          <td><Input type="radio" aria-label={`${label}を主結果にする`} checked={view.state.primaryResultId === id} onChange={() => view.setPrimary(id)} /></td>
          <td className="px-2 py-3">{label}</td>{renderCells(item)}<td className="text-right">{renderActions(item)}</td>
        </tr>;
      })}</tbody>
    </table></div></CardBody>
  </Card>;
}
