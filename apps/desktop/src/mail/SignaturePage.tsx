import { isValidSiren, mailboxData, phoneE164, sirenGroups } from '@legarec/contracts';
import { useApi } from '@legarec/espace/src/app/data';
import { Alerte, Bouton, Carte, Case, Champ, ChampCouleur, FicheSirene, PageHeader } from '@legarec/ui';
import { useEffect, useRef, useState } from 'react';
import type { MailCard } from '../native/bridge';
import { cardHtml, isOfFirm, NEW_CARD, readsOnWhite } from './card';
import { NameFields, trimmed, type Name } from './NameFields';
import css from './OwnMailbox.module.css';
import { RoleField } from './RoleField';

/** Nothing from outside, no script. White, as the messages are read. */
const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`;
export function SignaturePreview({ html, firm }: { html: string; firm: boolean }) {
  return (
    <iframe
      className={css.preview}
      data-firm={firm || undefined}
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
}

/**
 * « Créer ma signature », a page in place of the settings of the mailbox and no window over them (26/12/2026, request of the user):
 * what it says and two colours on the left, what the correspondents will see on the right, always in sight.
 */
export function SignaturePage({
  address,
  start,
  onSave,
  onClose,
}: {
  address: string;
  start: { name: Name; card: MailCard | null };
  /** False when it could not be kept. */
  onSave: (signed: Signed) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(start.name);
  const page = useRef<HTMLDivElement>(null);
  // The button that opened it is gone: the keyboard goes on from the top of the page.
  useEffect(() => page.current?.focus(), []);
  const firm = isOfFirm(address);
  const known = useKnown(address, firm && !start.card);
  const [typed, setTyped] = useState<Partial<MailCard>>({});
  /** Asks the register for the address; written in the signature, and kept, only when the box is ticked. */
  const [siren, setSiren] = useState(sirenGroups(start.card?.siren ?? ''));
  const [sirenShown, setSirenShown] = useState(!!start.card?.siren);
  const card: MailCard = {
    ...NEW_CARD,
    ...known,
    ...start.card,
    ...typed,
    siren: sirenShown && isValidSiren(siren) ? siren.replace(/\s/gu, '') : '',
  };
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof MailCard) => (value: string) => setTyped((current) => ({ ...current, [key]: value }));
  const badPhone = !!card.phone.trim() && !phoneE164(card.phone);
  const ready = !badPhone && !!(name.firstName.trim() || name.lastName.trim());
  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    if (
      await onSave({
        name: trimmed(name),
        card: { ...card, role: card.role.trim(), phone: card.phone.trim(), postal: card.postal.trim() },
      })
    )
      return;
    setFailed(true);
    setSaving(false);
  };
  const title = start.card ? 'Modifier ma signature' : 'Créer ma signature';
  return (
    <div ref={page} role="group" aria-label={title} tabIndex={-1} className={css.signaturePage}>
      <PageHeader titled title={title} description={`${address}, sur cet ordinateur seulement`} />
      <form
        className={css.signature}
        aria-label="Signature"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className={css.seenBy}>
          <Carte region title="Aperçu" description="Ce que vos correspondants verront sous vos messages">
            <SignaturePreview html={cardHtml({ ...trimmed(name), address }, card)} firm={firm} />
          </Carte>
        </div>
        <div className={css.signatureFields}>
          <Carte region title="Vous">
            <div className={css.fields}>
              <NameFields value={name} onChange={setName} />
              <div className={css.servers}>
                <RoleField value={card.role} onChange={set('role')} />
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
            </div>
          </Carte>
          <Carte region title={firm ? 'Le cabinet' : 'Votre entreprise'}>
            <div className={css.fields}>
              {!firm && (
                <>
                  <Champ
                    label="SIREN"
                    optional
                    mask="siren"
                    placeholder="123 456 789"
                    help="Il sert à trouver l’adresse."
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
                  <Case label="Afficher le SIREN dans la signature" checked={sirenShown} onToggle={setSirenShown} />
                </>
              )}
              <Champ label="Adresse" optional value={card.postal} maxLength={160} autocomplete="off" onChange={set('postal')} />
              {firm && <p className={css.seen}>Les couleurs et la mention de confidentialité sont celles de Legarec.</p>}
            </div>
          </Carte>
          {!firm && (
            <Carte region title="Couleurs">
              <div className={css.servers}>
                <ChampCouleur
                  label="Couleur principale"
                  value={card.main}
                  onChange={set('main')}
                  help={readsOnWhite(card.main) ? 'Votre nom et les liens' : 'Trop claire : votre nom et les liens se liront mal sur fond blanc.'}
                />
                <ChampCouleur label="Couleur secondaire" value={card.accent} onChange={set('accent')} help="La barre verticale à gauche" />
              </div>
            </Carte>
          )}
          {failed && <Alerte tone="danger" title="Signature non enregistrée" text="Cet ordinateur n’a pas pu la garder. Réessayez." />}
          <div className={css.keepBar}>
            <Bouton type="submit" label="Enregistrer la signature" loading={saving} disabled={!ready} />
            <Bouton variant="secondary" label="Annuler" disabled={saving} onPress={onClose} />
          </div>
        </div>
      </form>
    </div>
  );
}
