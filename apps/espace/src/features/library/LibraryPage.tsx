import { formatCents } from '@legarec/contracts';
import {
  AffichageCompact,
  Alerte,
  Avis,
  BandeauDelegation,
  Avatar,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampCode,
  ChampNombre,
  ChampTelephone,
  Chiffre,
  Chronologie,
  DepotFichiers,
  Droit,
  Embleme,
  Initiale,
  ElementChoix,
  ElementListe,
  ListeElements,
  EtatListe,
  Faits,
  FilMessages,
  HistogrammeGroupe,
  HistogrammeMensuel,
  Icone,
  Identifiant,
  Indicateur,
  Interrupteur,
  Jauge,
  Legende,
  ListeBarres,
  Marque,
  Matrice,
  MenuActions,
  Onglets,
  PageHeader,
  Pagination,
  PiedDePage,
  Progression,
  Reglage,
  Repartition,
  Statut,
  SuggestionIA,
  Tableau,
  TexteIdentifiants,
  TicketMontants,
  Pastille,
  ChoixPastille,
  Toolbar,
  Tuile,
  useConfirm,
  useToast,
  ICON_FAMILIES,
  type Tone,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type ReactNode } from 'react';
import css from './LibraryPage.module.css';

const TONES: Tone[] = ['neutral', 'marine', 'info', 'success', 'warning', 'danger', 'violet', 'teal', 'or'];
const VARIANTS = ['primary', 'secondary', 'ghost', 'danger', 'danger-outline', 'success', 'dark', 'link', 'ai', 'ai-solid'] as const;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Carte title={title}>
      <div className={layout.inline}>{children}</div>
    </Carte>
  );
}

/** Demonstration of packages/ui, only routed in development. */
export function LibraryPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = useState('one');
  const [text, setText] = useState('');
  const [iconQuery, setIconQuery] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('1250.50');
  const [siret, setSiret] = useState('');
  const [on, setOn] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [page, setPage] = useState(1);
  const tabs = [
    { label: 'Premier', count: 3, selected: tab === 'one', pick: () => setTab('one') },
    { label: 'Second', selected: tab === 'two', pick: () => setTab('two') },
  ];
  return (
    <>
      <PageHeader
        title="Bibliothèque de composants"
        description="En développement seulement"
        status={{ label: 'À jour', tone: 'success' }}
        stats={[
          { label: 'Composants', value: '40' },
          { label: 'Erreurs axe', value: '0', tone: 'success' },
        ]}
        actions={[{ label: 'Action principale', primary: true, onPress: () => toast({ message: 'Action effectuée.', undo: () => undefined }) }]}
      />
      <Toolbar label="Exemple de barre d’outils" tabsLabel="Vues" tabs={tabs} placeholder="Rechercher…" query={text} onQuery={setText} />
      <Group title="Bouton">
        {VARIANTS.map((variant) => (
          <Bouton key={variant} variant={variant} label={variant} />
        ))}
        <Bouton label="Désactivé" disabled />
        <Bouton label="Chargement" loading />
        <Bouton variant="secondary" label="Exporter" soon />
        <Bouton label="Envoyer" soon="l’envoi n’est pas encore relié à l’espace." />
      </Group>
      <Carte title="Icone">
        <Champ label="Chercher une icône" value={iconQuery} onChange={setIconQuery} />
        {ICON_FAMILIES.map((family) => {
          const shown = family.icons.filter((icon) => icon.includes(iconQuery.trim().toLowerCase()));
          if (!shown.length) return null;
          return (
            <section key={family.label} aria-label={family.label}>
              <h3 className={css.family}>{family.label}</h3>
              <ul className={css.icons}>
                {shown.map((icon) => (
                  <li key={icon}>
                    <Icone icon={icon} size={20} />
                    <code>{icon}</code>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </Carte>
      <Group title="Badge et Statut">
        {TONES.map((tone) => (
          <Badge key={tone} label={tone} tone={tone} />
        ))}
        <Statut label="En service" tone="success" />
        <Statut label="À surveiller" tone="warning" />
      </Group>
      <Group title="Avatar">
        <Avatar title="Camille Laurent" presence="call" />
        <Avatar title="Hugo Benali" presence="dispo" tone="or" />
        <Avatar title="Sarah Morel" presence="off" tone="info" />
      </Group>
      <Group title="Emblème">
        <Embleme />
        <Embleme size={48} />
        <Initiale />
        <Initiale size="lg" />
      </Group>
      <Group title="Marque">
        <Marque />
        <Marque subtitle="Espace créancier" />
        <Marque size="lg" />
      </Group>
      <Carte title="Champ">
        <div className={layout.form}>
          <Champ label="Texte" value={text} help="Une aide reliée au champ" onChange={setText} />
          <Champ label="En erreur" value="" error="Ce champ est obligatoire." />
          <Champ
            label="Liste"
            type="select"
            value="a"
            options={[
              { value: 'a', label: 'Choix A' },
              { value: 'b', label: 'Choix B' },
            ]}
          />
        </div>
      </Carte>
      <Carte title="ChampCode, ChampTelephone, ChampNombre et masques">
        <div className={layout.form}>
          <ChampCode label="Code à 6 chiffres" help="Un code collé remplit les cases" length={6} value={code} onChange={setCode} />
          <ChampTelephone label="Téléphone" help="France par défaut" value={phone} onChange={setPhone} />
          <ChampNombre label="Montant" kind="amount" suffix="€" min={0} value={amount} onChange={setAmount} />
          <Champ label="SIRET" mask="siret" value={siret} onChange={setSiret} />
        </div>
      </Carte>
      <Group title="Interrupteur et Case">
        <Interrupteur checked={on} label="Activer" labelPosition="end" onToggle={setOn} />
        <Interrupteur checked locked label="Toujours actif" labelPosition="end" />
        <Case label="Case à cocher" checked={on} onToggle={setOn} />
      </Group>
      <Carte title="Reglage" padding="none">
        <Reglage first label="Réglage" description="Description du réglage" checked={on} onToggle={setOn} />
        <Reglage kind="value" label="Valeur" value="01 87 88 02 98" status="Vérifié" statusTone="success" />
      </Carte>
      <Group title="Onglets et Pagination">
        <Onglets label="Exemple segmenté" items={tabs} />
        <Onglets label="Exemple souligné" variant="underline" items={tabs} />
        <Pagination page={page} size={25} total={248} onPage={setPage} onSize={() => undefined} />
      </Group>
      <Carte title="Avis, BandeauDelegation et affichage compact" description="Dans l’application de bureau">
        <div className={layout.stack}>
          <BandeauDelegation directorName="Marie Dubreuil" kinds="administrative" />
          <Avis title="2 envois incertains" text="Sans nouvelle depuis 48 heures" actionLabel="Vérifier">
            Le détail s’ouvre sous la ligne.
          </Avis>
          <Avis tone="info" title="2 créances déposées à valider" actionLabel="Voir les dépôts" actionHref="/debiteurs" />
          <AffichageCompact value>
            <Toolbar
              label="Filtres compacts"
              filters={['Échéance', 'Gestionnaire', 'Mode'].map((label) => ({ label, value: 'Tous', options: ['Tous'], onChange: () => undefined }))}
            />
          </AffichageCompact>
        </div>
      </Carte>
      <div className={layout.grid}>
        <Tuile title="Tuile" description="Accès à une rubrique" icon="sliders" status="À jour" href="/parametres" />
        <Indicateur label="Indicateur" value="54 %" sub="sur 30 jours" bar={54} />
      </div>
      <Carte title="Progression">
        <Progression value={62} label="Objectif" showValue />
      </Carte>
      <Carte title="Jauge" description="Un taux ou un objectif, son chiffre écrit à côté ; au-delà de l’objectif, un trait or le marque">
        <div className={layout.inline}>
          <Jauge value={54} label="Taux de recouvrement : 54 %">
            <strong>54 %</strong>
          </Jauge>
          <Jauge value={107} max={107} target={100} label="Objectif mensuel atteint à 107 %">
            <strong>107 % de l’objectif</strong>
          </Jauge>
        </div>
      </Carte>
      <Carte title="Chiffre" description="Un chiffre et son unité, plus petite, sur la même ligne">
        <p>
          <Chiffre value="18 184 € HT" /> · <Chiffre value="55 %" /> · <Chiffre value="2.18 M€" />
        </p>
      </Carte>
      <Carte
        title="TicketMontants"
        description="Un ticket comptable : libellés à gauche, signes alignés, montants alignés à droite, un trait avant chaque total"
      >
        <div className={layout.stack}>
          <TicketMontants
            caption="Montants de la facture F-2026-0712"
            lines={[
              { label: 'Montant principal', value: formatCents(1_860_000, { decimals: 'always' }) },
              { label: 'Intérêts', value: formatCents(51_230, { decimals: 'always' }), sign: '+' },
              { label: 'Frais', value: formatCents(4000, { decimals: 'always' }), sign: '+' },
              { label: 'Total à payer', value: formatCents(1_915_230, { decimals: 'always' }), sign: '=', total: true },
              { label: 'Total payé', value: formatCents(200_000, { decimals: 'always' }), sign: '−' },
              { label: 'Reste à payer', value: formatCents(1_715_230, { decimals: 'always' }), sign: '=', total: true },
            ]}
          />
        </div>
      </Carte>
      <Carte title="ListeElements" description="Une ligne par chose à lire ou à faire : icône, titre, détail, actions" padding="none">
        <ListeElements>
          <ElementListe
            unread
            icon="euro"
            tone="success"
            title="Virement reçu"
            description="Paiement · 11:07"
            actions={<Bouton size="sm" variant="secondary" label="Rapprocher" />}
          />
          <ElementListe done icon="phone" tone="marine" title="Rappeler le débiteur" description="Fait ce matin" actions="09:51" />
        </ListeElements>
      </Carte>
      <Carte title="ElementChoix" description="Une ligne à choisir, dont le détail s’affiche à côté" padding="none">
        <ListeElements label="Exemple de lignes à choisir">
          <ElementChoix aria-current title="Exemple SAS" aside="48 200 €">
            Promesse à contrôler
          </ElementChoix>
          <ElementChoix title="Exemple SARL" aside="6 240 €">
            Premier contact téléphonique
          </ElementChoix>
        </ListeElements>
      </Carte>
      <Carte title="Faits" description="Un libellé et sa valeur par ligne">
        <Faits
          items={[
            ['Honoraires', '8 % HT du recouvré'],
            ['Remise autorisée', '≤ 5 %'],
          ]}
        />
      </Carte>
      <Carte title="Chronologie" description="Ce qui s’est passé, ou les étapes à venir">
        <div className={layout.stack}>
          <Chronologie items={[{ id: 'call', tone: 'danger', title: 'Appel sans réponse', lines: ['Message laissé', '19 nov. 2026'] }]} />
          <Chronologie
            items={[
              { id: 'first', number: 1, state: 'DONE', title: 'Rappel amiable', lines: ['J+7 · envoyé'] },
              { id: 'second', number: 2, state: 'NEXT', title: 'Relance ferme', lines: ['J+30 · à faire'] },
            ]}
          />
        </div>
      </Carte>
      <Carte title="Pastille" description="Un statut en pastille colorée, une couleur par type (statuts des factures)">
        <div className={layout.stack}>
          <p className={layout.inline}>
            <Pastille label="À traiter" tone="warning" />
            <Pastille label="En cours de traitement" tone="info" />
            <Pastille label="Facture réglée" tone="success" />
            <Pastille label="Promesse de paiement" tone="violet" />
            <Pastille label="Échéancier" tone="teal" />
            <Pastille label="Demande de duplicata" tone="neutral" />
          </p>
          <ChoixPastille
            label="Statut de la facture F-2026-0712"
            value="PROMISE"
            options={[
              { value: 'TO_PROCESS', label: 'À traiter', tone: 'warning' },
              { value: 'PROMISE', label: 'Promesse de paiement', tone: 'violet' },
            ]}
            onChange={() => undefined}
          />
        </div>
      </Carte>
      <Carte title="MenuActions" description="Les actions qui ne tiennent pas à côté des principales, dans un menu">
        <MenuActions label="Plus d’actions" items={[{ label: 'Envoyer une relance' }, { label: 'Envoyer un lien de paiement' }]} />
      </Carte>
      <Carte
        title="Identifiant"
        description="Un SIREN, un SIRET, un numéro de TVA ou de facture, écrit comme le texte autour, que l’extension d’appel 3CX ne change jamais en lien ; TexteIdentifiants les trouve dans un texte, un numéro de téléphone y reste un lien"
      >
        <p>
          SIREN <Identifiant value="512 384 920" /> · SIRET <Identifiant value="512 384 920 00027" /> · TVA <Identifiant value="FR 76 512 384 920" />
        </p>
        <p>
          <TexteIdentifiants text="LGR-2026-00142 · SIRET 512 334 871 00088 · facture 2026-1184 · standard 04 72 18 45 90" />
        </p>
      </Carte>
      <Carte title="HistogrammeMensuel" description="Un montant par mois, le mois et son chiffre écrits sous chaque barre">
        <HistogrammeMensuel
          label="Recouvré par mois"
          data={[
            { label: 'Juin', amount: 9_810_000 },
            { label: 'Juil.', amount: 10_460_000 },
            { label: 'Août', amount: 8_120_000 },
            { label: 'Sept.', amount: 11_420_000 },
            { label: 'Oct.', amount: 12_100_000 },
            { label: 'Nov.', amount: 12_840_000 },
          ]}
          target={12_000_000}
          valueFormatter={(amount) => `${Math.round(amount / 100_000)} k€`}
        />
      </Carte>
      <Carte
        title="HistogrammeGroupe"
        description="Des valeurs par période côte à côte, chaque chiffre écrit sous sa barre ; une ligne par période quand une colonne manque de place pour son texte"
      >
        <div className={layout.stack}>
          <HistogrammeGroupe
            label="Créances confiées et montants recouvrés"
            series={[
              { name: 'Confié', color: 'var(--data-1)' },
              { name: 'Recouvré', color: 'var(--marine)' },
            ]}
            data={[
              { label: 'Août', values: [15_400_000, 12_800_000] },
              { label: 'Sept.', values: [23_000_000, 16_700_000] },
              { label: 'Oct.', values: [22_800_000, 16_600_000] },
              { label: 'Nov.', values: [21_400_000, 18_600_000] },
            ]}
            valueFormatter={(amount) => `${Math.round(amount / 100_000)}\u00a0k€`}
          />
          <HistogrammeGroupe
            label="Appels par heure, de 8 h à 18 h"
            series={[{ name: 'Appels', color: 'var(--data-2)' }]}
            data={[2, 3, 2, 1, 0, 2, 3, 3, 2, 1, 0].map((calls, index) => ({ label: String(8 + index), values: [calls] }))}
            valueFormatter={(calls) => calls.toLocaleString('fr-FR')}
            describePeriod={(hour) => `${hour} h`}
            height={5}
          />
        </div>
      </Carte>
      <Carte title="ListeBarres" description="Des valeurs nommées, chaque valeur écrite au bout de sa barre">
        <ListeBarres
          label="Encours par ancienneté"
          data={[
            { name: 'Non échu', value: 488_130 },
            { name: '0 – 30 jours', value: 384_130 },
            { name: '31 – 60 jours', value: 205_530 },
            { name: 'Plus de 90 jours', value: 91_160 },
          ]}
          valueFormatter={(value) => `${value.toLocaleString('fr-FR')} €`}
        />
      </Carte>
      <Carte title="Repartition" description="Les parts d’un tout, chaque chiffre écrit dans la légende">
        <Repartition
          label="Dossiers par statut"
          data={[
            { name: 'En relance', value: 31, color: 'var(--info)' },
            { name: 'Échéancier', value: 9, color: 'var(--warning)' },
            { name: 'Contentieux', value: 4, color: 'var(--danger)' },
            { name: 'Soldé', value: 12, color: 'var(--success)' },
          ]}
        />
      </Carte>
      <Carte title="Repartition (barre)" description="Des étapes qui se suivent, en une seule barre">
        <Repartition
          variant="bar"
          label="Encours par ancienneté, en une barre"
          data={[
            { name: 'Non échu', value: 45, color: 'var(--data-1)' },
            { name: '0 – 30 jours', value: 23, color: 'var(--data-2)' },
            { name: '31 – 60 jours', value: 20, color: 'var(--data-3)' },
            { name: 'Plus de 60 jours', value: 12, color: 'var(--danger)' },
          ]}
        />
      </Carte>
      <Alerte tone="info" title="Information" text="Un message d’information." />
      <Alerte tone="success" text="Un message de réussite." />
      <Alerte tone="warning" text="Un avertissement." />
      <Alerte tone="danger" title="Erreur" text="Un message d’erreur." />
      <Alerte
        tone="info"
        title="Aucune date de bascule"
        text="La commission est retenue sur chaque reversement, comme aujourd’hui. Le Directeur fixe la date à partir de laquelle elle est facturée chaque mois."
        actionLabel="Paramètres › Facturation"
        actionHref="/parametres/facturation"
      />
      <Alerte tone="neutral" compact text="Une information courte, en version compacte." />
      <Carte title="Droit" description="Une marque, puis les mots du droit et sa précision : il se lit sans la couleur">
        <div className={layout.inline}>
          <Droit access="yes" label="Oui" />
          <Droit access="limited" label="Ses dossiers" />
          <Droit access="delegated" label="Par délégation" detail="technique" />
          <Droit access="no" label="Non" />
        </div>
      </Carte>
      <Carte title="Legende" description="Une ligne par notion ; le terme peut être dessiné comme sur la page">
        <Legende
          title="Comment lire le tableau"
          items={[
            { term: 'Oui', mark: <Droit access="yes" label="Oui" />, text: 'Droit propre du rôle.' },
            { term: 'Non', mark: <Droit access="no" label="Non" />, text: 'Jamais.' },
          ]}
        />
      </Carte>
      <Carte title="Matrice" description="Lignes rangées par thème ; en fiches quand son cadre est étroit et dès 150 % de texte" padding="none">
        <Matrice
          caption="Exemple de matrice"
          hideCaption
          rowHeader="Action"
          highlight="second"
          columns={[
            { key: 'first', label: 'Premier rôle' },
            { key: 'second', label: 'Second rôle', note: 'Votre rôle' },
          ]}
          groups={[
            {
              key: 'theme',
              title: 'Un thème',
              rows: [
                {
                  key: 'action',
                  label: 'Une action',
                  detail: 'Sa précision.',
                  cells: { first: <Droit access="no" label="Non" />, second: <Droit access="delegated" label="Par délégation" /> },
                },
              ],
            },
          ]}
        />
      </Carte>
      <Carte title="Tableau" padding="none">
        <Tableau
          caption="Exemple de tableau"
          hideCaption
          bordered={false}
          rows={[
            { id: '1', name: 'Bâtiplus SAS', amount: '48 200 €' },
            { id: '2', name: 'Atelier Mistral', amount: '3 480 €' },
          ]}
          rowId={(row) => row.id}
          columns={[
            { key: 'name', label: 'Débiteur', render: (row) => row.name },
            { key: 'amount', label: 'Montant', align: 'right', render: (row) => row.amount },
          ]}
        />
      </Carte>
      <Carte title="EtatListe">
        <EtatListe kind="empty" />
        <EtatListe kind="noresult" onAction={() => undefined} />
        <EtatListe kind="error" onAction={() => undefined} />
      </Carte>
      <Group title="Confirm et Toast">
        <Bouton
          variant="secondary"
          label="Ouvrir une confirmation"
          onPress={() =>
            confirm({
              title: 'Confirmer cet exemple ?',
              body: 'Rien n’est enregistré.',
              details: [{ k: 'Exemple', v: 'Oui' }],
              confirmLabel: 'Confirmer',
              onConfirm: () => undefined,
            })
          }
        />
        <Bouton variant="secondary" label="Afficher un toast" onPress={() => toast({ message: 'Exemple de message.', undo: () => undefined })} />
        <Bouton
          variant="secondary"
          label="Afficher un toast à deux actions"
          onPress={() =>
            toast({ message: 'Exemple de fichier.', action: { label: 'Ouvrir', run: () => undefined }, more: { label: 'Afficher', run: () => undefined } })
          }
        />
      </Group>
      <SuggestionIA
        title="Suggestion de l’IA"
        note="À vérifier avant de s’y fier."
        facts={[
          { k: 'Premier', v: 'élément' },
          { k: 'Second', v: 'élément' },
        ]}
      />
      <Carte title="DepotFichiers">
        <DepotFichiers label="Déposez un fichier" hint="PDF, 10 Mo max." accept=".pdf" files={files} onChange={setFiles} />
      </Carte>
      <Carte title="FilMessages">
        <FilMessages
          label="Exemple de fil"
          messages={[
            { id: '1', mine: false, who: 'Cabinet', when: '09:40', text: 'Bonjour' },
            { id: '2', mine: true, who: 'Vous', when: '10:02', text: 'Bonjour', receipt: 'Reçu' },
          ]}
        />
      </Carte>
      <PiedDePage />
    </>
  );
}
