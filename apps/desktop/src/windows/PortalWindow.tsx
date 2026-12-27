import { App } from '@legarec/espace/src/app/App';
import { HostContext, type PortalHost } from '@legarec/espace/src/app/host';
import { AffichageCompact } from '@legarec/ui';
import { useMemo } from 'react';
import { BrowserRouter } from 'react-router';
import { CasePane } from '../frame/CasePane';
import { CaseFrame, DesktopFrame } from '../frame/DesktopFrame';
import frame from '../frame/Frame.module.css';
import { WindowControls } from '../frame/WindowControls';
import { hasCasePane } from '../frame/pane';
import { SidePane } from '../frame/SidePane';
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
      ...(detached ? {} : { CasePane, SidePane, hasCasePane, OwnMailbox, LockFigures, LockSettings, NoticeSettings }),
      ownUnread,
      lockAfter,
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
