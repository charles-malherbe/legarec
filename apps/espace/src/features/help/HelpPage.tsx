import { emailText, supportTicket, ticketSent } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, Icone, LienEmail, Statut, useConfirm } from '@legarec/ui';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import { ARTICLES, CATEGORIES, articleText, categoryLabel, readingTime } from './articles';
import css from './Help.module.css';

// The same keys as the Topbar (Shell.tsx): « ? » lists them all.
const KEYS = [
  ['Rechercher', '/ ou Ctrl K'],
  ['Action principale de la page', 'N'],
  ['Aller au tableau de bord', 'G puis D'],
  ['Aller aux relances', 'G puis R'],
  ['Aller aux débiteurs', 'G puis B'],
  ['Liste des raccourcis', '?'],
];
const MESSAGE_MAX = 5000;
const SERVICES = ['Application', 'E-mails automatiques (Resend)', 'Messagerie (OVH)', 'Envoi des SMS (SMS Partner)', 'Téléphonie 3CX'];
const SUBJECTS = ['Question sur une fonctionnalité', 'Signaler un problème', 'Accès et compte', 'Facturation'];

export function HelpPage() {
  const [query, setQuery] = useState('');
  // Kept here: « Contactez le support » under an empty search starts the message with what was looked for.
  const [message, setMessage] = useState('');
  const askSupport = () => {
    setMessage((typed) => (typed.trim() ? typed : `Je n’ai pas trouvé d’article sur « ${query.trim()} ».\n\n`));
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#contact textarea')?.focus());
  };
  // The theme is in the address (`/aide?theme=payments`): an article links back to its theme.
  const [params, setParams] = useSearchParams();
  const asked = params.get('theme') ?? '';
  const category = CATEGORIES.some((item) => item.id === asked) ? asked : '';
  const setCategory = (id: string) => setParams(id ? { theme: id } : {}, { replace: true });
  const searching = query.trim() !== '';
  const list = ARTICLES.filter(
    (item) => (!category || item.category === category) && matches(query, item.title, categoryLabel(item.category), articleText(item)),
  );
  // A title that matches comes first.
  const ranked = searching ? [...list].sort((a, b) => Number(matches(query, b.title)) - Number(matches(query, a.title))) : list;
  const shown = searching || category ? ranked : list.filter((item) => item.popular);
  return (
    <>
      <section aria-labelledby="aide-titre" className={css.hero}>
        <h1 id="aide-titre">Comment pouvons-nous vous aider ?</h1>
        <p>Guides pas à pas, réponses aux questions fréquentes et contact du support.</p>
        <div className={css.search}>
          <Champ
            type="search"
            size="lg"
            label="Rechercher dans l’aide"
            hideLabel
            placeholder="Ex. : échéancier, mise en demeure, double authentification…"
            value={query}
            onChange={setQuery}
          />
        </div>
        <div className={css.frequent}>
          <span>Recherches fréquentes :</span>
          {['Échéancier', 'Mise en demeure', 'Double authentification', 'Importer des factures'].map((label) => (
            <button
              key={label}
              type="button"
              className={css.popular}
              onClick={() => {
                setQuery(label);
                setCategory('');
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      <div className={layout.columns}>
        <div className={layout.wide}>
          <section aria-labelledby="cat-titre" className={css.block}>
            <div className={layout.between}>
              <h2 id="cat-titre">Parcourir par thème</h2>
              {category && <Bouton variant="link" size="sm" label="Tous les thèmes" onPress={() => setCategory('')} />}
            </div>
            <div className={css.categories}>
              {CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={category === item.id}
                  className={css.category}
                  onClick={() => setCategory(category === item.id ? '' : item.id)}
                >
                  <span style={{ background: `var(--${item.tone.split('|')[0]})`, color: `var(--${item.tone.split('|')[1]})` }}>
                    <Icone icon={item.icon} size={18} />
                  </span>
                  <span className={layout.text}>
                    <strong>{item.label}</strong>
                    <span>{item.text}</span>
                  </span>
                  <span className={layout.hint}>{count(item.id)}</span>
                </button>
              ))}
            </div>
          </section>
          <Carte
            title={searching ? `Résultats pour « ${query} »` : category ? categoryLabel(category) : 'Articles les plus consultés'}
            description={`${shown.length} article${shown.length > 1 ? 's' : ''}`}
            padding="none"
          >
            {shown.length === 0 && (
              <p className={css.empty}>
                Aucun article ne correspond.{' '}
                <a href="#contact" onClick={askSupport}>
                  Contactez le support
                </a>
                , nous vous répondons sous un jour ouvré.
              </p>
            )}
            <ul className={layout.list}>
              {shown.map((item) => (
                <li key={item.slug}>
                  <Link to={`/aide/${item.slug}`} className={css.article}>
                    <Icone icon="file" size={18} />
                    <span className={`${layout.text} ${layout.grow}`}>
                      <span className={layout.strong}>{item.title}</span>
                      <span className={layout.muted}>{item.summary}</span>
                      <span className={layout.hint}>
                        {categoryLabel(item.category)} · {readingTime(item)} de lecture
                      </span>
                    </span>
                    {item.role && <Badge label={`Rôle ${item.role}`} tone="marine" />}
                    <Icone icon="chevron-right" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </Carte>
          <section aria-labelledby="sommaire-titre" className={css.block}>
            <h2 id="sommaire-titre">Tous les articles, par thème</h2>
            <Carte>
              <div className={layout.stack}>
                {CATEGORIES.map((item) => (
                  <div key={item.id} className={layout.tightStack}>
                    <h3 className={css.themeTitle}>{item.label}</h3>
                    <ul className={`${css.plain} ${css.themes}`}>
                      {ARTICLES.filter((article) => article.category === item.id).map((article) => (
                        <li key={article.slug}>
                          <Link className={layout.link} to={`/aide/${article.slug}`}>
                            {article.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Carte>
          </section>
        </div>
        <aside className={layout.aside}>
          <Support message={message} setMessage={setMessage} />
          <Carte title="Raccourcis clavier">
            <dl className={layout.facts}>
              {KEYS.map(([label, key]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <kbd className={css.kbd}>{key}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </Carte>
          <Carte title="État des services">
            <dl className={layout.facts}>
              {SERVICES.map((name) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <Statut label="Opérationnel" tone="success" />
                  </dd>
                </div>
              ))}
            </dl>
          </Carte>
          <Carte title="Nouveautés" padding="none">
            <ul className={layout.list}>
              {['Conversations SMS avec les débiteurs', 'Espace créancier et dépôt de créances en lot', 'Espace de paiement débiteur'].map((label) => (
                <li key={label}>
                  <span className={`${layout.strong} ${layout.grow}`}>{label}</span>
                  <span className={layout.hint}>Novembre 2026</span>
                </li>
              ))}
            </ul>
          </Carte>
        </aside>
      </div>
    </>
  );
}

function count(category: string) {
  const total = ARTICLES.filter((article) => article.category === category).length;
  return `${total} article${total > 1 ? 's' : ''}`;
}

function Support({ message, setMessage }: { message: string; setMessage: (value: string) => void }) {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const [subject, setSubject] = useState(SUBJECTS[0] ?? '');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [limited, setLimited] = useState(false);
  const send = () => {
    const parsed = supportTicket.safeParse({ subject, message });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? '');
    setError('');
    setSent('');
    setLimited(false);
    const text = message.trim();
    confirm({
      title: 'Envoyer cette demande au support ?',
      body: 'Le support la reçoit avec votre nom et votre rôle, et vous répond à votre adresse e-mail.',
      details: [
        { k: 'Sujet', v: subject },
        { k: 'Message', v: text.length > 120 ? `${text.slice(0, 120)}…` : text },
        { k: 'Réponse à', v: emailText(user.email) },
      ],
      confirmLabel: 'Envoyer la demande',
      onConfirm: async () => {
        try {
          setSent((await change('/support-tickets', { body: parsed.data, schema: ticketSent })).number);
          setMessage('');
          setSubject(SUBJECTS[0] ?? '');
        } catch (failure) {
          // Ten requests an hour, each one an e-mail: said plainly, with the address that still works.
          if (failure instanceof ApiError && failure.status === 429) return setLimited(true);
          throw failure;
        }
      },
    });
  };
  const length = message.trim().length;
  return (
    <div id="contact">
      <Carte title="Contacter le support" description="Du lundi au vendredi, 9 h – 18 h · réponse sous un jour ouvré">
        <form
          className={layout.stack}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {sent && <Alerte tone="success" text={`Demande n° ${sent} envoyée. Vous recevrez la réponse par e-mail.`} />}
          {limited && (
            <Alerte tone="warning" text="Vous avez envoyé beaucoup de demandes cette heure-ci. Réessayez plus tard, ou écrivez à support@legarec.fr." />
          )}
          <Champ label="Sujet" type="select" value={subject} options={SUBJECTS} onChange={setSubject} />
          <Champ
            label="Message"
            type="textarea"
            value={message}
            rows={6}
            maxLength={MESSAGE_MAX}
            error={error}
            help={`${length.toLocaleString('fr-FR')} / ${MESSAGE_MAX.toLocaleString('fr-FR')} caractères · au moins 10. Votre nom et votre rôle sont joints.`}
            placeholder="Décrivez votre question, sans nom ni référence de dossier."
            onChange={(value) => {
              setMessage(value);
              if (error && supportTicket.safeParse({ subject, message: value }).success) setError('');
            }}
          />
          <Bouton type="submit" full label="Envoyer la demande" />
          <div className={layout.between}>
            <span className={layout.hint}>Ou directement</span>
            <LienEmail address="support@legarec.fr" className={layout.link} />
          </div>
        </form>
      </Carte>
    </div>
  );
}
