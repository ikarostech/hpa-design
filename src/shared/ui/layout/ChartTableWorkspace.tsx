import type { ReactNode } from "react";

type ChartTableWorkspaceProps = {
  chart: ReactNode;
  table: ReactNode;
  inspector: ReactNode;
};

export function ChartTableWorkspace({ chart, table, inspector }: ChartTableWorkspaceProps) {
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-col gap-5">
        {chart}
        {table}
      </div>
      {inspector}
    </div>
  );
}
