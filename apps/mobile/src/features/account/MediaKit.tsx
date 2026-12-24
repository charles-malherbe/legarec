import { Linking, View } from 'react-native';
import { Button, Card, css, Txt } from '../../ui/kit';

/** The firm's media kit, as media.legarec.fr serves it: public files, opened by the phone. */
const BASE = 'https://media.legarec.fr/marque';
const LOGOS = [
  ['Logo horizontal', 'Usage principal : site, e-mails, documents', 'legarec-logo-horizontal'],
  ['Emblème', 'Favicon, avatar, petits formats', 'legarec-embleme'],
] as const;
const VERSIONS = [
  ['Couleur', 'couleur'],
  ['Négatif', 'negatif'],
  ['Monochrome marine', 'monochrome-marine'],
  ['Monochrome blanc', 'monochrome-blanc'],
] as const;
/** Brand values published in the kit: content to copy, the same in both themes, not styles of the application. */
const COLORS = [
  ['Marine', '#002B74', 'rgb(0, 43, 116)', 'Couleur dominante : fonds, titres, logo'],
  ['Or', '#FCBE03', 'rgb(252, 190, 3)', 'Accent : filets, pastilles. Jamais pour du texte'],
  ['Ardoise', '#5D7087', 'rgb(93, 112, 135)', 'Textes secondaires, légendes'],
  ['Encre', '#16233B', 'rgb(22, 35, 59)', 'Texte courant sur fond clair'],
] as const;
const see = (file: string) => void Linking.openURL(file);

export function MediaKit() {
  return (
    <>
      <Card title="Kit complet">
        <Txt kind="small">Logos, avatars, visuels, guide PDF et textes de présentation · ZIP de 2,4 Mo · édition de novembre 2026</Txt>
        <Button icon="download" label="Télécharger le kit (.zip)" onPress={() => see(`${BASE}/legarec-kit-media.zip`)} />
      </Card>
      <Card title="Logos">
        <Txt kind="small">PNG à fond transparent. Couleur et monochrome marine sur fond clair ; négatif et monochrome blanc sur fond marine ou sombre.</Txt>
        {LOGOS.map(([name, use, file]) => (
          <View key={file} style={{ gap: 8 }}>
            <View>
              <Txt kind="strong">{name}</Txt>
              <Txt kind="small">{use}</Txt>
            </View>
            <View style={css.wrap}>
              {VERSIONS.map(([label, version]) => (
                <Button
                  key={version}
                  look="secondary"
                  icon="download"
                  label={label}
                  spoken={`${label}, PNG : ${name}`}
                  onPress={() => see(`${BASE}/${file}-${version}.png`)}
                />
              ))}
            </View>
          </View>
        ))}
      </Card>
      <Card title="Icône adaptative">
        <Txt kind="small">Emblème sur fond bleu nuit, avec la marge que demandent les formes de découpe d’Android. Servie par chaque portail.</Txt>
        <Button
          look="secondary"
          icon="download"
          label="PNG"
          spoken="PNG : icône adaptative"
          onPress={() => see('https://espace.legarec.fr/icon-maskable-512.png')}
        />
      </Card>
      <Card title="Couleurs">
        <Txt kind="small">Le marine domine, l’ardoise accompagne, l’or souligne.</Txt>
        {COLORS.map(([name, hex, rgb, use]) => (
          <View key={hex} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: hex }} />
            <View style={css.grow}>
              <Txt kind="strong">{name}</Txt>
              <Txt kind="small" selectable>{`${hex} · ${rgb}`}</Txt>
              <Txt kind="small">{use}</Txt>
            </View>
          </View>
        ))}
      </Card>
    </>
  );
}
