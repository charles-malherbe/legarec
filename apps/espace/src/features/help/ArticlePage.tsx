import { AffichageCompact, Bouton, Carte, EtatListe, Icone, PageHeader, BoutonLibre } from '@legarec/ui';
import { Fragment, use, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import layout from '@legarec/ui/layout.module.css';
import { soonAt } from '../../app/features';
import { ARTICLES, categoryLabel, readingTime, type Article, type Block } from './articles';
import css from './Help.module.css';
import { HelpWindow } from './HelpWindow';

/** French signs stay with their word: no « alone at the end of a line, no » nor « : » at the start of the next one. */
const bound = (text: string) => text.replace(/« /gu, '«\u00a0').replace(/ (?=[»:;?!])/gu, '\u00a0');
/** `[words](/route)` → a link inside the espace; the rest stays text. */
export function RichText({ text: written }: { text: string }) {
  const text = bound(written);
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/gu)) {
    const index = match.index;
    parts.push(text.slice(last, index));
    parts.push(
      <Link key={index} className={css.inline} to={match[2] ?? '/aide'}>
        {match[1]}
      </Link>,
    );
    last = index + match[0].length;
  }
  parts.push(text.slice(last));
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>{part}</Fragment>
      ))}
    </>
  );
}

export function ArticlePage() {
  const compact = use(AffichageCompact);
  const { slug } = useParams();
  const navigate = useNavigate();
  const article = ARTICLES.find((item) => item.slug === slug);
  if (!article)
    return (
      <>
        <Bouton label="Centre d’aide" icon="arrow-left" variant="link" size="sm" href="/aide" layout={{ alignSelf: 'flex-start' }} />
        <PageHeader title="Article introuvable" description="Cherchez-le dans le centre d’aide" />
        <Carte padding="none">
          <EtatListe
            kind="empty"
            title="Article introuvable"
            text="Le support répond à vos questions sous un jour ouvré."
            actionLabel="Contacter le support"
            onAction={() => void navigate('/aide#contact')}
          />
        </Carte>
      </>
    );
  // A new key per article: the vote and the open questions do not follow to the next one.
  const view = <ArticleView key={article.slug} article={article} />;
  // In the application the themes stay beside it; a key per article too, so that the search leaves with it.
  return compact ? (
    <HelpWindow key={article.slug} article={article}>
      {view}
    </HelpWindow>
  ) : (
    view
  );
}

function ArticleView({ article }: { article: Article }) {
  const compact = use(AffichageCompact);
  const [vote, setVote] = useState<'yes' | 'no' | null>(null);
  const theme = ARTICLES.filter((item) => item.category === article.category && item.slug !== article.slug);
  const related = article.related.flatMap((slug) => ARTICLES.find((item) => item.slug === slug) ?? []);
  return (
    <div className={layout.columns}>
      <article className={`${layout.wide} ${css.content}`} aria-labelledby="article-titre">
        <header className={layout.stack}>
          {/* The column beside the article already says its theme. */}
          {!compact && (
            <nav aria-label="Fil de l’aide" className={css.trail}>
              <Link className={layout.link} to="/aide">
                Centre d’aide
              </Link>
              <span aria-hidden>›</span>
              <Link className={layout.link} to={`/aide?theme=${article.category}`}>
                {categoryLabel(article.category)}
              </Link>
            </nav>
          )}
          <h1 id="article-titre">{article.title}</h1>
          <p>{article.summary}</p>
          <div className={css.meta}>
            <span className={layout.hint}>{readingTime(article)} de lecture</span>
            <span className={layout.hint}>Mis à jour le {article.updated}</span>
            <span className={layout.hint}>Pour : {article.audience}</span>
          </div>
          {article.screens.length > 0 && (
            <div className={css.screens}>
              {article.screens.map((screen) => (
                <Bouton
                  key={screen.href}
                  variant="secondary"
                  size="sm"
                  iconRight="arrow-right"
                  label={`Ouvrir ${screen.label}`}
                  href={screen.href}
                  soon={soonAt(screen.href)}
                />
              ))}
            </div>
          )}
        </header>
        {article.sections.map((section) => (
          <section key={section.id} id={section.id} aria-labelledby={`h-${section.id}`}>
            <h2 id={`h-${section.id}`}>{section.title}</h2>
            {section.blocks.map((block, index) => (
              <BlockView key={index} block={block} />
            ))}
          </section>
        ))}
        <section aria-label="Avis sur l’article" className={`${layout.between} ${css.vote}`}>
          {vote ? (
            <span role="status">
              {vote === 'yes' ? 'Merci pour votre retour !' : 'Merci. Dites-nous ce qui manque via le support, nous améliorerons l’article.'}
            </span>
          ) : (
            <span className={layout.inline}>
              Cet article vous a-t-il aidé ?
              <Bouton variant="secondary" size="sm" label="Oui" onPress={() => setVote('yes')} />
              <Bouton variant="secondary" size="sm" label="Non" onPress={() => setVote('no')} />
            </span>
          )}
          <Link className={layout.link} to="/aide#contact">
            Contacter le support
          </Link>
        </section>
      </article>
      <aside className={layout.aside}>
        <Carte title="Sur cette page">
          <nav aria-label="Sur cette page" className={`${layout.tightStack} ${css.toc}`}>
            {article.sections.map((section) => (
              <a key={section.id} className={layout.link} href={`#${section.id}`}>
                {section.title}
              </a>
            ))}
          </nav>
        </Carte>
        {related.length > 0 && <ArticleLinks title="Articles liés" items={related} />}
        {theme.length > 0 && <ArticleLinks title={`Dans « ${categoryLabel(article.category)} »`} items={theme} />}
      </aside>
    </div>
  );
}

function ArticleLinks({ title, items }: { title: string; items: Article[] }) {
  return (
    <Carte title={title}>
      <ul className={`${layout.tightStack} ${css.toc} ${css.plain}`}>
        {items.map((item) => (
          <li key={item.slug}>
            <Link className={layout.link} to={`/aide/${item.slug}`}>
              {item.title}
            </Link>
          </li>
        ))}
      </ul>
    </Carte>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'p':
      return (
        <p>
          <RichText text={block.text} />
        </p>
      );
    case 'note':
      return (
        <div role="note" className={css.note}>
          <Icone icon="info" size={18} />
          <span>
            <RichText text={block.text} />
          </span>
        </div>
      );
    case 'list':
      return (
        <ul className={css.bullets}>
          {block.items.map((item) => (
            <li key={item}>
              <RichText text={item} />
            </li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className={css.steps}>
          {block.items.map((item, index) => (
            <li key={item}>
              <span className={css.number} aria-hidden>
                {index + 1}
              </span>
              <span>
                <RichText text={item} />
              </span>
            </li>
          ))}
        </ol>
      );
    case 'table':
      return (
        <div className={css.box}>
          <table>
            <thead>
              <tr>
                {block.head.map((cell) => (
                  <th key={cell} scope="col">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map(([name, value]) => (
                <tr key={name}>
                  <th scope="row">
                    <RichText text={name} />
                  </th>
                  <td>
                    <RichText text={value} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'faq':
      return <Faq items={block.items} />;
  }
}

function Faq({ items }: { items: [string, string][] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className={css.box}>
      {items.map(([question, answer], index) => (
        <div key={question} className={css.question}>
          <BoutonLibre aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}>
            {question}
            <Icone icon={open === index ? 'minus' : 'chevron-down'} size={16} />
          </BoutonLibre>
          {open === index && (
            <p>
              <RichText text={answer} />
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
