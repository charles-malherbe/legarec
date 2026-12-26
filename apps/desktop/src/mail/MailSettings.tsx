import { Alerte, Bouton, Case, Champ, PageHeader } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { native, type MailAccount, type Tried } from '../native/bridge';
import { cardHtml, cardText, isOfFirm } from './card';
import { NameFields, trimmed } from './NameFields';
import css from './OwnMailbox.module.css';
import { providerOf, troubleText } from './providers';
import { SignaturePage, SignaturePreview, type Signed } from './SignaturePage';
import { isGood, TriedServers } from './Tried';

/** `SIGNATURE` of mail.rs. */
const SIGNATURE = 800;
const refusal = (error: unknown) =>
  error === 'INVALID' ? 'Une information n’est pas valable. Vérifiez le nom, le prénom et les serveurs.' : troubleText(error);
const host = (value: string) => value.trim().toLowerCase();

/**
 * The settings of one personal mailbox (26/12/2026, request of the user): the name and the signature of what it sends, its servers and
 * its password. All of it stays in the vault of the computer. The servers are tried before they are kept.
 */
export function MailSettings({
  owner,
  account,
  onSaved,
  onSigned,
  onRemove,
  onClose,
}: {
  owner: string;
  account: MailAccount;
  onSaved: (account: MailAccount) => void;
  /** The signature is kept by itself, these settings stay open. */
  onSigned: (account: MailAccount) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState({ firstName: account.firstName, lastName: account.lastName });
  const [signature, setSignature] = useState(account.signature);
  const [card, setCard] = useState(account.card);
  const [signing, setSigning] = useState(false);
  const names = useRef<HTMLElement>(null);
  const signed = useRef(false);
  // Back from the page of the signature: the keyboard is where it was left.
  useEffect(() => {
    if (!signing && signed.current) names.current?.focus();
    signed.current = signing;
  }, [signing]);
  const [signReplies, setSignReplies] = useState(account.signReplies);
  const [imap, setImap] = useState(account.imap);
  const [smtp, setSmtp] = useState(account.smtp);
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [tried, setTried] = useState<Tried | null>(null);
  const [pending, setPending] = useState<'test' | 'save' | null>(null);
  /** What was tried is no longer what is typed. */
  const server = (set: (value: string) => void) => (value: string) => {
    set(value);
    setTried(null);
  };
  const usual = providerOf(account.address);
  const moved = !!usual && (host(imap) !== usual.imap || host(smtp) !== usual.smtp);
  const ready = !!host(imap) && !!host(smtp);
  const who = { ...trimmed(name), address: account.address };
  const words = card ? cardText(who, card) : signature.trimEnd();
  /** Kept at once, with the settings as they were: those being typed wait for « Enregistrer ». */
  const sign = async (signed: Signed) => {
    const next = {
      ...account,
      ...signed.name,
      signature: cardText({ ...signed.name, address: account.address }, signed.card),
      signReplies,
      card: signed.card,
    };
    const { address, ...change } = next;
    const kept = await native.mailChange(owner, address, { ...change, password: null }).then(isGood, () => false);
    if (!kept) return false;
    setName(signed.name);
    setCard(signed.card);
    setSigning(false);
    onSigned(next);
    return true;
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || pending) return;
    setFailure(null);
    setTried(null);
    setPending('save');
    const next = { ...trimmed(name), imap: host(imap), smtp: host(smtp), signature: words, signReplies, card };
    try {
      const answer = await native.mailChange(owner, account.address, { ...next, password: password.trim() || null });
      if (isGood(answer)) return onSaved({ address: account.address, ...next });
      setTried(answer);
      setFailure('Les deux serveurs doivent accepter la connexion. Vos réglages précédents restent en place.');
    } catch (error) {
      setFailure(refusal(error));
    }
    setPending(null);
  };
  const test = async () => {
    setFailure(null);
    setTried(null);
    setPending('test');
    try {
      setTried(await native.mailTest(owner, { address: account.address, ...trimmed(name), imap: host(imap), smtp: host(smtp), password: password.trim() }));
    } catch (error) {
      setFailure(refusal(error));
    }
    setPending(null);
  };
  // What is typed in the settings waits here meanwhile.
  if (signing) return <SignaturePage address={account.address} start={{ name, card }} onSave={sign} onClose={() => setSigning(false)} />;
  return (
    <>
      <PageHeader titled title="Réglages de la boîte" description={`${account.address}, sur cet ordinateur seulement`} />
      <form className={css.settings} aria-label="Réglages de la boîte" onSubmit={(event) => void save(event)}>
        <section ref={names} tabIndex={-1} className={layout.card} aria-labelledby="boite-envoi">
          <h2 id="boite-envoi">Nom et signature</h2>
          <NameFields value={name} onChange={setName} />
          {card ? (
            <>
              <SignaturePreview html={cardHtml(who, card)} firm={isOfFirm(account.address)} />
              <div className={css.actions}>
                <Bouton variant="secondary" size="sm" icon="edit" label="Modifier ma signature" onPress={() => setSigning(true)} />
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Revenir à une signature en texte"
                  onPress={() => {
                    setSignature(words);
                    setCard(null);
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <Champ
                label="Signature"
                type="textarea"
                rows={5}
                value={signature}
                onChange={setSignature}
                maxLength={SIGNATURE}
                help="Placée sous chaque nouveau message de cette boîte. Vous pouvez la modifier avant l’envoi."
              />
              <div>
                <Bouton variant="secondary" size="sm" icon="edit" label="Créer ma signature" onPress={() => setSigning(true)} />
              </div>
            </>
          )}
          <Case label="Ajouter aussi la signature aux réponses" checked={signReplies} onToggle={setSignReplies} />
        </section>
        <section className={layout.card} aria-labelledby="boite-serveurs">
          <h2 id="boite-serveurs">Connexion à votre fournisseur</h2>
          <div className={css.servers}>
            <Champ label="Serveur de réception (IMAP)" value={imap} onChange={server(setImap)} help="Connexion chiffrée, port 993" />
            <Champ label="Serveur d’envoi (SMTP)" value={smtp} onChange={server(setSmtp)} help="Connexion chiffrée, port 465 ou 587" />
          </div>
          {moved && (
            <div>
              <Bouton
                variant="secondary"
                size="sm"
                label="Reprendre les serveurs proposés"
                onPress={() => {
                  setTried(null);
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
            onChange={server(setPassword)}
            autocomplete="off"
            help="Laissez vide pour garder celui enregistré. À remplir s’il a changé chez votre fournisseur."
          />
          <div>
            <Bouton
              variant="secondary"
              size="sm"
              label="Tester la connexion"
              loading={pending === 'test'}
              disabled={!ready || pending !== null}
              onPress={() => void test()}
            />
          </div>
          {tried && <TriedServers tried={tried} />}
        </section>
        {failure && <Alerte tone="danger" title={tried || pending !== 'test' ? 'Réglages non enregistrés' : 'Test impossible'} text={failure} />}
        <div className={css.leave}>
          <div className={css.actions}>
            <Bouton type="submit" label="Enregistrer" loading={pending === 'save'} disabled={!ready || pending === 'test'} />
            <Bouton variant="secondary" label="Annuler" disabled={pending !== null} onPress={onClose} />
          </div>
          <Bouton variant="danger-outline" label="Retirer cette boîte" disabled={pending !== null} onPress={onRemove} />
        </div>
      </form>
    </>
  );
}
