import { AUTOMATIC_SENDER, measureSms, templateRender, type TemplateDetail, type TemplateRender } from '@legarec/contracts';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useApi } from '../../lib/data';
import { Failure, Loading, Notice, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { wordsOf } from './text';

/** The template filled by the API with the example chosen, never a real case. */
export function Preview({ item, version, sampleId }: { item: TemplateDetail; version: 'current' | 'pending'; sampleId: string }) {
  const { data, error, refetch } = useApi(
    templateRender,
    `/templates/${encodeURIComponent(item.id)}/render?version=${version}&sample=${encodeURIComponent(sampleId)}&highlight=0`,
  );
  if (data) return <Rendered item={item} data={data} sampleId={sampleId} />;
  if (error instanceof ApiError && error.status === 422)
    return (
      <Notice
        tone="danger"
        title="Aperçu impossible"
        text="Ce modèle ne se remplit pas avec le dossier d’exemple : un champ lui manque, ou le texte dépasse la longueur permise."
      />
    );
  return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
}

/** Its words, as they leave; the page itself, with its layout, is in the PDF. */
export function Rendered({ item, data, sampleId }: { item: TemplateDetail; data: TemplateRender; sampleId: string }) {
  const sample = item.samples.find((entry) => entry.id === sampleId) ?? item.samples[0];
  const sms = item.kind === 'SMS';
  const text = sms ? data.segments.map((segment) => segment.text).join('') : wordsOf(data.html);
  const measured = measureSms(text);
  return (
    <>
      {data.incomplete && (
        <Notice
          tone="warning"
          text="Des valeurs sont encore entre crochets : rien ne partirait avec elles. Complétez celles du cabinet dans Paramètres › Cabinet."
        />
      )}
      {item.kind === 'EMAIL' && (
        <View>
          <Txt kind="small">De : {AUTOMATIC_SENDER}</Txt>
          <Txt kind="small">À : {[sample?.values['debiteur.contact'], sample?.values['debiteur.raison_sociale']].filter(Boolean).join(', ')}</Txt>
          <Txt kind="small">Objet : {data.subject}</Txt>
        </View>
      )}
      <Words text={text} />
      {sms && <Txt kind="small">{`${measured.length.toLocaleString('fr-FR')} caractères · ${measured.segments} SMS`}</Txt>}
    </>
  );
}
export function Words({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={[local.paper, { backgroundColor: colors['surface-3'], borderColor: colors.border }]}>
      <Txt selectable>{text}</Txt>
    </View>
  );
}
const local = StyleSheet.create({ paper: { padding: 14, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth } });
