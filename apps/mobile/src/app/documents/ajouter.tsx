import { caseList } from '@legarec/contracts';
import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { View, type ScrollView } from 'react-native';
import { useCaseFiles } from '../../features/cases/useCaseFiles';
import { CaseChoice, type ChosenCase } from '../../features/documents/CaseChoice';
import { api } from '../../lib/api';
import { photograph, pickFiles, weight } from '../../lib/files';
import { CASE_FILES, pile } from '../../lib/handed';
import { FormPage } from '../../ui/FormPage';
import { Button, Card, css, Icon, Txt } from '../../ui/kit';

const SEARCH = `/cases/search?${new URLSearchParams({ creditor: 'all', status: 'all', officer: 'all' }).toString()}`;

/** « Ajouter un document »: pages photographed, files of the phone or handed over by another application, then their case. */
export default function AddDocument() {
  const files = useSyncExternalStore(pile.watch, pile.read);
  const [target, setTarget] = useState<ChosenCase | null>(null);
  const { sending, propose } = useCaseFiles();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const cases = useRef(0);
  useEffect(() => () => pile.keep([]), []);
  const shoot = async () => {
    const photo = await photograph();
    if (photo) pile.add([photo]);
  };
  const submit = (chosen: ChosenCase) =>
    propose({ id: chosen.id, label: `${chosen.debtor} · ${chosen.reference}` }, files, (missed) => {
      pile.keep(missed);
      if (!missed.length) router.replace({ pathname: '/debiteurs/[id]', params: { id: chosen.id } });
    });
  return (
    <FormPage
      scroll={page}
      foot={<Button label="Déposer dans le dossier" icon="check" busy={sending} disabled={!files.length || !target} onPress={() => target && submit(target)} />}
    >
      <Card title={files.length ? `Documents (${files.length})` : 'Documents'}>
        {files.length === 0 && (
          <Txt color="text-2">Photographiez un document ou choisissez un fichier. Depuis une autre application, touchez « Partager », puis Legarec.</Txt>
        )}
        {files.map((file, index) => (
          <View key={`${index}-${file.name}`} style={css.between}>
            <Icon name="file" />
            <View style={css.grow}>
              <Txt kind="strong">{file.name}</Txt>
              <Txt kind="small">{weight(file.size)}</Txt>
            </View>
            <Button look="link" label="Retirer" spoken={`Retirer ${file.name}`} disabled={sending} onPress={() => pile.remove(file)} />
          </View>
        ))}
        <Button
          look="secondary"
          icon="camera"
          label={files.length ? 'Photographier une autre page' : 'Photographier un document'}
          disabled={sending}
          onPress={() => void shoot()}
        />
        <Button
          look="secondary"
          icon="upload"
          label="Choisir un fichier"
          hint="PDF ou images, 10 Mo au plus"
          disabled={sending}
          onPress={() => void pickFiles(CASE_FILES, true).then((picked) => pile.add(picked))}
        />
      </Card>
      <View onLayout={({ nativeEvent }) => void (cases.current = nativeEvent.layout.y)}>
        <Card title="Dossier">
          {target ? (
            <View style={css.between}>
              <View style={css.grow}>
                <Txt kind="strong">{target.debtor}</Txt>
                <Txt kind="small">
                  {target.creditor} · {target.reference}
                </Txt>
              </View>
              <Button look="link" label="Changer" spoken="Changer de dossier" disabled={sending} onPress={() => setTarget(null)} />
            </View>
          ) : (
            <CaseChoice
              name={SEARCH}
              read={async (query, signal) =>
                (await api(caseList, SEARCH, { method: 'POST', body: { query }, signal })).items
                  .filter((one) => one.canAct && one.status !== 'SETTLED' && one.status !== 'LOST')
                  .map((one) => ({ id: one.id, debtor: one.name, creditor: one.creditor, reference: one.reference }))
              }
              onPick={setTarget}
              // Under the keyboard and the button, nobody would see that a case was found.
              onFound={() => requestAnimationFrame(() => page.current?.scrollTo({ y: cases.current }))}
            />
          )}
        </Card>
      </View>
    </FormPage>
  );
}
