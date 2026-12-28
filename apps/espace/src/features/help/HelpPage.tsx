import { AffichageCompact, ListeElements, ElementListe, Badge, Bouton, Carte, Champ, Icone, BoutonLibre } from '@legarec/ui';
import { use, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import { ARTICLES, CATEGORIES, articleText, categoryLabel, readingTime } from './articles';
import css from './Help.module.css';
import { News, Shortcuts, Support } from './HelpCards';
import { HelpWindow } from './HelpWindow';
import { ServicesStatusCard } from './ServicesStatusCard';

export function HelpPage() {
  return use(AffichageCompact) ? <HelpWindow /> : <HelpCentre />;
}

function HelpCentre() {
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
  // `/aide#contact`, `/aide#etat-des-services` (error page): the part named in the address, once the page is there.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);
  return (
    <>
      <section aria-labelledby="aide-titre" className={css.hero}>
        <h1 id="aide-titre">Comment pouvons-nous vous aider ?</h1>
        <p>Guides, questions fréquentes et support</p>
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
            <BoutonLibre
              key={label}
              className={css.popular}
              onClick={() => {
                setQuery(label);
                setCategory('');
              }}
            >
              {label}
            </BoutonLibre>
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
                <BoutonLibre
                  key={item.id}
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
                </BoutonLibre>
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
            <ListeElements>
              {shown.map((item) => (
                <ElementListe
                  key={item.slug}
                  href={`/aide/${item.slug}`}
                  icon="file"
                  title={item.title}
                  description={[item.summary, `${categoryLabel(item.category)} · ${readingTime(item)} de lecture`]}
                  actions={
                    <>
                      {item.role && <Badge label={`Rôle ${item.role}`} tone="marine" />}
                      <Icone icon="chevron-right" size={16} />
                    </>
                  }
                />
              ))}
            </ListeElements>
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
          <Shortcuts />
          <ServicesStatusCard />
          <News />
        </aside>
      </div>
    </>
  );
}

function count(category: string) {
  const total = ARTICLES.filter((article) => article.category === category).length;
  return `${total} article${total > 1 ? 's' : ''}`;
}
