import { caseDetail, caseLabel } from '@legarec/contracts';
import { useApi } from '@legarec/espace/src/app/data';
import type { FrameProps } from '@legarec/espace/src/app/host';
import {
  BandeauDelegation,
  EcranApplication,
  Initiale,
  MenuBureau,
  Topbar,
  useToast,
  type FaitsDePage,
  type RechercheDePage,
  type TopbarProps,
} from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { use, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { appWindow, native, onNative } from '../native/bridge';
import { caseOf } from '../native/feel';
import { useCurrentUser } from '@legarec/espace/src/app/session';
import { useWatchUnread } from '../mail/unread';
import { onSaved } from '../native/host';
import { NoticeCentre } from '../notices/NoticeCentre';
import { useNotices } from '../notices/useNotices';
import { AboutContext } from './about';
import css from './Frame.module.css';
import { useMenu } from './menu';
import { TitleLead } from './TitleLead';
import { PaneSlot } from './pane';
import { StatusBar } from './StatusBar';

/** The title bar is navy: the buttons of the window are white on it. */
function useFrame(height: number, foot = 0): void {
  useLayoutEffect(() => {
    const { dataset, style } = document.documentElement;
    dataset.frame = '';
    style.setProperty('--title-bar', `${height}px`);
    // The messages stand above the status bar.
    style.setProperty('--status-bar', `${foot}px`);
    return () => {
      delete dataset.frame;
      style.removeProperty('--title-bar');
      style.removeProperty('--status-bar');
    };
  }, [height, foot]);
}

/** « Actualiser » reads the data again, never the page: what is being typed stays. */
function useRefresh(): () => void {
  const client = useQueryClient();
  const refresh = () => void client.invalidateQueries();
  const run = useRef(refresh);
  useEffect(() => {
    run.current = refresh;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'F5' && !((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'r')) return;
      event.preventDefault();
      run.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return () => run.current();
}

/** The keys of a software on Windows; on a Mac, the menu bar has them. */
function useKeys(mac: boolean, lock: () => void): void {
  const navigate = useNavigate();
  const run = useRef<(event: KeyboardEvent) => boolean>(() => false);
  useEffect(() => {
    run.current = (event) => {
      const { key, altKey, ctrlKey, shiftKey } = event;
      if (altKey && !ctrlKey && !shiftKey && (key === 'ArrowLeft' || key === 'ArrowRight')) void navigate(key === 'ArrowLeft' ? -1 : 1);
      else if (ctrlKey && !altKey && !shiftKey && key.toLowerCase() === 'w') void appWindow().close();
      else if (ctrlKey && !altKey && !shiftKey && key === ',') native.openPage('/compte?onglet=preferences');
      else if (ctrlKey && !altKey && !shiftKey && key.toLowerCase() === 'l') lock();
      else return false;
      return true;
    };
  });
  useEffect(() => {
    if (mac) return;
    const onKey = (event: KeyboardEvent) => {
      if (run.current(event)) event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mac]);
}

/** « Verrouiller »; without a code of four digits, the page where it is chosen, as in the menu of the account. */
const lockOf = ({ onLock, lockHref = '/compte?onglet=securite' }: FrameProps['topbar']) => onLock ?? (() => native.openPage(lockHref));

/** The computer was locked (presence.rs): so is Legarec, when a code can open it again. */
function useLockWithComputer(onLock: (() => void) | undefined): void {
  const run = useRef(onLock);
  useEffect(() => {
    run.current = onLock;
  });
  useEffect(() => onNative('lock', () => run.current?.()), []);
}

function useSavedFiles(): void {
  const toast = useToast();
  useEffect(
    () =>
      onSaved((file) =>
        toast(
          file
            ? {
                message: file.downloads ? 'Fichier enregistré dans Téléchargements.' : 'Fichier enregistré.',
                action: { label: 'Ouvrir', run: () => native.openFile(file.id) },
                more: { label: 'Afficher dans le dossier', run: () => native.showFile(file.id) },
              }
            : { message: 'Le fichier n’a pas pu être enregistré. Vérifiez l’espace libre du disque.', tone: 'danger' },
        ),
      ),
    [toast],
  );
}

/** The page is the only part that scrolls; another page starts at its top. */
function Page({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [pathname]);
  return (
    <div ref={box} data-scroll-root className={css.scroll}>
      {children}
    </div>
  );
}

/** What the menus of the system and the notifications ask of the main window. */
function useMenus(refresh: () => void, lock: () => void): void {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const act = useRef<(action: string) => void>(() => undefined);
  useEffect(() => {
    act.current = (action) => {
      const key = caseOf(pathname);
      if (action === 'search') void navigate(pathname + search, { state: { search: true } });
      else if (action === 'back') void navigate(-1);
      else if (action === 'forward') void navigate(1);
      else if (action === 'reload') refresh();
      else if (action === 'lock') lock();
      else if (action === 'keys') document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
      else if (action === 'window' && key) native.openCase(key);
    };
  });
  useEffect(() => onNative<string>('do', (action) => act.current(action)), []);
  // Asked before this window could listen (a link that starts the application, a sign-in still to do), the page waited.
  useEffect(() => {
    const take = () =>
      void native.takePage().then(
        (goal) => goal && void navigate(goal.page, { state: goal.letter && { letter: goal.letter } }),
        () => undefined,
      );
    take();
    return onNative('go', take);
  }, [navigate]);
}

const FILTER = 'filter:';
/**
 * One search field for the whole window (request of the user, 28/12/2026): the pages draw none, and hand the words their
 * list is filtered by to the search of the title bar. After what it finds everywhere, it offers to keep them for the page
 * shown (« Filtrer les e-mails : dupont »): the only result when the words are those of a subject or of a number that
 * the search of the cases does not know.
 */
function usePageSearch(search: TopbarProps['search']) {
  const [pages, setPages] = useState<Record<string, RechercheDePage>>({});
  const onSearch = useCallback(
    (id: string, page: RechercheDePage | null) =>
      setPages((current) => {
        const others = Object.fromEntries(Object.entries(current).filter(([key]) => key !== id));
        return page ? { ...others, [id]: page } : others;
      }),
    [],
  );
  const typed = search.query.trim();
  const own = typed
    ? Object.entries(pages).map(([id, page]) => ({
        id: `${FILTER}${id}`,
        group: 'Dans cette page',
        title: `${page.label} : « ${typed} »`,
        sub: 'Garder ce qui contient ces mots dans la page affichée',
        href: '',
        initials: '',
        kind: 'filter' as const,
      }))
    : [];
  const whole: TopbarProps['search'] = {
    ...search,
    hits: [...search.hits, ...own],
    onOpen: (hit) => {
      const page = hit.id.startsWith(FILTER) ? pages[hit.id.slice(FILTER.length)] : undefined;
      if (page) page.onQuery(typed);
      else search.onOpen(hit);
    },
  };
  return { search: whole, onSearch };
}

/** The window of the mock-up: the title bar with the search, the menu, the page, what is chosen beside it, the status bar. */
export function DesktopFrame({ sidebar, topbar, density, children }: FrameProps) {
  const { mac } = use(AboutContext);
  const { delegation, ...bar } = topbar;
  const { search, onSearch } = usePageSearch(topbar.search);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [facts, setFacts] = useState<FaitsDePage | null>(null);
  const { pathname } = useLocation();
  const entries = [...sidebar.groups.flatMap((group) => group.items), ...(sidebar.footer ?? [])];
  const place = { label: entries.find((entry) => entry.href === sidebar.active)?.label, exact: pathname === sidebar.active };
  const lock = lockOf(topbar);
  const { folded, over, toggle, leave } = useMenu(sidebar.collapsed ?? false, sidebar.onCollapsed);
  useFrame(44, 28);
  useWatchUnread(useCurrentUser().userId);
  useMenus(useRefresh(), lock);
  useKeys(mac, lock);
  useLockWithComputer(topbar.onLock);
  useSavedFiles();
  useNotices();
  const lead = <TitleLead mac={mac} folded={folded} onMenu={toggle} />;
  return (
    <div className={css.root} data-density={density} data-mac={mac || undefined}>
      <a href="#contenu" className={css.skip}>
        Aller au contenu
      </a>
      <Topbar {...bar} search={search} desktop={{ lead, searchKeys: mac ? '⌘ K' : 'Ctrl K', Centre: NoticeCentre }} />
      <div className={css.body}>
        {over && <div aria-hidden className={css.held} />}
        <MenuBureau {...sidebar} folded={folded} over={over} onLeave={leave} />
        <PaneSlot value={slot}>
          {/* Above the page alone: the menu never moves from one page to another. */}
          <div className={css.column}>
            {delegation && <BandeauDelegation {...delegation} />}
            <EcranApplication menu={place} onFacts={setFacts} onSearch={onSearch}>
              <Page>{children}</Page>
            </EcranApplication>
          </div>
        </PaneSlot>
        <div ref={setSlot} className={css.slot} />
      </div>
      <StatusBar extension={topbar.account.extension} presence={topbar.presence.value} page={facts} />
    </div>
  );
}

/** A case in its own window: its name and reference in the title bar, and nothing around the page. */
export function CaseFrame({ topbar, density, children }: FrameProps) {
  const { mac } = use(AboutContext);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const key = caseOf(pathname);
  const shown = useRef(pathname);
  const { data } = useApi(caseDetail, `/cases/${key}`, { enabled: !!key });
  useFrame(36);
  useRefresh();
  useKeys(mac, lockOf(topbar));
  useSavedFiles();
  // Another page belongs to the main window; the case stays in this one.
  useEffect(() => {
    if (key) {
      shown.current = pathname;
      return;
    }
    native.openPage(pathname + search);
    void navigate(shown.current, { replace: true });
  }, [key, pathname, search, navigate]);
  return (
    <div className={css.root} data-density={density}>
      <header data-dark data-tauri-drag-region="deep" className={css.caseBar} data-mac={mac || undefined}>
        <Initiale label="" />
        <span className={css.caseName}>{data ? `${data.name} · ${caseLabel(data.identifier, data.reference)}` : 'Dossier'}</span>
      </header>
      <div className={css.body}>
        <Page>{children}</Page>
      </div>
    </div>
  );
}
