import { PageHeader, Toolbar, type ChiffresClesProps, type PageAction, type ToolbarProps } from '@legarec/ui';
import type { ReactNode } from 'react';

/**
 * The one frame of the three sections of « Rapports » (20/12/2026), in this order: the title and its actions, the
 * key figures once « Statistiques » asks for them, as on every page (02/01/2027), the sections, the bar (period or kind,
 * search, filters), then the modules.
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
  return (
    <>
      <PageHeader title="Rapports" description={description} statsLabel={figures.label} stats={figures.stats} loading={figures.loading} actions={actions} />
      {sections}
      <Toolbar main {...toolbar} />
      {children}
    </>
  );
}
