import { Collapsible, Slot } from 'radix-ui';
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../cn';
import { Separator } from './separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip';

/*
 * shadcn/ui « Sidebar » (20/12/2026, request of the user), in its Radix version, as the rest of the library. What differs
 * from the copy of shadcn:
 * - no cookie: the state is remembered in the profile of the person, by the screen that holds the menu;
 * - no Ctrl+B: it is « bold » in our text editor;
 * - under 1024 px, the same panel becomes a drawer by its CSS, with our trap of the focus, in place of the Sheet of Radix,
 *   whose guards of focus fail axe (`aria-hidden-focus`);
 * - no ring on focus: « Focus renforcé » draws it for the whole portal.
 */
interface SidebarContextProps {
  state: 'expanded' | 'collapsed';
  /** Open as a drawer, on a narrow screen. */
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  toggleSidebar: () => void;
}
const SidebarContext = createContext<SidebarContextProps | null>(null);

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) throw new Error('useSidebar must be used within a SidebarProvider.');
  return context;
}

export interface SidebarProviderProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openMobile: boolean;
  onOpenMobileChange: (open: boolean) => void;
  children: ReactNode;
}

export function SidebarProvider({ open, onOpenChange, openMobile, onOpenMobileChange, children }: SidebarProviderProps) {
  const value = useMemo<SidebarContextProps>(
    () => ({
      // A drawer always shows the names.
      state: open || openMobile ? 'expanded' : 'collapsed',
      openMobile,
      setOpenMobile: onOpenMobileChange,
      toggleSidebar: () => onOpenChange(!open),
    }),
    [open, onOpenChange, openMobile, onOpenMobileChange],
  );
  return (
    <SidebarContext.Provider value={value}>
      <TooltipProvider>{children}</TooltipProvider>
    </SidebarContext.Provider>
  );
}

/** The panel: a `<nav>`, that its parts read through `group` (`data-collapsible=icon` once folded). */
export function Sidebar({ className, ...props }: ComponentProps<'nav'>) {
  const { state, openMobile } = useSidebar();
  const folded = state === 'collapsed';
  return (
    <nav
      data-slot="sidebar"
      data-state={state}
      data-collapsible={folded ? 'icon' : ''}
      data-collapsed={folded || undefined}
      data-open={openMobile || undefined}
      className={cn('group bg-sidebar text-sidebar-foreground', className)}
      {...props}
    />
  );
}

export function SidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-header" className={cn('flex flex-col gap-2', className)} {...props} />;
}
export function SidebarContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-content" className={cn('flex flex-col gap-2.5', className)} {...props} />;
}
export function SidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-footer" className={cn('mt-auto flex shrink-0 flex-col gap-1 pt-2', className)} {...props} />;
}
export function SidebarSeparator({ className, ...props }: ComponentProps<typeof Separator>) {
  return <Separator data-slot="sidebar-separator" className={cn('mx-2 my-1 w-auto bg-sidebar-border', className)} {...props} />;
}

/** A section that opens and closes (« Collapsible SidebarGroup » of shadcn). */
export function SidebarGroup({ className, ...props }: ComponentProps<typeof Collapsible.Root>) {
  return <Collapsible.Root data-slot="sidebar-group" className={cn('group/collapsible flex w-full min-w-0 flex-col', className)} {...props} />;
}
export function SidebarGroupLabel({ className, ...props }: ComponentProps<typeof Collapsible.Trigger>) {
  return (
    <Collapsible.Trigger
      data-slot="sidebar-group-label"
      className={cn(
        'm-0 flex h-control-xs w-full shrink-0 cursor-pointer appearance-none items-center justify-between rounded-md border-0 bg-transparent px-2 text-left text-xs font-medium text-text-3 [font-family:inherit] hover:text-sidebar-accent-foreground',
        '[&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:transition-transform [&>svg]:duration-200 group-data-[state=open]/collapsible:[&>svg]:rotate-90',
        className,
      )}
      {...props}
    />
  );
}
export function SidebarGroupContent({ className, ...props }: ComponentProps<typeof Collapsible.Content>) {
  return <Collapsible.Content data-slot="sidebar-group-content" className={cn('w-full', className)} {...props} />;
}

export function SidebarMenu({ className, ...props }: ComponentProps<'ul'>) {
  return <ul data-slot="sidebar-menu" className={cn('m-0 flex w-full min-w-0 list-none flex-col gap-px p-0', className)} {...props} />;
}
export function SidebarMenuItem({ className, ...props }: ComponentProps<'li'>) {
  return <li data-slot="sidebar-menu-item" className={cn('group/menu-item relative', className)} {...props} />;
}

export interface SidebarMenuButtonProps extends ComponentProps<'button'> {
  asChild?: boolean;
  isActive?: boolean;
  /** The name shown beside the icon once the menu is folded. */
  tooltip?: string;
}
export function SidebarMenuButton({ asChild = false, isActive = false, tooltip, className, ...props }: SidebarMenuButtonProps) {
  const { state } = useSidebar();
  const Comp = asChild ? Slot.Root : 'button';
  const button = (
    <Comp
      data-slot="sidebar-menu-button"
      data-active={isActive}
      className={cn(
        'relative box-border m-0 flex h-control-sm w-full cursor-pointer appearance-none items-center gap-2.5 overflow-hidden rounded-md border-0 bg-transparent px-2 text-left text-base leading-normal font-medium text-sidebar-foreground! no-underline [font-family:inherit]',
        // The links of the dark mode have a colour of their own (tokens.css): the menu keeps its own, hence the « ! ».
        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground!',
        'data-[active=true]:bg-sidebar-accent data-[active=true]:font-semibold data-[active=true]:text-sidebar-accent-foreground!',
        'data-soon:text-text-3!',
        'group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
        '[&>svg]:size-[1.125rem] [&>svg]:shrink-0 [&>svg]:text-text-3 data-[active=true]:[&>svg]:text-marine-text',
        className,
      )}
      {...props}
    />
  );
  if (!tooltip) return button;
  return (
    // Always the same tree, so that the button that folds the menu keeps the focus; only the name comes and goes.
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      {state === 'collapsed' && (
        <TooltipContent side="right" align="center">
          {tooltip}
        </TooltipContent>
      )}
    </Tooltip>
  );
}

export interface SidebarMenuBadgeProps extends ComponentProps<'span'> {
  /** `action`: it waits for someone of the firm, in gold; `new`: it has just come, in blue; `plain`: a figure, no more. */
  tone?: 'action' | 'new' | 'plain';
}
/** The count of an entry: inside its link, which says it too. */
export function SidebarMenuBadge({ className, tone = 'plain', ...props }: SidebarMenuBadgeProps) {
  return (
    <span
      data-slot="sidebar-menu-badge"
      data-tone={tone}
      className={cn(
        'pointer-events-none ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full text-xs font-medium text-text-3 tabular-nums select-none',
        'data-[tone=action]:bg-or data-[tone=action]:px-1.5 data-[tone=action]:font-bold data-[tone=action]:text-brand-marine',
        'data-[tone=new]:bg-marine data-[tone=new]:px-1.5 data-[tone=new]:font-bold data-[tone=new]:text-primary-foreground',
        className,
      )}
      {...props}
    />
  );
}

/** The edge of the menu folds it and unfolds it with the mouse; the keyboard has the button at the foot of the menu. */
export function SidebarRail({ className, ...props }: ComponentProps<'button'>) {
  const { toggleSidebar, state } = useSidebar();
  return (
    <button
      type="button"
      data-slot="sidebar-rail"
      aria-hidden
      tabIndex={-1}
      onClick={toggleSidebar}
      className={cn(
        'absolute inset-y-0 -right-2 m-0 w-4 appearance-none border-0 bg-transparent p-0 after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 hover:after:bg-border-strong',
        state === 'collapsed' ? 'cursor-e-resize' : 'cursor-w-resize',
        className,
      )}
      {...props}
    />
  );
}
