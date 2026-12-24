import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ArticleRows } from '../../features/help/ArticleRow';
import { BlockView } from '../../features/help/Blocks';
import { ARTICLES, articlesOf, categoryLabel, readingTime, type Article } from '../../features/help/search';
import { useParts } from '../../features/help/useParts';
import { open } from '../../lib/open';
import { Button, Card, css, Empty, Txt } from '../../ui/kit';

export default function HelpArticle() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const article = ARTICLES.find((item) => item.slug === slug);
  if (!article)
    return (
      <Empty title="Article introuvable" text="Le support répond à vos questions sous un jour ouvré." icon="help">
        <Button look="secondary" label="Contacter le support" onPress={() => open('/aide#contact')} />
      </Empty>
    );
  return <Reading key={article.slug} article={article} />;
}

function Reading({ article }: { article: Article }) {
  const { ancre } = useLocalSearchParams<{ ancre?: string }>();
  const { page, goTo, placed } = useParts(ancre);
  const [vote, setVote] = useState<'yes' | 'no' | null>(null);
  const theme = articlesOf(article.category).filter((item) => item.slug !== article.slug);
  const related = article.related.flatMap((slug) => ARTICLES.find((item) => item.slug === slug) ?? []);
  return (
    <ScrollView ref={page} contentContainerStyle={[css.page, { gap: 20, paddingBottom: 40 }]}>
      <View style={{ gap: 10 }}>
        <Txt kind="title">{article.title}</Txt>
        <Txt color="text-2">{article.summary}</Txt>
        <Txt kind="small">{[`${readingTime(article)} de lecture`, `Mis à jour le ${article.updated}`, `Pour : ${article.audience}`].join(' · ')}</Txt>
        {article.screens.map((screen) => (
          <Button key={screen.href} look="secondary" icon="next" label={`Ouvrir ${screen.label}`} onPress={() => open(screen.href)} />
        ))}
      </View>
      {article.sections.length > 1 && (
        <Card title="Sur cette page">
          {article.sections.map((section) => (
            <Button key={section.id} look="link" label={section.title} style={{ justifyContent: 'flex-start' }} onPress={() => goTo(section.id)} />
          ))}
        </Card>
      )}
      {article.sections.map((section) => (
        <View key={section.id} style={{ gap: 12 }} onLayout={(event) => placed(section.id, event)}>
          <Txt kind="heading">{section.title}</Txt>
          {section.blocks.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}
        </View>
      ))}
      <Card>
        {vote ? (
          <Txt>{vote === 'yes' ? 'Merci pour votre retour !' : 'Merci. Dites-nous ce qui manque via le support, nous améliorerons l’article.'}</Txt>
        ) : (
          <>
            <Txt>Cet article vous a-t-il aidé ?</Txt>
            <View style={css.wrap}>
              <Button look="secondary" label="Oui" onPress={() => setVote('yes')} />
              <Button look="secondary" label="Non" onPress={() => setVote('no')} />
            </View>
          </>
        )}
        <Button look="link" icon="message" label="Contacter le support" onPress={() => open('/aide#contact')} />
      </Card>
      {related.length > 0 && (
        <Card title="Articles liés">
          <ArticleRows items={related} brief />
        </Card>
      )}
      {theme.length > 0 && (
        <Card title={`Dans « ${categoryLabel(article.category)} »`}>
          <ArticleRows items={theme} brief />
        </Card>
      )}
    </ScrollView>
  );
}
