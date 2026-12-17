import { exampleConfig, type FirmConfig } from '../config';
import { AppEmail, Block, Button, DetailsTable, greeting, H1, has, P, TeamSignature } from '../components';
import { colors } from '../theme';

/** Délégation modifiée. Destinataire : collaborateur. */
export interface DelegationChangedProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  delegation: {
    /** État de la délégation (ex. accordée, retirée). */
    status_label: string;
    /** Périmètre (ex. Dossiers OMNES EDUCATION). */
    scope_label: string;
    from_name: string;
    to_name: string;
    changed_by?: string | null;
    changed_at?: string | null;
    start_date?: string | null;
    /** Date de fin ; à défaut, « Sans date de fin ». */
    end_date?: string | null;
  };
  action_url: string;
}

export const subject = (p: DelegationChangedProps) => `Délégation ${p.delegation.status_label} : ${p.delegation.scope_label}`;

export default function DelegationChanged(props: DelegationChangedProps) {
  const { config, recipient, delegation, action_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Délégation ${delegation.status_label} : ${delegation.scope_label}.`}
      barColor={colors.navy}
    >
      <Block top={28} bottom={8}>
        <H1>Délégation {delegation.status_label}</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          Une délégation vous concernant a été {delegation.status_label}
          {has(delegation.changed_by) ? ` par ${delegation.changed_by}` : null}
          {has(delegation.changed_at) ? ` le ${delegation.changed_at}` : null}.
        </P>
        <DetailsTable
          rows={[
            { label: 'Délégant', value: delegation.from_name },
            { label: 'Délégataire', value: delegation.to_name },
            { label: 'Périmètre', value: delegation.scope_label },
            { label: 'Début', value: delegation.start_date, show: has(delegation.start_date) },
            { label: 'Fin', value: has(delegation.end_date) ? delegation.end_date : 'Sans date de fin' },
          ]}
        />
        <Button href={action_url}>Voir mes délégations</Button>
      </Block>
      <Block top={24} bottom={36}>
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

DelegationChanged.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Julien' },
  delegation: {
    status_label: 'accordée',
    changed_by: 'Michel Oliveri',
    changed_at: '24/11/2026',
    from_name: 'Sophie Martin',
    to_name: 'Julien Bernard',
    scope_label: 'Dossiers OMNES EDUCATION',
    start_date: '25/11/2026',
    end_date: '12/12/2026',
  },
  action_url: 'https://app.exemple.fr/delegations',
} satisfies DelegationChangedProps;
