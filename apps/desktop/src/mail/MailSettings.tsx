import { Alerte, Bouton, Case, Champ, PageHeader } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type FormEvent } from 'react';
import { native, type MailAccount } from '../native/bridge';
import css from './OwnMailbox.module.css';
import { providerOf, troubleText } from './providers';

/** `SIGNATURE` of mail.rs. */
const SIGNATURE = 800;
const host = (value: string) => value.trim().toLowerCase();

/**
 * The settings of one personal mailbox (26/12/2026, request of the user): the name and the signature of what it sends, its servers and
 * its password. All of it stays in the vault of the computer. The servers are tried before they are kept.
 */
export function MailSettings({
  owner,
  account,
  onSaved,
  onRemove,
  onClose,
}: {
  owner: string;
  account: MailAccount;
  onSaved: (account: MailAccount) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [signature, setSignature] = useState(account.signature);
  const [signReplies, setSignReplies] = useState(account.signReplies);
  const [imap, setImap] = useState(account.imap);
  const [smtp, setSmtp] = useState(account.smtp);
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const usual = providerOf(account.address);
  const moved = !!usual && (host(imap) !== usual.imap || host(smtp) !== usual.smtp);
  const ready = !!host(imap) && !!host(smtp);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || pending) return;
    setFailure(null);
    setPending(true);
    const next = { name: name.trim(), imap: host(imap), smtp: host(smtp), signature: signature.trimEnd(), signReplies };
    try {
      await native.mailChange(owner, account.address, { ...next, password: password.trim() || null });
      onSaved({ address: account.address, ...next });
    } catch (error) {
      setFailure(error === 'INVALID' ? 'Une information n’est pas valable. Vérifiez le nom et les serveurs.' : troubleText(error));
      setPending(false);
    }
  };
  return (
    <>
      <PageHeader title="Réglages de la boîte" description={`${account.address}, sur cet ordinateur seulement`} />
      <form className={css.settings} aria-label="Réglages de la boîte" onSubmit={(event) => void save(event)}>
        <section className={layout.card} aria-labelledby="boite-envoi">
          <h2 id="boite-envoi">Nom et signature</h2>
          <Champ
            label="Nom affiché"
            value={name}
            onChange={setName}
            maxLength={120}
            autocomplete="off"
            help="Vos correspondants le voient à côté de votre adresse."
          />
          <Champ
            label="Signature"
            type="textarea"
            rows={5}
            value={signature}
            onChange={setSignature}
            maxLength={SIGNATURE}
            help="Placée sous chaque nouveau message de cette boîte. Vous pouvez la modifier avant l’envoi."
          />
          <Case label="Ajouter aussi la signature aux réponses" checked={signReplies} onToggle={setSignReplies} />
        </section>
        <section className={layout.card} aria-labelledby="boite-serveurs">
          <h2 id="boite-serveurs">Connexion à votre fournisseur</h2>
          <div className={css.servers}>
            <Champ label="Serveur de réception (IMAP)" value={imap} onChange={setImap} help="Connexion chiffrée, port 993" />
            <Champ label="Serveur d’envoi (SMTP)" value={smtp} onChange={setSmtp} help="Connexion chiffrée, port 465 ou 587" />
          </div>
          {moved && (
            <div>
              <Bouton
                variant="secondary"
                size="sm"
                label="Reprendre les serveurs proposés"
                onPress={() => {
                  setImap(usual.imap);
                  setSmtp(usual.smtp);
                }}
              />
            </div>
          )}
          <Champ
            label="Nouveau mot de passe"
            type="password"
            value={password}
            onChange={setPassword}
            autocomplete="off"
            help="Laissez vide pour garder celui enregistré. À remplir s’il a changé chez votre fournisseur."
          />
        </section>
        {failure && <Alerte tone="danger" title="Réglages non enregistrés" text={failure} />}
        <div className={css.leave}>
          <div className={css.actions}>
            <Bouton type="submit" label="Enregistrer" loading={pending} disabled={!ready} />
            <Bouton variant="secondary" label="Annuler" disabled={pending} onPress={onClose} />
          </div>
          <Bouton variant="danger-outline" label="Retirer cette boîte" disabled={pending} onPress={onRemove} />
        </div>
      </form>
    </>
  );
}
