import { settingsSection } from '@legarec/contracts';
import { nativeHost, saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, ElementListe, EtatListe, FenetreModale, ListeElements, useToast, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { lazy, Suspense, useState } from 'react';
import { api } from '../../app/api';

/** Loaded when a preview opens, with the library that draws a Word file. */
const WordPreview = lazy(() => import('./WordPreview'));

interface WordModel {
  /** Its file in `word/`. */
  id: string;
  name: string;
  purpose: string;
  icon: IconName;
  registered?: true;
}
/** The documents of the firm's archive of 29/12/2026. The signed payment plan is not one: its certificate is only true once signed online. */
export const WORD_MODELS: { title: string; description: string; items: WordModel[] }[] = [
  {
    title: 'Courriers au débiteur',
    description: 'Lettres et pièces remises pendant le recouvrement',
    items: [
      { id: 'lettre', name: 'Relance amiable', purpose: 'Courrier au débiteur, simple ou recommandé', icon: 'mail' },
      { id: 'mise-en-demeure', name: 'Mise en demeure', purpose: 'Dernier courrier avant une procédure, en recommandé', icon: 'mail', registered: true },
      {
        id: 'proposition-echeancier',
        name: 'Proposition d’échéancier',
        purpose: 'Paiement en plusieurs fois proposé par courrier, avec un coupon à retourner',
        icon: 'calendar',
      },
      { id: 'echeancier', name: 'Échéancier de paiement', purpose: 'Dates et montants convenus avec le débiteur', icon: 'calendar' },
      { id: 'releve-compte', name: 'Relevé de compte', purpose: 'Factures, paiements reçus et solde d’un dossier', icon: 'file' },
      { id: 'quittance', name: 'Quittance', purpose: 'Reçu d’un virement ou d’un chèque', icon: 'file' },
      { id: 'attestation-solde', name: 'Attestation de solde', purpose: 'Dossier entièrement réglé', icon: 'file' },
      { id: 'rib', name: 'RIB', purpose: 'Coordonnées du compte dédié, avec la référence à indiquer', icon: 'bank' },
    ],
  },
  {
    title: 'Facturation et contrats',
    description: 'Factures, devis, avoirs et conventions du cabinet',
    items: [
      { id: 'facture', name: 'Facture', purpose: 'Prestation ou commission facturée à un client', icon: 'invoice' },
      { id: 'avoir', name: 'Avoir', purpose: 'Corrige une facture déjà émise', icon: 'file' },
      { id: 'devis', name: 'Devis', purpose: 'Proposition chiffrée, à un créancier ou à un prospect', icon: 'quote' },
      {
        id: 'proposition-commerciale',
        name: 'Proposition commerciale',
        purpose: 'Présente l’approche et les conditions du cabinet à un prospect',
        icon: 'quote',
      },
      { id: 'contrat-client', name: 'Convention de recouvrement', purpose: 'Contrat signé avec un créancier', icon: 'contract' },
    ],
  },
  {
    title: 'Relevés et rapports',
    description: 'Documents remis aux créanciers et suivi de l’activité',
    items: [
      { id: 'dossier-creancier', name: 'Dossier remis au créancier', purpose: 'Factures, paiements, solde et actions menées', icon: 'file' },
      { id: 'releve-creancier', name: 'Relevé du créancier', purpose: 'Encaissements et reversements d’une période', icon: 'file' },
      { id: 'releve-reversement', name: 'Relevé de reversement', purpose: 'Détail d’un reversement et de sa commission', icon: 'file' },
      { id: 'rapport', name: 'Rapport de suivi', purpose: 'Résultats et prochaines étapes, pour un client', icon: 'chart' },
      { id: 'rapport-activite', name: 'Rapport d’activité', purpose: 'Chiffres du cabinet, document interne', icon: 'chart' },
    ],
  },
  {
    title: 'Cabinet',
    description: 'Documents internes',
    items: [
      { id: 'compte-rendu', name: 'Compte rendu de réunion', purpose: 'Points abordés, décisions et actions à mener', icon: 'file' },
      { id: 'contrat-salarie', name: 'Contrat de travail', purpose: 'Embauche à durée indéterminée', icon: 'contract' },
    ],
  },
];

/**
 * « Kit modèles » (29/12/2026), beside the media kit: the documents of the firm as Word files to fill in by hand, each one loaded
 * when it is opened or taken.
 */
export function TemplateKit() {
  const toast = useToast();
  const [writing, setWriting] = useState<string | null>(null);
  const [shown, setShown] = useState<WordModel | null>(null);
  const take = async (item: WordModel) => {
    if (writing) return;
    setWriting(item.id);
    try {
      const [{ firmOf, wordFile, WORD_TYPE }, cabinet] = await Promise.all([import('./word'), api(settingsSection, '/settings/firm/cabinet')]);
      saveFile(new Blob([await wordFile(item.id, firmOf(cabinet))], { type: WORD_TYPE }), `modele-${item.id}.docx`);
      // The desktop application says itself where the file went, or nothing when the saving was given up.
      if (!nativeHost()) toast({ message: 'Fichier Word téléchargé.' });
    } catch {
      toast({ message: 'Le fichier Word n’a pas pu être préparé. Réessayez.', tone: 'danger' });
    } finally {
      setWriting(null);
    }
  };
  const word = (item: WordModel) => (
    <Bouton
      variant="word"
      size="sm"
      icon="download"
      label="Télécharger"
      ariaLabel={`Télécharger : ${item.name}`}
      loading={writing === item.id}
      onPress={() => void take(item)}
    />
  );
  return (
    <>
      <Alerte
        tone="info"
        title="Des fichiers à remplir à la main"
        text="Remplissez ce qui est entre crochets, sur fond jaune. Un document rempli dans Word n’est ni numéroté, ni enregistré, ni suivi par Legarec."
      />
      {WORD_MODELS.map(({ title, description, items }) => (
        <Carte key={title} title={title} description={description} padding="none" region>
          <ListeElements label={title}>
            {items.map((item) => (
              <ElementListe
                key={item.id}
                icon={item.icon}
                tone="marine"
                title={
                  <span className={layout.inline}>
                    {item.name}
                    {item.registered && <Badge label="LRAR" tone="danger" />}
                  </span>
                }
                description={item.purpose}
                actions={
                  <>
                    <Bouton variant="secondary" size="sm" icon="eye" label="Aperçu" ariaLabel={`Aperçu : ${item.name}`} onPress={() => setShown(item)} />
                    {word(item)}
                  </>
                }
              />
            ))}
          </ListeElements>
        </Carte>
      ))}
      <FenetreModale open={shown !== null} title={`Aperçu : ${shown?.name ?? ''}`} size="page" onClose={() => setShown(null)}>
        {shown && (
          <div className={layout.stack}>
            <span className={layout.hint}>Le fichier Word tel que vous le téléchargez ; ce qui reste à remplir est entre crochets.</span>
            <div className={layout.inline}>{word(shown)}</div>
            <Suspense fallback={<EtatListe kind="loading" />}>
              <WordPreview id={shown.id} name={shown.name} />
            </Suspense>
          </div>
        )}
      </FenetreModale>
    </>
  );
}
