import { measureSms } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { Card, Field, Txt } from '../../ui/kit';
import { BlockView, RichText } from '../help/Blocks';
import { GUIDES, type Guide } from './guides';

export const Pairs = ({ items }: { items: [string, string][] }) => (
  <View style={{ gap: 12 }}>
    {items.map(([name, text]) => (
      <View key={name} style={{ gap: 2 }}>
        <Txt kind="strong">{name}</Txt>
        <RichText text={text} />
      </View>
    ))}
  </View>
);
const GuideCard = ({ title, description, steps, cases, facts }: Guide) => (
  <Card title={title}>
    {!!description && <Txt kind="small">{description}</Txt>}
    {steps && <BlockView block={{ kind: 'steps', items: steps }} />}
    {cases && <Pairs items={cases} />}
    {facts && <Pairs items={facts} />}
  </Card>
);
export const Guides = ({ page }: { page: string }) =>
  GUIDES[page]?.map((guide, index) => (
    <View key={guide.title} style={{ gap: 16 }}>
      <GuideCard {...guide} />
      {page === 'smspartner' && index === 1 && <SmsMeter />}
    </View>
  ));

const EXAMPLE = 'Bonjour, votre dossier LGR-2026-00181 attend votre reponse. Cabinet Legarec, 01 87 88 02 98.';
/** How many SMS a text takes, as the page SMS counts it: nothing is sent nor saved. */
function SmsMeter() {
  const [text, setText] = useState(EXAMPLE);
  const { length, segments, unicode, unicodeChars } = measureSms(text);
  const cause = unicodeChars
    .slice(0, 5)
    .map((char) => `« ${char} »`)
    .join(', ');
  return (
    <Card title="Mesurer un SMS">
      <Txt kind="small">Collez un texte pour savoir combien de SMS il compte. Rien n’est envoyé, ni enregistré.</Txt>
      <Field label="Texte à mesurer" multiline value={text} onChangeText={setText} />
      <Txt kind="strong">{`${length} caractère${length > 1 ? 's' : ''} · ${segments} SMS`}</Txt>
      <Txt kind="small">
        {unicode ? `À cause de ${cause}, un SMS ne compte que 70 caractères au lieu de 160.` : 'Un SMS compte 160 caractères ; au-delà, 153 par SMS.'} La
        mention STOP, ajoutée à l’envoi, compte en plus.
      </Txt>
    </Card>
  );
}
