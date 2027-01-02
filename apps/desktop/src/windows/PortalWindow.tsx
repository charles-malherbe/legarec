import { App } from '@legarec/espace/src/app/App';
import { HostContext, type PortalHost } from '@legarec/espace/src/app/host';
import { AffichageCompact } from '@legarec/ui';
import { useMemo } from 'react';
import { BrowserRouter } from 'react-router';
import { AccountWindow } from '../account/AccountWindow';
import { aiReady } from '../ai/ready';
import { CreditorWindow } from '../creditors/CreditorWindow';
import { DebtorsWindow } from '../debtors/DebtorsWindow';
import { CaseFailure, Failure } from '../errors/Failure';
import { MaintenanceWindow } from '../errors/MaintenanceWindow';
import { CaseFrame, DesktopFrame } from '../frame/DesktopFrame';
import frame from '../frame/Frame.module.css';
import { WindowControls } from '../frame/WindowControls';
import { AboutContext, useAbout } from '../frame/about';
import { LockFigures } from '../frame/LockFigures';
import { LockSettings } from '../frame/LockSettings';
import type { About } from '../native/bridge';
import { NoticeSettings } from '../notices/NoticeSettings';
import { OwnMailbox } from '../mail/OwnMailbox';
import { totalOf, useUnread } from '../mail/unread';
import { UpdateWindow } from './UpdateWindow';

/** The portal itself, every screen of it, in the frame of the application; `detached`: a case in its own window. */
export function PortalWindow({ about, detached }: { about: About; detached: boolean }) {
  const now = useAbout(about);
  const { lockAfter } = now.preferences;
  const ownUnread = totalOf(useUnread());
  const host = useMemo<PortalHost>(
    () => ({
      Frame: detached ? CaseFrame : DesktopFrame,
      pageClassName: frame.page,
      ...(detached ? {} : { Debtors: DebtorsWindow, Creditor: CreditorWindow, Account: AccountWindow, OwnMailbox, LockFigures, LockSettings, NoticeSettings }),
      ownUnread,
      lockAfter,
      // What goes wrong is said by screens of the application, in its window (28/12/2026).
      aiReady,
      Failure: detached ? CaseFailure : Failure,
      Maintenance: MaintenanceWindow,
      ownIncomingCall: true,
      // The native side says what has just come, by a banner of the system or a card (notices.rs).
      quiet: true,
    }),
    [detached, lockAfter, ownUnread],
  );
  return (
    <AboutContext value={now}>
      <BrowserRouter>
        <HostContext value={host}>
          {/* The sign-in, lock and error pages have no frame: they scroll here. */}
          <div className={frame.window}>
            <AffichageCompact value>
              <App />
            </AffichageCompact>
          </div>
        </HostContext>
      </BrowserRouter>
      <WindowControls mac={about.mac} whole={!detached} />
      {!detached && <UpdateWindow />}
    </AboutContext>
  );
}
