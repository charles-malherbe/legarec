import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ArticleRows } from '../../features/help/ArticleRow';
import { articlesOf, CATEGORIES, CATEGORY_ICONS, categoryLabel, counted, found, toneOf } from '../../features/help/search';
import { ServicesStatusCard } from '../../features/help/ServicesStatusCard';
import { Support } from '../../features/help/Support';
import { useParts } from '../../features/help/useParts';
import { open } from '../../lib/open';
import { useDebounced } from '../../lib/useDebounced';
import { FormPage } from '../../ui/FormPage';
import { Button, Card, css, Row, SearchField, Txt } from '../../ui/kit';
import { Disc } from '../../ui/tiles';

const FREQUENT = ['Échéancier', 'Mise en demeure', 'Double authentification', 'Importer des factures'];
const NEWS = ['Conversations SMS avec les débiteurs', 'Espace créancier et dépôt de créances en lot', 'Espace de paiement débiteur'];

/** `/aide`, a theme (`?theme=payments`), or straight to a part of the page (`#contact`, `#etat-des-services`). */
export default function Help() {
  const { theme: asked, ancre } = useLocalSearchParams<{ theme?: string; ancre?: string }>();
  const theme = CATEGORIES.find((item) => item.id === asked)?.id;
  const { page, goTo, placed } = useParts(ancre);
  const [query, setQuery] = useState('');
  // Kept here: « Contacter le support » under an empty search starts the message with what was looked for.
  const [message, setMessage] = useState('');
  const searching = query.trim() !== '';
  // Every article is read again at each search: only once the typing stops.
  const shown = found(useDebounced(query), theme);
  const askSupport = () => {
    if (!message.trim()) setMessage(`Je n’ai pas trouvé d’article sur « ${query.trim()} ».\n\n`);
    goTo('contact');
  };
  return (
    <FormPage scroll={page}>
      <View style={{ gap: 6 }}>
        <Txt kind="title">{theme ? categoryLabel(theme) : 'Comment pouvons-nous vous aider ?'}</Txt>
        {!theme && <Txt color="text-2">Guides pas à pas, réponses aux questions fréquentes et contact du support.</Txt>}
      </View>
      <SearchField value={query} onChange={setQuery} placeholder="Rechercher dans l’aide" />
      {!theme && !searching && (
        <View style={{ gap: 8 }}>
          <Txt kind="small">Recherches fréquentes :</Txt>
          <View style={css.wrap}>
            {FREQUENT.map((label) => (
              <Button key={label} look="secondary" label={label} onPress={() => setQuery(label)} />
            ))}
          </View>
        </View>
      )}
      {!theme && !searching && (
        <Card title="Parcourir par thème">
          <View>
            {CATEGORIES.map((item, index) => (
              <Row
                key={item.id}
                last={index === CATEGORIES.length - 1}
                label={`${item.label}, ${counted(articlesOf(item.id).length)}`}
                hint={item.text}
                onPress={() => open(`/aide?theme=${item.id}`)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Disc icon={CATEGORY_ICONS[item.icon]} tone={toneOf(item)} />
                  <View style={css.grow}>
                    <Txt kind="strong">{item.label}</Txt>
                    <Txt kind="small">{item.text}</Txt>
                    <Txt kind="small">{counted(articlesOf(item.id).length)}</Txt>
                  </View>
                </View>
              </Row>
            ))}
          </View>
        </Card>
      )}
      <Card title={searching ? `Résultats pour « ${query.trim()} »` : theme ? undefined : 'Articles les plus consultés'}>
        <Txt kind="small">{counted(shown.length)}</Txt>
        {shown.length === 0 ? (
          <>
            <Txt color="text-2">Aucun article ne correspond. Contactez le support, nous vous répondons sous un jour ouvré.</Txt>
            <Button look="secondary" icon="message" label="Contacter le support" onPress={askSupport} />
          </>
        ) : (
          <ArticleRows items={shown} />
        )}
      </Card>
      <View onLayout={(event) => placed('contact', event)}>
        <Support message={message} setMessage={setMessage} />
      </View>
      {!theme && (
        <>
          <View onLayout={(event) => placed('etat-des-services', event)}>
            <ServicesStatusCard />
          </View>
          <Card title="Nouveautés">
            <View>
              {NEWS.map((label, index) => (
                <Row key={label} last={index === NEWS.length - 1}>
                  <View style={css.grow}>
                    <Txt kind="strong">{label}</Txt>
                    <Txt kind="small">Novembre 2026</Txt>
                  </View>
                </Row>
              ))}
            </View>
          </Card>
        </>
      )}
    </FormPage>
  );
}
