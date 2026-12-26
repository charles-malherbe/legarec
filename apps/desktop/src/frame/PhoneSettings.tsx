import { Alerte, Bouton, ChampTelephone, FenetreModale } from '@legarec/ui';
import { phoneE164 } from '@legarec/contracts';
import { use, useEffect, useState } from 'react';
import { native, onNative, type Phone } from '../native/bridge';
import { AboutContext } from './about';
import css from './PhoneSettings.module.css';

/** What 3CX gives Legarec when it starts it: it writes the number in place of its own word. */
const PARAMETER = 'legarec://appel/%CallerNumber%';
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const TRIED = {
  case: 'Le dossier est trouvé : la fenêtre d’appel s’ouvre en haut à droite de l’écran.',
  unknown: 'Aucun dossier ouvert ne porte ce numéro, parmi ceux que vous lisez.',
  refused: 'La recherche du dossier n’est pas disponible pour le moment. Réessayez plus tard.',
} as const;

/**
 * « Appels avec 3CX » (26/12/2026): the licence of 4 extensions gives no API, so the two applications of this computer speak to
 * each other. Which one takes the numbers, what to write in 3CX for the case of a caller to open, and a try without calling.
 */
export function PhoneSettings({ onClose }: { onClose: () => void }) {
  const { mac } = use(AboutContext);
  const [phone, setPhone] = useState<Phone | null>(null);
  const [number, setNumber] = useState('');
  const [tried, setTried] = useState<keyof typeof TRIED | null>(null);
  useEffect(() => {
    const read = () =>
      void native.phone().then(
        (found) => setPhone(found),
        () => undefined,
      );
    read();
    // Back from the settings of the system, or 3CX just told of a number.
    window.addEventListener('focus', read);
    const stop = onNative('told', read);
    return () => {
      window.removeEventListener('focus', read);
      stop();
    };
  }, []);
  const asked = phoneE164(number);
  const attempt = async () => {
    if (asked) setTried(await native.tryCall(asked).catch(() => 'refused' as const));
  };
  const ready = !!phone?.handler && /3cx/iu.test(phone.handler);
  return (
    <FenetreModale open size="form" title="Appels avec 3CX" onClose={onClose}>
      <div className={css.root}>
        <section className={css.part}>
          <h3>Appeler un débiteur</h3>
          {phone && (
            <Alerte
              dismissible={false}
              tone={ready ? 'success' : 'warning'}
              title={
                ready ? '3CX passe vos appels' : phone.handler ? `Vos appels s’ouvrent avec « ${phone.handler} »` : 'Aucune application ne passe vos appels'
              }
              text={
                ready
                  ? '« Appeler » compose le numéro dans 3CX. Une petite fenêtre suit l’appel, puis note son résultat dans le dossier.'
                  : `Choisissez 3CX pour les liens « tel » dans les réglages de ${mac ? 'votre Mac' : 'Windows'} : « Appeler » composera alors le numéro.`
              }
            />
          )}
          {phone && !ready && !mac && (
            <div>
              <Bouton size="sm" variant="secondary" label="Ouvrir les réglages de Windows" onPress={native.choosePhoneApp} />
            </div>
          )}
        </section>
        <section className={css.part}>
          <h3>Voir le dossier de qui appelle</h3>
          <p>
            {phone?.program
              ? 'Dans les réglages de 3CX, partie « Intégration », demandez de lancer une application externe quand un appel sonne, et copiez-y ces deux lignes. Le nom des réglages peut changer avec la version de 3CX.'
              : 'Si votre application 3CX sait ouvrir une adresse quand un appel sonne, copiez-y celle-ci.'}
          </p>
          <dl className={css.lines}>
            {phone?.program && <Line label="Programme" value={phone.program} />}
            <Line label={phone?.program ? 'Paramètres' : 'Adresse'} value={PARAMETER} />
          </dl>
          <p role="status" className={css.soft}>
            {phone?.toldAt
              ? `Dernier appel signalé par 3CX à ${clock.format(phone.toldAt * 1000)}.`
              : 'Aucun appel signalé par 3CX depuis l’ouverture de Legarec.'}
          </p>
        </section>
        <section className={css.part}>
          <h3>Essayer sans téléphoner</h3>
          <div className={css.attempt}>
            <ChampTelephone free label="Numéro d’un débiteur" value={number} onChange={setNumber} />
            <Bouton variant="secondary" label="Essayer" disabled={!asked} onPress={() => void attempt()} />
          </div>
          <p role="status" className={css.soft}>
            {tried && TRIED[tried]}
          </p>
        </section>
      </div>
    </FenetreModale>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(value).then(
      () => setCopied(true),
      () => undefined,
    );
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <code>{value}</code>
        <Bouton size="sm" variant="secondary" icon="copy" label={copied ? 'Copié' : 'Copier'} ariaLabel={`Copier : ${label}`} onPress={copy} />
      </dd>
    </div>
  );
}
