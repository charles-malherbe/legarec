import {
  AUTOMATIC_SENDER,
  isSecurityEmail,
  TRANSACTIONAL_EMAIL_GROUP_LABELS,
  TRANSACTIONAL_EMAIL_GROUPS,
  transactionalEmailsData,
  type TransactionalEmail,
} from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { Badge, Button, Card, css, Failure, Loading, Notice, Row, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { firmIncomplete } from './Versions';

/** Where the next version of an e-mail stands, beside its name. */
const STATES: Partial<Record<TransactionalEmail['status'], { label: string; tone: Tone }>> = {
  IMPORTED: { label: 'Version importée, à soumettre', tone: 'warning' },
  RESTORED: { label: 'Version restaurée, à soumettre', tone: 'warning' },
  WAITING: { label: 'En attente de validation', tone: 'info' },
};
export const FirmIncomplete = () => (
  <>
    <Notice
      tone="warning"
      title="Valeurs du cabinet à compléter"
      text="Une valeur de Paramètres › Cabinet manque ou n’est pas valide : les e-mails ne peuvent pas être montrés."
    />
    <Button look="secondary" label="Ouvrir Paramètres › Cabinet" onPress={() => open('/parametres/cabinet')} />
  </>
);

/** Every e-mail that Legarec sends on its own, by whom it reaches; each opens its page, those of security to be read only. */
export function TransactionalEmails(props: { changes: boolean; onReminders: () => void; onOpen: (item: TransactionalEmail) => void }) {
  const { changes, onReminders, onOpen } = props;
  const { data, error, refetch } = useApi(transactionalEmailsData, '/transactional-emails');
  if (!data) return firmIncomplete(error) ? <FirmIncomplete /> : error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  return (
    <>
      <Notice
        tone="info"
        title="Modifiables, sauf les e-mails de sécurité"
        text={`Les e-mails que Legarec envoie seul. Les e-mails de sécurité (mot de passe, invitations, vérification d’adresse, double authentification, nouvel appareil, code de signature) gardent le texte du kit. Sauf mention contraire, ils partent de « ${AUTOMATIC_SENDER} » et n’acceptent pas de réponse.${changes ? ' Leur texte se modifie dans l’application web ; la version importée se valide ici.' : ''}`}
      />
      {TRANSACTIONAL_EMAIL_GROUPS.map((group) => {
        const items = data.items.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <Card key={group} title={TRANSACTIONAL_EMAIL_GROUP_LABELS[group]}>
            <Txt kind="small">{`${items.length} e-mail${items.length > 1 ? 's' : ''}`}</Txt>
            {group === 'DEBTOR' && (
              <View style={{ gap: 4 }}>
                <Txt kind="strong">Relances par e-mail, niveaux 1 à 3</Txt>
                <Txt kind="small">
                  Dans l’onglet « Recouvrement » : « Relance e-mail niveau 1 », « 2 » et « 3 ». Seuls e-mails automatiques qui acceptent une réponse, reçue dans
                  la boîte recouvrement@legarec.fr.
                </Txt>
                <Button look="secondary" label="Voir dans Recouvrement" onPress={onReminders} />
              </View>
            )}
            <View>
              {items.map((item, index) => {
                const state = STATES[item.status];
                return (
                  <Row
                    key={item.id}
                    last={index === items.length - 1}
                    label={[item.name, item.trigger, state?.label].filter(Boolean).join(', ')}
                    onPress={() => onOpen(item)}
                  >
                    <View style={{ gap: 4 }}>
                      <Txt kind="strong">{item.name}</Txt>
                      <View style={css.wrap}>
                        {!item.sent && <Badge label="Pas encore envoyé" tone="neutral" />}
                        {!item.editable && <Badge label={isSecurityEmail(item.id) ? 'Sécurité : texte du kit' : 'Modèle du cabinet'} tone="neutral" />}
                        {item.version > 1 && <Badge label={`Version ${item.version} du cabinet`} tone="success" />}
                        {state && <Badge {...state} />}
                      </View>
                      <Txt kind="small" lines={2}>
                        {item.trigger}
                      </Txt>
                      {item.from !== AUTOMATIC_SENDER && <Txt kind="small">De : {item.from}</Txt>}
                      <Txt kind="small" short>
                        Objet : {item.subject}
                      </Txt>
                    </View>
                  </Row>
                );
              })}
            </View>
          </Card>
        );
      })}
    </>
  );
}
