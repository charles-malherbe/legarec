import { Sidebar, Topbar, type ErrorKind, type PageMaintenanceProps, type SidebarProps, type TopbarProps } from '@legarec/ui';
import { createContext, type ComponentType, type ReactNode } from 'react';
import css from './Shell.module.css';

export interface FrameProps {
  sidebar: SidebarProps;
  topbar: TopbarProps;
  density: string;
  /** The page itself, with its `<main>`. */
  children: ReactNode;
}

/** What holds the pages in a browser: the menu on the left, the bar above the page. */
function WebFrame({ sidebar, topbar, density, children }: FrameProps) {
  return (
    <div className={css.root} data-density={density}>
      <a href="#contenu" className={css.skip}>
        Aller au contenu
      </a>
      <Sidebar {...sidebar} />
      <div className={css.main}>
        <Topbar {...topbar} />
        {children}
      </div>
    </div>
  );
}

/** The way back to the mailbox of the firm, with what waits there. */
export interface MailPlaceOfFirm {
  unread: number | undefined;
  onOpen: () => void;
}

/** What went wrong, for the host that says it with screens of its own (the desktop application, 28/12/2026). */
export interface FailureProps {
  kind: ErrorKind;
  /** What failed, when it is known: the answer of the API, or a request that never left. */
  error?: unknown;
  /** `requestId` of the API, when the screen already read it. */
  reference?: string | null;
  /** « Réessayer »: the session asked again, or the screen drawn again. */
  onRetry?: () => void;
  /** What the screen knows better. */
  text?: string;
  /** The frame of the portal is around it: the menu and the bars stay. */
  framed?: boolean;
}

/**
 * What holds the portal: the browser, or the desktop application (apps/desktop, 24/12/2026), which runs these same screens
 * in its own window. Every screen, its rights and its rules stay here; only what surrounds them changes.
 */
export interface PortalHost {
  Frame: ComponentType<FrameProps>;
  /** The class of `<main>`: its margins follow the frame. */
  pageClassName?: string;
  /**
   * The list of the debtors, written for the window of the desktop application (28/12/2026): one line a debtor, the keys
   * of a list, the debtor chosen beside it. The browser keeps the page of `features/cases/CasesPage`.
   */
  Debtors?: ComponentType;
  /** A creditor, written for that window too (02/01/2027); the browser keeps `features/creditors/CreditorPage`. */
  Creditor?: ComponentType;
  /**
   * What the AI was asked is ready, and waits for a person to validate it (28/12/2026): the desktop application says it with
   * a notification of the computer when its window is not the one looked at. The words name no debtor.
   */
  aiReady?: (what: string) => void;
  /** « Mon compte », written for the window of the desktop application (28/12/2026); the browser keeps `features/account/AccountPage`. */
  Account?: ComponentType;
  /** « Mes messageries », beside that of the firm in E-mails: the application alone can reach it. */
  OwnMailbox?: ComponentType<{ firm?: MailPlaceOfFirm }>;
  /** The messages not read of those mailboxes. */
  ownUnread?: number;
  /** Minutes without activity before the lock screen, chosen on this computer: 30 in a browser, as the API. */
  lockAfter?: number;
  /** On the lock screen, over its card: what waits, in numbers alone (27/12/2026). The application alone knows them. */
  LockFigures?: ComponentType;
  /** That choice, in Mon compte › Sécurité et connexion, under the code; `code`: whether one is set. */
  LockSettings?: ComponentType<{ code: boolean }>;
  /** How this computer says what has just come, in Mon compte › Notifications. */
  NoticeSettings?: ComponentType;
  /** The window of an incoming call is drawn by the application, above the other ones. */
  ownIncomingCall?: boolean;
  /** A window that is not the main one: what has just been received is said there. */
  quiet?: boolean;
  /**
   * Every error screen, written for the window of the application (28/12/2026): an address that leads nowhere and a screen
   * that fails then keep the frame around them. The browser keeps the pages of `packages/ui`.
   */
  Failure?: ComponentType<FailureProps>;
  /** The maintenance of the service, in that window. */
  Maintenance?: ComponentType<PageMaintenanceProps>;
}

export const WEB: PortalHost = { Frame: WebFrame, pageClassName: css.page };
export const HostContext = createContext<PortalHost>(WEB);
