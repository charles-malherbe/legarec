import { settingsSection, templateDetail, templatesData, type TemplateSummary } from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, ElementListe, EtatListe, FenetreModale, ListeElements, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { lazy, Suspense, useState } from 'react';
import { api } from '../../app/api';
import { useApi } from '../../app/data';

/** Loaded when a preview opens: it brings the pages of the templates. */
const TemplatePreview = lazy(async () => ({ default: (await import('../templates/TemplatePreview')).TemplatePreview }));
/** What each template of the catalogue is for; one added by the firm says so. */
const USES: Record<string, string> = {
  'fac-com': 'Prestation ou commission facturée à un client',
  'dev-amiable': 'Proposition chiffrée, à un créancier ou à un prospect',
  'con-convention': 'Contrat signé avec un créancier',
  avoir: 'Corrige une facture déjà émise',
  amiable: 'Premier courrier au débiteur',
  ferme: 'Deuxième courrier, sans réponse au premier',
  demeure: 'Dernier courrier avant une procédure, en recommandé',
  echeancier: 'Paiement en plusieurs fois proposé au débiteur',
  attestation: 'Dossier entièrement réglé',
};
const ICONS = { INVOICE: 'invoice', QUOTE: 'quote', CONTRACT: 'contract', CREDIT_NOTE: 'file' } as const;
const purposeOf = (item: TemplateSummary) => USES[item.id] ?? 'Modèle ajouté par le cabinet';
/** « modele-mise-en-demeure.docx ». */
export const wordFileName = (name: string) =>
  `modele-${name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')}.docx`;

/**
 * « Kit modèles » (29/12/2026), beside the media kit: the documents of Facturation and the letters in service, each one as a
 * Word file to fill in by hand. Written here, the library loaded at the first click only.
 */
export function TemplateKit() {
  const toast = useToast();
  const { data, error, refetch } = useApi(templatesData, '/templates');
  const [writing, setWriting] = useState<string | null>(null);
  const [shown, setShown] = useState<TemplateSummary | null>(null);
  const take = async (item: TemplateSummary) => {
    if (writing) return;
    setWriting(item.id);
    try {
      const [{ firmOf, wordModel }, detail, cabinet] = await Promise.all([
        import('./word'),
        api(templateDetail, `/templates/${encodeURIComponent(item.id)}`),
        api(settingsSection, '/settings/firm/cabinet'),
      ]);
      saveFile(await wordModel(item, detail, firmOf(cabinet)), wordFileName(item.name));
      toast({ message: 'Fichier Word téléchargé.' });
    } catch {
      toast({ message: 'Le fichier Word n’a pas pu être préparé. Réessayez.', tone: 'danger' });
    } finally {
      setWriting(null);
    }
  };
  if (!data)
    return (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  const word = (item: TemplateSummary) => (
    <Bouton
      variant="word"
      size="sm"
      icon="file-word"
      label="Télécharger en Word"
      ariaLabel={`Télécharger en Word : ${item.name}`}
      loading={writing === item.id}
      onPress={() => void take(item)}
    />
  );
  const offered = data.items.filter((item) => item.ready && !item.hidden);
  const groups = [
    { title: 'Facturation', description: 'Factures, devis, avoirs et contrats du cabinet', items: offered.filter((item) => item.billing) },
    {
      title: 'Courriers',
      description: 'Lettres au débiteur, simples ou recommandées',
      items: offered.filter((item) => ['Courrier', 'LRAR'].includes(item.channel)),
    },
  ];
  return (
    <>
      <Alerte
        tone="info"
        title="Des fichiers à remplir à la main"
        text="Remplissez ce qui est entre crochets, sur fond jaune. Un document rempli dans Word n’est ni numéroté, ni enregistré, ni suivi par Legarec."
      />
      {groups.map(({ title, description, items }) => (
        <Carte key={title} title={title} description={description} padding="none" region>
          {items.length === 0 ? (
            <EtatListe kind="empty" title="Aucun modèle proposé" text="Tous les modèles de ce groupe sont masqués dans Paramètres › Modèles de documents." />
          ) : (
            <ListeElements label={title}>
              {items.map((item) => (
                <ElementListe
                  key={item.id}
                  icon={item.billing ? ICONS[item.billing] : 'mail'}
                  tone={item.billing ? 'marine' : 'info'}
                  title={
                    <span className={layout.inline}>
                      {item.name}
                      {item.channel === 'LRAR' && <Badge label="LRAR" tone="danger" />}
                    </span>
                  }
                  description={purposeOf(item)}
                  actions={
                    <>
                      <Bouton variant="secondary" size="sm" icon="eye" label="Aperçu" ariaLabel={`Aperçu : ${item.name}`} onPress={() => setShown(item)} />
                      {word(item)}
                    </>
                  }
                />
              ))}
            </ListeElements>
          )}
        </Carte>
      ))}
      <FenetreModale open={shown !== null} title={`Aperçu : ${shown?.name ?? ''}`} size="page" onClose={() => setShown(null)}>
        {shown && (
          <div className={layout.stack}>
            <span className={layout.hint}>
              Le document tel que Legarec l’imprime. Le fichier Word reprend ces textes, dans une mise en page plus simple à modifier.
            </span>
            <div className={layout.inline}>{word(shown)}</div>
            <Suspense fallback={<EtatListe kind="loading" />}>
              <TemplatePreview id={shown.id} kit />
            </Suspense>
          </div>
        )}
      </FenetreModale>
    </>
  );
}
