import { Fragment, useId, type ReactNode } from "react";
import type { ResultViewController, ResultViewState } from "../../model";
import { Card, CardBody, CardHeader } from "../Card";
import { Input } from "../FormControls";
import { RowActions, type RowActionsProps } from "./RowActions";
import { TableActionCell, TableActionHeader } from "./TableActionColumn";

type VisibilityController = Pick<ResultViewController<string>, "show" | "hide"> & {
  state: Pick<ResultViewState<string>, "displayedResultIds">;
};

type ChartManagementRow = {
  id: string;
  resultId?: string;
  cells: readonly ReactNode[];
  actions: RowActionsProps;
  notice?: ReactNode;
};

type ChartManagementTableProps = {
  title: string;
  description: string;
  headerActions: ReactNode;
  headerControls?: ReactNode;
  headings: readonly string[];
  rows: readonly ChartManagementRow[];
  resultView: VisibilityController | ResultViewController<string>;
  emptyMessage: string;
  emptyAction?: ReactNode;
  tableClassName?: string;
};

export function ChartManagementTable({
  title, description, headerActions, headerControls, headings, rows, resultView, emptyMessage, emptyAction, tableClassName,
}: ChartManagementTableProps) {
  const headingId = useId();
  const primaryName = useId();
  const primaryView = "setPrimary" in resultView ? resultView : undefined;
  const columnCount = headings.length + (primaryView ? 3 : 2);

  return (
    <Card aria-labelledby={headingId}>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={headingId} className="font-semibold text-slate-950">{title}</h2>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
          </div>
          {headerActions}
        </div>
        {headerControls}
      </CardHeader>
      <CardBody>
        {rows.length ? <div className="overflow-x-auto">
          <table className={`w-full text-left text-sm ${tableClassName ?? ""}`}>
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th scope="col" className="px-2 py-2">表示</th>
                {primaryView ? <th scope="col" className="px-2 py-2">主結果</th> : null}
                {headings.map((heading) => <th key={heading} scope="col" className="px-2 py-2">{heading}</th>)}
                <TableActionHeader />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ id, resultId, cells, actions, notice }) => {
                const visible = resultId !== undefined && resultView.state.displayedResultIds.includes(resultId);
                const primary = resultId !== undefined && primaryView?.state.primaryResultId === resultId;
                const select = primaryView && resultId !== undefined ? () => primaryView.setPrimary(resultId) : undefined;
                return <Fragment key={id}>
                  <tr className={primary ? "bg-blue-50/60" : "hover:bg-slate-50"} onClick={select && ((event) => {
                    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
                    if (!event.target.closest("input, select, textarea, button, a, label, [contenteditable], [role='button']")) select();
                  })}>
                    <td className="px-2 py-3" onClick={(event) => event.stopPropagation()}>
                      <Input type="checkbox" checked={visible} disabled={resultId === undefined}
                        title={resultId === undefined ? "解析結果がありません" : "グラフ表示を切り替え"}
                        aria-label={`${actions.entityLabel}をグラフに表示`}
                        onChange={(event) => {
                          if (resultId === undefined) return;
                          if (event.target.checked) resultView.show(resultId);
                          else resultView.hide(resultId);
                        }} />
                    </td>
                    {primaryView ? <td className="px-2 py-3" onClick={(event) => event.stopPropagation()}>
                      <Input type="radio" name={primaryName} checked={primary} disabled={!select}
                        title={select ? "詳細を表示する主結果を選択" : "解析結果がありません"}
                        aria-label={`${actions.entityLabel}を主結果にする`} onChange={select} />
                    </td> : null}
                    {cells.map((cell, index) => <td key={headings[index]} className="px-2 py-3">{cell}</td>)}
                    <TableActionCell onClick={(event) => event.stopPropagation()}><RowActions {...actions} /></TableActionCell>
                  </tr>
                  {notice ? <tr className="bg-amber-50"><td colSpan={columnCount} className="px-3 py-2 text-xs text-amber-800">{notice}</td></tr> : null}
                </Fragment>;
              })}
            </tbody>
          </table>
        </div> : <div className="rounded-md border border-dashed border-slate-300 px-4 py-8 text-center">
          <p className="text-sm text-slate-500">{emptyMessage}</p>
          {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
        </div>}
      </CardBody>
    </Card>
  );
}
