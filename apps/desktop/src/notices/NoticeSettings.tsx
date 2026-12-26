import { Alerte, Bouton, Carte, Icone, Reglage } from '@legarec/ui';
import tones from '@legarec/ui/tones.module.css';
import { use, useEffect, useState } from 'react';
import { AboutContext, usePreferences } from '../frame/about';
import { native, type NoticeChoices, type NoticeKind, type NoticeWay } from '../native/bridge';
import { NOTICE_KINDS, NOTICE_WAYS } from './kinds';
import { Quiet } from './NoticeCentre';
import css from './Notices.module.css';

const LATER = [
  ['10', '10 minutes'],
  ['30', '30 minutes'],
  ['60', '1 heure'],
  ['180', '3 heures'],
].map(([value, label]) => ({ value: value!, label: label! }));
/** What the screen says when a kind has no choice of its own; the call window already rang. */
const wayOf = (choices: NoticeChoices, kind: NoticeKind): NoticeWay => choices.ways[kind] ?? 'banner';

/** Mon compte › Notifications: how this computer says what the API sends. Whether it is sent at all stays above. */
export function NoticeSettings() {
  const { mac } = use(AboutContext);
  const { notices } = usePreferences();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tried, setTried] = useState<boolean | null>(null);
  useEffect(() => {
    const read = () =>
      void native.noticeAllowed().then(
        (answer) => setAllowed(answer),
        () => undefined,
      );
    read();
    // Back from the settings of the system.
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);
  const set = (change: Partial<NoticeChoices>) => native.noticeChoices({ ...notices, ...change });
  const system = mac ? 'macOS' : 'Windows';
  return (
    <Carte title="Sur cet ordinateur" info={`Pendant que vous regardez Legarec, les bandeaux s’affichent dans sa fenêtre. Sinon, ${system} les affiche.`}>
      <div className={css.settings}>
        {' '}
        {allowed === false && (
          <div className={css.blocked}>
            <Alerte
              dismissible={false}
              tone="warning"
              title={`${system} bloque les notifications de Legarec`}
              text={`Autorisez-les dans les réglages de ${system} : sinon, aucun bandeau n’apparaît quand Legarec est réduit.`}
            />
            <Bouton size="sm" variant="secondary" label={`Ouvrir les réglages de ${system}`} onPress={native.noticeSettings} />
          </div>
        )}
        <Quiet />
        {(Object.keys(NOTICE_KINDS) as NoticeKind[]).map((kind) => {
          const { label, detail, icon, tone } = NOTICE_KINDS[kind];
          return (
            <div key={kind} className={css.setting}>
              <span aria-hidden className={`${tones.tone} ${css.mark}`} data-tone={tone}>
                <Icone icon={icon} size={16} />
              </span>
              <Reglage
                first
                kind="select"
                label={label}
                description={detail}
                value={wayOf(notices, kind)}
                options={NOTICE_WAYS}
                onChange={(way) => set({ ways: { ...notices.ways, [kind]: way as NoticeWay } })}
              />
            </div>
          );
        })}
        <Reglage label="Son" description={`Celui de ${system}. Les e-mails ont le leur.`} checked={notices.sound} onToggle={(sound) => set({ sound })} />
        <Reglage
          label="Afficher les noms et les montants"
          description="Désactivez-le pour un écran partagé : seul le sujet s’affiche."
          checked={notices.details}
          onToggle={(details) => set({ details })}
        />
        <Reglage
          kind="select"
          label="« Plus tard » rappelle après"
          value={String(notices.later)}
          options={LATER}
          onChange={(later) => set({ later: Number(later) })}
        />
        <div className={css.attempt}>
          <Bouton size="sm" variant="secondary" icon="bell" label="Essayer" onPress={() => void native.noticeTry().then(setTried, () => setTried(false))} />
          <Bouton size="sm" variant="link" label={`Réglages de ${system}`} onPress={native.noticeSettings} />
          <span role="status" className={css.body}>
            {tried === null ? '' : tried ? 'Notification envoyée. Rien ne s’affiche ? Vérifiez les réglages du système.' : 'La notification n’est pas partie.'}
          </span>
        </div>
      </div>{' '}
    </Carte>
  );
}
