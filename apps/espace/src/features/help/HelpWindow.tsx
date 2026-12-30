import { Badge, Carte, Champ, ElementListe, EtatListe, FiltreActif, Icone, ListeElements, PageHeader, useRechercheDePage, VoletSections } from '@legarec/ui';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { matches } from '../../shared/listState';
import { ARTICLES, articleText, CATEGORIES, categoryLabel, readingTime, type Article } from './articles';
import { News, Shortcuts, Support } from './HelpCards';
import { ServicesStatusCard } from './ServicesStatusCard';

/** What is not an article, each at the anchor other pages already lead to (`/aide#contact`). */
const VIEWS = [
  ['contact', 'Contacter le support', 'mail'],
  ['etat-des-services', 'État des services', 'plug'],
  ['raccourcis', 'Raccourcis clavier', 'keyboard'],
  ['nouveautes', 'Nouveautés', 'bell'],
] as const;

/** The articles of a theme, of a search, or the most read ones. */
export function ArticleList({ title, items }: { title: string; items: Article[] }) {
  return (
    <Carte title={title} description={`${items.length} article${items.length > 1 ? 's' : ''}`} padding="none">
      <ListeElements>
        {items.map((item) => (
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
  );
}

/**
 * The help in the desktop application (27/12/2026): the themes stay beside the article read, and the search answers from
 * any of them.
 */
export function HelpWindow({ article, children }: { article?: Article; children?: ReactNode }) {
  const [query, setQuery] = useState('');
  // The articles are looked for from the search of the title bar (28/12/2026): no second field in the column.
  const handed = useRechercheDePage({ label: 'Chercher dans tous les articles', query, onQuery: setQuery });
  const [message, setMessage] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const asked = params.get('theme');
  const view = article ? undefined : VIEWS.find(([id]) => hash === `#${id}`)?.[0];
  const theme = article?.category ?? (view ? undefined : CATEGORIES.find((item) => item.id === asked)?.id);
  const searching = query.trim() !== '';
  const found = searching ? ARTICLES.filter((item) => matches(query, item.title, categoryLabel(item.category), articleText(item))) : [];
  // A title that matches comes first.
  const ranked = [...found].sort((a, b) => Number(matches(query, b.title)) - Number(matches(query, a.title)));
  /** A click on a section leaves the search. */
  const leave = () => setQuery('');
  const askSupport = () => {
    setMessage((typed) => (typed.trim() ? typed : `Je n’ai pas trouvé d’article sur « ${query.trim()} ».\n\n`));
    leave();
    void navigate('/aide#contact');
  };
  return (
    <>
      {!article && <PageHeader title="Aide" description="Guides, questions fréquentes et support" titled />}
      <VoletSections
        label="Thèmes de l’aide"
        shown={searching ? 'recherche' : (article?.slug ?? view ?? theme ?? '')}
        top={
          handed ? (
            query.trim() && <FiltreActif query={query} onClear={() => setQuery('')} />
          ) : (
            <Champ type="search" label="Rechercher dans l’aide" hideLabel placeholder="Rechercher…" value={query} onChange={setQuery} />
          )
        }
        groups={[
          {
            items: [{ label: 'Articles les plus consultés', icon: 'pin', href: '/aide', current: !searching && !theme && !view, onPress: leave }],
          },
          {
            title: 'Thèmes',
            items: CATEGORIES.map((item) => ({
              label: item.label,
              icon: item.icon,
              href: `/aide?theme=${item.id}`,
              current: !searching && theme === item.id,
              onPress: leave,
            })),
          },
          {
            title: 'Assistance',
            items: VIEWS.map(([id, label, icon]) => ({ label, icon, href: `/aide#${id}`, current: !searching && view === id, onPress: leave })),
          },
        ]}
      >
        {searching ? (
          ranked.length > 0 ? (
            <ArticleList title={`Résultats pour « ${query} »`} items={ranked} />
          ) : (
            <Carte padding="none">
              <EtatListe
                kind="noresult"
                title="Aucun article ne correspond"
                text="Le support répond à vos questions sous un jour ouvré."
                actionLabel="Contacter le support"
                onAction={askSupport}
              />
            </Carte>
          )
        ) : view === 'contact' ? (
          <Support message={message} setMessage={setMessage} />
        ) : view === 'etat-des-services' ? (
          <ServicesStatusCard />
        ) : view === 'raccourcis' ? (
          <Shortcuts />
        ) : view === 'nouveautes' ? (
          <News />
        ) : (
          (children ?? (
            <ArticleList
              title={theme ? categoryLabel(theme) : 'Articles les plus consultés'}
              items={ARTICLES.filter((item) => (theme ? item.category === theme : item.popular))}
            />
          ))
        )}
      </VoletSections>
    </>
  );
}
