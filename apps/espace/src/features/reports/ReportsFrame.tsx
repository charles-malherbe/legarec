import { ChiffresCles, PageHeader, Toolbar, useStatistiques, type ChiffresClesProps, type PageAction, type ToolbarProps } from '@legarec/ui';
import type { ReactNode } from 'react';

/**
 * The one frame of the three sections of « Rapports » (20/12/2026), in this order: the title and its actions, the
 * sections, the bar (period or kind, search, filters), the key figures, then the modules. The sections stay at the same
 * place from one to the other, since the figures, whose height changes, come after them. « Statistiques » shows them.
 */
export function ReportsFrame({
  description,
  actions,
  sections,
  toolbar,
  figures,
  children,
}: {
  description: string;
  actions: PageAction[];
  sections?: ReactNode;
  toolbar: ToolbarProps;
  figures: ChiffresClesProps;
  children: ReactNode;
}) {
  const statistics = useStatistiques();
  const some = figures.stats.length > 0;
  return (
    <>
      <PageHeader title="Rapports" description={description} actions={some ? [statistics.action, ...actions] : actions} />
      {sections}
      <Toolbar main {...toolbar} />
      {some && statistics.shown && <ChiffresCles {...figures} />}
      {children}
    </>
  );
}
