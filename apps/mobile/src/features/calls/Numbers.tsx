import { formatPhone, type CallTarget, type Coordinate } from '@legarec/contracts';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { call } from '../../lib/links';
import { Badge, Button, Card, css, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { useAct } from '../useAct';

const STATUS: Record<Coordinate['status'], [string, Tone]> = {
  VERIFIED: ['Vérifié', 'success'],
  INVALID: ['Invalide', 'danger'],
  UNVERIFIED: ['Non vérifié', 'neutral'],
  NEW: ['Nouveau · à vérifier', 'info'],
  PENDING: ['Vérification envoyée', 'warning'],
};
/** The numbers of the debtor: called with 3CX or the phone, then confirmed or put aside. */
export function Numbers({ target, main }: { target: CallTarget; main: string | undefined }) {
  const change = useChange();
  const { act, busy } = useAct();
  const put = (item: Coordinate, body: Partial<Coordinate>) => change(`/cases/${target.caseId}/coordinates/${item.id}`, { method: 'PUT', body });
  const phones = target.coordinates.filter((item) => item.kind === 'PHONE');
  return (
    <Card title="Téléphones">
      {phones.length === 0 && <Txt color="text-2">Aucun numéro dans le dossier : ajoutez-en un depuis la fiche du débiteur.</Txt>}
      {phones.map((item) => {
        const number = formatPhone(item.value);
        const wrong = item.status === 'INVALID';
        return (
          <View key={item.id} style={{ gap: 8 }}>
            <View accessible style={css.between}>
              <View style={css.grow}>
                <Txt kind="strong" style={wrong && { textDecorationLine: 'line-through' }}>
                  {number}
                </Txt>
                <Txt kind="small">{[item.label, item.note, item.primary && 'principal'].filter(Boolean).join(' · ')}</Txt>
              </View>
              <Badge label={STATUS[item.status][0]} tone={STATUS[item.status][1]} />
            </View>
            <View style={css.wrap}>
              {!wrong && (
                <Button
                  look={item.id === main ? 'primary' : 'secondary'}
                  icon="phone"
                  label="Appeler"
                  spoken={`Appeler le ${number}`}
                  hint="Affiche le numéro dans 3CX ; l’appel part quand vous l’y confirmez"
                  onPress={() => void call(item.value)}
                />
              )}
              {(item.status === 'NEW' || item.status === 'UNVERIFIED') && (
                <Button
                  look="link"
                  label="Joint à ce numéro"
                  spoken={`Confirmer le ${number} : joint à ce numéro`}
                  disabled={busy}
                  onPress={() =>
                    void act(
                      () => put(item, { status: 'VERIFIED' }),
                      'Numéro vérifié.',
                      () => put(item, { status: item.status }),
                    )
                  }
                />
              )}
              {wrong ? (
                <Button
                  look="link"
                  label="Rétablir"
                  spoken={`Rétablir le ${number}`}
                  disabled={busy}
                  onPress={() => void act(() => put(item, { status: 'UNVERIFIED' }), 'Coordonnée rétablie.')}
                />
              ) : (
                <Button
                  look="link"
                  label="Marquer invalide"
                  spoken={`Marquer invalide le ${number}`}
                  disabled={busy}
                  onPress={() =>
                    void act(
                      () => put(item, { status: 'INVALID', primary: false }),
                      'Coordonnée marquée invalide.',
                      () => put(item, { status: item.status, primary: item.primary }),
                    )
                  }
                />
              )}
            </View>
          </View>
        );
      })}
    </Card>
  );
}
