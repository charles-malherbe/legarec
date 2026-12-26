import { isValidSiren, mailboxData, phoneE164, sirenGroups } from '@legarec/contracts';
import { useApi } from '@legarec/espace/src/app/data';
import { Alerte, Bouton, Champ, ChampCouleur, DepotFichiers, FenetreModale, FicheSirene } from '@legarec/ui';
import { useState } from 'react';
import type { MailCard } from '../native/bridge';
import { cardHtml, drawnLogo, isOfFirm, NEW_CARD, readsOnWhite } from './card';
import emblem from './embleme.png?inline';
import { NameFields, trimmed, type Name } from './NameFields';
import css from './OwnMailbox.module.css';

/** Nothing from outside, no script: the logo is inside. White, as the messages are read. */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;
export function SignaturePreview({ html }: { html: string }) {
  return (
    <iframe
      className={css.preview}
      title="Aperçu de la signature"
      sandbox=""
      srcDoc={`<!doctype html><html lang="fr"><head><title>Signature</title>${POLICY}</head><body style="margin:16px;background:#ffffff">${html}</body></html>`}
    />
  );
}

/**
 * What the firm knows of who is signed in, to begin with: its address, and, for their own mailbox, the function and the
 * telephone that the e-mails of the espace carry. A detail not filled in yet (« [ADRESSE DU CABINET] ») is left empty.
 */
function useKnown(address: string, enabled: boolean): Partial<MailCard> {
  const { data } = useApi(mailboxData, '/emails', { enabled });
  if (!enabled || !data) return {};
  const { sender } = data;
  const said = (value: string | null) => (value && !value.startsWith('[') ? value : '');
  return {
    postal: said(sender.firmAddress),
    ...(sender.address.toLowerCase() === address.toLowerCase() && {
      role: said(sender.roleLabel),
      phone: said(sender.phone),
      extension: said(sender.extension),
    }),
  };
}

export interface Signed {
  name: Name;
  card: MailCard;
  logo: string | null;
}

/** « Créer ma signature » (26/12/2026, request of the user): what it says, two colours and a logo, with what the correspondents will see. */
export function SignatureWindow({
  address,
  start,
  onSave,
  onClose,
}: {
  address: string;
  start: { name: Name; card: MailCard | null; logo: string | null };
  /** False when it could not be kept. */
  onSave: (signed: Signed) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(start.name);
  const firm = isOfFirm(address);
  const known = useKnown(address, firm && !start.card);
  const [typed, setTyped] = useState<Partial<MailCard>>({});
  const card: MailCard = { ...NEW_CARD, ...known, ...start.card, ...typed };
  /** Asks the register for the address: neither kept nor shown in the signature. */
  const [siren, setSiren] = useState('');
  const [logo, setLogo] = useState(firm ? emblem : start.logo);
  const [failure, setFailure] = useState<{ title: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof MailCard) => (value: string) => setTyped((current) => ({ ...current, [key]: value }));
  const badPhone = !!card.phone.trim() && !phoneE164(card.phone);
  const ready = !badPhone && !!(name.firstName.trim() || name.lastName.trim());
  const choose = async ([file]: File[]) => {
    setFailure(null);
    try {
      if (file) setLogo(await drawnLogo(file));
    } catch {
      setFailure({ title: 'Logo non ajouté', text: 'Ce fichier ne s’ouvre pas comme une image. Essayez un autre fichier PNG ou JPEG.' });
    }
  };
  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setFailure(null);
    if (
      await onSave({
        name: trimmed(name),
        card: { ...card, role: card.role.trim(), phone: card.phone.trim(), postal: card.postal.trim() },
        logo,
      })
    )
      return;
    setFailure({ title: 'Signature non enregistrée', text: 'Cet ordinateur n’a pas pu la garder. Réessayez.' });
    setSaving(false);
  };
  return (
    <FenetreModale open title={start.card ? 'Modifier ma signature' : 'Créer ma signature'} description={address} onClose={onClose}>
      <form
        className={css.signature}
        aria-label="Signature"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <section className={css.seenBy} aria-labelledby="signature-apercu">
          <h3 id="signature-apercu">Aperçu</h3>
          <SignaturePreview html={cardHtml({ ...trimmed(name), address }, card, logo)} />
        </section>
        <NameFields value={name} onChange={setName} />
        <div className={css.servers}>
          <Champ label="Fonction" optional value={card.role} maxLength={80} autocomplete="off" onChange={set('role')} />
          <Champ label="Adresse e-mail" value={address} readOnly />
        </div>
        <div className={css.servers}>
          <Champ
            label="Téléphone"
            optional
            type="tel"
            value={card.phone}
            maxLength={30}
            autocomplete="off"
            error={badPhone ? 'Ce numéro n’est pas complet.' : undefined}
            onChange={set('phone')}
          />
          <Champ
            label="Poste"
            optional
            inputMode="numeric"
            value={card.extension}
            maxLength={6}
            autocomplete="off"
            onChange={(value) => set('extension')(value.replace(/\D/gu, ''))}
          />
        </div>
        {!firm && (
          <>
            <Champ
              label="SIREN"
              optional
              mask="siren"
              placeholder="123 456 789"
              help="Il sert à trouver l’adresse et n’apparaît pas dans la signature."
              value={siren}
              error={siren.replace(/\s/gu, '').length === 9 && !isValidSiren(siren) ? 'Ce SIREN n’est pas valide : vérifiez les chiffres.' : undefined}
              onChange={setSiren}
              onBlur={() => setSiren(sirenGroups(siren))}
            />
            {isValidSiren(siren) && (
              <FicheSirene
                number={siren}
                intro="Le répertoire Sirene de l’Insee peut donner l’adresse du siège."
                useLabel="Reprendre cette adresse"
                onUse={(record) => set('postal')(`${record.line}, ${record.postalCode} ${record.city}`.slice(0, 160))}
              />
            )}
          </>
        )}
        <Champ label="Adresse" optional value={card.postal} maxLength={160} autocomplete="off" onChange={set('postal')} />
        {firm ? (
          <p className={css.seen}>L’emblème, les couleurs et la mention de confidentialité sont ceux de Legarec. Un clic sur l’emblème ouvre www.legarec.fr.</p>
        ) : (
          <>
            <div className={css.servers}>
              <ChampCouleur
                label="Couleur principale"
                value={card.main}
                onChange={set('main')}
                help={readsOnWhite(card.main) ? 'Votre nom et les liens' : 'Trop claire : votre nom et les liens se liront mal sur fond blanc.'}
              />
              <ChampCouleur label="Couleur secondaire" value={card.accent} onChange={set('accent')} help="Le trait vertical" />
            </div>
            {logo ? (
              <div className={css.logo}>
                <img src={logo} alt="Votre logo" />
                <Bouton variant="secondary" size="sm" label="Retirer le logo" onPress={() => setLogo(null)} />
              </div>
            ) : (
              <DepotFichiers
                label="Logo"
                hint="PNG ou JPEG, 5 Mo au plus. Il est réduit pour les messages."
                accept=".png,.jpg,.jpeg"
                maxMb={5}
                files={[]}
                onChange={(files) => void choose(files)}
              />
            )}
          </>
        )}
        {failure && <Alerte tone="danger" title={failure.title} text={failure.text} />}
        <div className={css.actions}>
          <Bouton type="submit" label="Enregistrer la signature" loading={saving} disabled={!ready} />
          <Bouton variant="secondary" label="Annuler" disabled={saving} onPress={onClose} />
        </div>
      </form>
    </FenetreModale>
  );
}
