import { agenda, callCampaigns, companyName, dashboard, formatDate, type callsData } from '@legarec/contracts';
import { Badge, Bouton, Carte, EtatListe } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi } from '../../app/data';
import { soonAt } from '../../app/features';
import { campaignRule } from './CampaignPanel';
import { ClavierAppel } from './ClavierAppel';
import css from './FileTerminee.module.css';

const SHOWN = 5;
const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;
const weekday = (day: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/**
 * No call left (22/12/2026): in place of an empty page, what the session gave, a campaign to call, the calls planned for
 * the days to come, what else the day asks, and a keypad for any other number. Nobody is proposed for a call here: the queue alone knows the caps of
 * calls and the collective procedures.
 */
export function FileTerminee({ data, onChoose }: { data: z.infer<typeof callsData>; onChoose: (campaign: string | null) => void }) {
  const scope = useCreditorScope();
  const planned = useApi(agenda, '/reminders');
  const campaigns = useApi(callCampaigns, '/calls/campaigns');
  const day = useApi(dashboard, `/dashboard?creditor=${scope.id}`);
  const mine = (creditorId: string | null) => scope.id === 'all' || creditorId === scope.id;
  const calls = (planned.data?.items ?? [])
    .filter((item) => item.type === 'CALL' && !item.done && item.canAct && item.date > planned.data!.today && mine(item.creditorId))
    .sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
  const others = (campaigns.data?.campaigns ?? []).filter((item) => item.id !== data.campaignId);
  // A call proposed by the dashboard is not in the queue for a reason (its cap, a procedure): the other tasks only.
  const tasks = (day.data?.priorities ?? []).filter((item) => !item.done && item.icon !== 'phone');
  const { calls: placed, reached, promises } = data.stats;
  return (
    <>
      <section aria-labelledby="file-terminee" className={`${layout.card} ${css.head}`}>
        <span className={layout.text}>
          <h2 id="file-terminee" className={css.title}>
            File d’appels terminée
          </h2>
          <span className={layout.muted}>
            {placed > 0
              ? `Aujourd’hui : ${plural(placed, 'appel')}, ${plural(reached, 'débiteur joint', 'débiteurs joints')}, promesses : ${promises}.`
              : data.campaignId
                ? `Aucun appel à passer pour la campagne « ${data.campaign} ».`
                : 'Aucun appel à passer pour le moment.'}{' '}
            Les rappels du jour s’ajouteront automatiquement.
          </span>
        </span>
        {data.campaignId && <Bouton variant="secondary" label="Revenir aux appels du jour" onPress={() => onChoose(null)} />}
      </section>
      <div className={css.columns}>
        <ClavierAppel down={data.tcx === 'DOWN'} />
        <div className={css.grid}>
          <Block
            title="Lancer une campagne"
            description="Ses dossiers entrent dans votre file."
            read={campaigns}
            empty={others.length === 0 && 'Aucune autre campagne en cours.'}
          >
            {others.slice(0, SHOWN).map((item) => (
              <li key={item.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <strong>{item.name}</strong>
                  <span className={layout.hint}>{campaignRule(item)}</span>
                </span>
                <Bouton variant="secondary" size="sm" label="Appeler" ariaLabel={`Appeler la campagne ${item.name}`} onPress={() => onChoose(item.id)} />
              </li>
            ))}
          </Block>
          <Block
            title="Prochains appels"
            description={calls.length > SHOWN ? `${SHOWN} premiers sur ${calls.length}` : 'Prévus dans l’agenda, après aujourd’hui.'}
            read={planned}
            empty={calls.length === 0 && 'Aucun appel prévu dans les prochains jours.'}
            more={{ label: 'Ouvrir l’agenda', to: '/relances' }}
          >
            {calls.slice(0, SHOWN).map((item) => (
              <li key={item.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  {item.caseId ? (
                    <Link to={`/debiteurs/${item.caseId}`} className={layout.link}>
                      {companyName(item.debtor)}
                    </Link>
                  ) : (
                    <strong>{companyName(item.debtor)}</strong>
                  )}
                  <span className={layout.hint}>{item.title}</span>
                </span>
                <span className={css.when}>
                  <span>{weekday(item.date)}</span>
                  <span className={layout.hint}>
                    {formatDate(item.date)}
                    {item.time && ` · ${item.time}`}
                  </span>
                </span>
              </li>
            ))}
          </Block>
          <Block
            title="À faire en attendant"
            description="Vos autres priorités du jour, sans appel."
            read={day}
            empty={tasks.length === 0 && 'Aucune autre priorité aujourd’hui.'}
            more={{ label: 'Voir le tableau de bord', to: '/' }}
          >
            {tasks.slice(0, SHOWN).map((item) => (
              <li key={item.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <strong>{item.title}</strong>
                  <span className={layout.hint}>{item.meta}</span>
                  <span>
                    <Badge label={item.tag} tone="neutral" />
                  </span>
                </span>
                <Bouton variant="secondary" size="sm" label={item.cta} ariaLabel={`${item.cta} : ${item.title}`} href={item.href} soon={soonAt(item.href)} />
              </li>
            ))}
          </Block>
        </div>
      </div>
    </>
  );
}

/** One list of the page, read on its own: one that fails leaves the others. */
function Block({
  title,
  description,
  read,
  empty,
  more,
  children,
}: {
  title: string;
  description: string;
  read: { data: unknown; error: unknown; refetch: () => unknown };
  empty: string | false;
  more?: { label: string; to: string };
  children: ReactNode;
}) {
  return (
    <Carte title={title} description={description} padding="none">
      {!read.data ? (
        <EtatListe kind={read.error ? 'error' : 'loading'} compact count={3} onAction={() => void read.refetch()} />
      ) : empty ? (
        <p className={css.none}>{empty}</p>
      ) : (
        <ul className={layout.list} aria-label={title}>
          {children}
        </ul>
      )}
      {more && (
        <Link to={more.to} className={`${layout.link} ${css.more}`}>
          {more.label}
        </Link>
      )}
    </Carte>
  );
}
