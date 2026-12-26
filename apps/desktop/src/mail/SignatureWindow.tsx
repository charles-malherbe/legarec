import { phoneE164 } from '@legarec/contracts';
import { Alerte, Bouton, Champ, ChampCouleur, DepotFichiers, FenetreModale } from '@legarec/ui';
import { useState } from 'react';
import type { MailCard } from '../native/bridge';
import { cardHtml, drawnLogo, NEW_CARD, readsOnWhite, siteUrl } from './card';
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
  const [card, setCard] = useState(start.card ?? NEW_CARD);
  const [logo, setLogo] = useState(start.logo);
  const [failure, setFailure] = useState<{ title: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof MailCard) => (value: string) => setCard((current) => ({ ...current, [key]: value }));
  const badPhone = !!card.phone.trim() && !phoneE164(card.phone);
  const badSite = !!card.site.trim() && !siteUrl(card.site);
  const ready = !badPhone && !badSite && !!(name.firstName.trim() || name.lastName.trim());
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
    if (await onSave({ name: trimmed(name), card: { ...card, role: card.role.trim(), phone: card.phone.trim(), site: card.site.trim() }, logo })) return;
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
        <Champ
          label="Site web"
          optional
          value={card.site}
          maxLength={120}
          autocomplete="off"
          placeholder="www.exemple.fr"
          error={badSite ? 'Cette adresse de site n’est pas valable.' : undefined}
          onChange={set('site')}
        />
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
        {failure && <Alerte tone="danger" title={failure.title} text={failure.text} />}
        <div className={css.actions}>
          <Bouton type="submit" label="Enregistrer la signature" loading={saving} disabled={!ready} />
          <Bouton variant="secondary" label="Annuler" disabled={saving} onPress={onClose} />
        </div>
      </form>
    </FenetreModale>
  );
}
