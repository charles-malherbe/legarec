import { accountData, personName, ROLE_LABELS } from '@legarec/contracts';
import { useApi } from '@legarec/espace/src/app/data';
import { useCurrentUser } from '@legarec/espace/src/app/session';
import { useTabParam } from '@legarec/espace/src/app/tabs';
import { ACCOUNT_SECTIONS, ACCOUNT_SLUGS, AccountSection, type AccountSectionId } from '@legarec/espace/src/features/account/AccountPage';
import { Avatar, BoutonLibre, EtatListe, PageHeader, VoletSections, type IconName } from '@legarec/ui';
import { useEffect, useRef, useState } from 'react';
import css from './AccountWindow.module.css';

/** The sections by what they are about; their names are those of the web application. */
const GROUPS: { title: string; ids: AccountSectionId[] }[] = [
  { title: 'Moi', ids: ['profil', 'activite'] },
  { title: 'Sécurité', ids: ['securite', 'coffre'] },
  { title: 'Réglages', ids: ['notifications', 'preferences'] },
  { title: 'Cabinet', ids: ['kit', 'modeles'] },
];
const ICONS: Record<AccountSectionId, IconName> = {
  profil: 'user',
  activite: 'clock',
  securite: 'shield',
  coffre: 'key',
  notifications: 'bell',
  preferences: 'sliders',
  kit: 'image',
  modeles: 'file-word',
};
/** Under the name of the section, what is found there. */
const ABOUT: Record<AccountSectionId, string> = {
  profil: 'Vos coordonnées, votre signature d’e-mail, vos absences et votre remplaçant.',
  activite: 'Ce que vous avez fait dans Legarec, jour après jour.',
  securite: 'Mot de passe, double authentification, sessions ouvertes et verrouillage de cet ordinateur.',
  coffre: 'Vos mots de passe, codes et notes importantes, visibles par vous seul.',
  notifications: 'Comment vous êtes prévenu, dans Legarec, par e-mail et sur cet ordinateur.',
  preferences: 'Thème, taille du texte et densité des tableaux.',
  kit: 'Logos, couleurs et textes de présentation du cabinet.',
  modeles: 'Factures, devis, contrats et courriers en fichiers Word, à remplir à la main.',
};
const LABELS = Object.fromEntries(ACCOUNT_SECTIONS) as Record<AccountSectionId, string>;

/**
 * « Mon compte » in the desktop application, written for its window (28/12/2026, « Réécrire la partie accéder à mon compte
 * et sous page »): who is signed in at the head of the column, the sections by what they are about, and on the right the
 * section chosen under its name, with the parts it holds to jump to. What each section does (password, double
 * authentication, sessions, vault, notifications) is read from the web application: no rule is written twice.
 */
export function AccountWindow() {
  const user = useCurrentUser();
  const { data, error, refetch } = useApi(accountData, '/account');
  const [asked, setTab] = useTabParam(ACCOUNT_SLUGS, 'profil');
  const tab = ACCOUNT_SECTIONS.some(([id]) => id === asked) ? asked : 'profil';
  const name = personName(user.firstName, user.lastName);
  // What waits in a section is said in the column: a double authentication to turn on.
  const notices: Partial<Record<AccountSectionId, string>> = data && !data.twoFactor.enabled ? { securite: 'Double authentification à activer' } : {};
  const body = useRef<HTMLDivElement>(null);
  const parts = useParts(body, `${tab}:${data ? 'ready' : 'pending'}`);
  return (
    <>
      {/* Who is signed in is said once, at the head of the column. */}
      <PageHeader title="Mon compte" description="Profil, sécurité et réglages" titled />
      <VoletSections
        label="Sections du compte"
        shown={tab}
        top={
          <div className={css.identity}>
            <Avatar title={name} size={40} />
            <span className={css.who}>
              <strong>{name}</strong>
              <span>{ROLE_LABELS[user.role]}</span>
            </span>
          </div>
        }
        groups={GROUPS.map(({ title, ids }) => ({
          title,
          items: ids.map((id) => ({ label: LABELS[id], icon: ICONS[id], current: id === tab, notice: notices[id], onPress: () => setTab(id) })),
        }))}
      >
        <header className={css.head}>
          <h2>{LABELS[tab]}</h2>
          <p>{ABOUT[tab]}</p>
          {parts.length > 2 && (
            <nav aria-label="Dans cette section" className={css.parts}>
              {parts.map((part) => (
                <BoutonLibre key={part.title} className={css.part} onClick={() => part.node.scrollIntoView?.({ block: 'start', behavior: 'smooth' })}>
                  {part.title}
                </BoutonLibre>
              ))}
            </nav>
          )}
        </header>
        <div ref={body} className={css.body}>
          {data ? <AccountSection id={tab} data={data} /> : <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />}
        </div>
      </VoletSections>
    </>
  );
}

/** The parts of the section shown, read from their titles once drawn: the section of the web application names them. */
function useParts(body: React.RefObject<HTMLDivElement | null>, shown: string) {
  const [parts, setParts] = useState<{ title: string; node: HTMLElement }[]>([]);
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const read = () => {
      const found = [...root.querySelectorAll<HTMLElement>('section > :first-child h2')].map((node) => ({
        title: node.textContent ?? '',
        node: node.closest('section') ?? node,
      }));
      setParts((before) => (before.length === found.length && before.every((part, at) => part.node === found[at]?.node) ? before : found));
    };
    read();
    // A part may come later (a card shown once its data is read) or go (a form closed).
    const watch = new MutationObserver(read);
    watch.observe(root, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [body, shown]);
  return parts;
}
