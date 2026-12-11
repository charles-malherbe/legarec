import { createPdfJsAdapter, DocViewer, DocViewerAdapterProvider, type DocViewerLabelsInput } from 'mantine-doc-viewer';
import 'mantine-doc-viewer/styles.layer.css';
// The « legacy » build: the other one calls functions that only the newest browsers have.
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { useMemo } from 'react';
import css from './VisionneuseDocument.module.css';

const LABELS: DocViewerLabelsInput = {
  documentLabel: 'Document',
  toolbarLabel: 'Barre d’outils du document',
  imageLabel: 'Image',
  downloadLabel: 'Télécharger',
  downloadFileLabel: 'Télécharger le fichier',
  printLabel: 'Imprimer',
  enterFullscreenLabel: 'Plein écran',
  exitFullscreenLabel: 'Quitter le plein écran',
  loadingLabel: 'Chargement de l’aperçu…',
  zoomInLabel: 'Agrandir',
  zoomOutLabel: 'Réduire',
  resetZoomLabel: 'Revenir à 100 %',
  zoomLevelLabel: (percent) => `Zoom ${percent}`,
  fitToWidthLabel: 'Toute la largeur',
  fitToViewLabel: 'Page entière',
  rotateLabel: 'Tourner',
  pageThumbnailsLabel: 'Miniatures des pages',
  showThumbnailsLabel: 'Afficher les miniatures',
  hideThumbnailsLabel: 'Masquer les miniatures',
  thumbnailsPositionLabel: 'Place des miniatures',
  leftLabel: 'À gauche',
  rightLabel: 'À droite',
  topLabel: 'En haut',
  bottomLabel: 'En bas',
  pagesLabel: 'Pages',
  passwordRequiredLabel: 'Ce PDF est protégé par un mot de passe',
  passwordIncorrectLabel: 'Mot de passe incorrect',
  passwordLabel: 'Mot de passe du fichier',
  unlockLabel: 'Ouvrir',
  previousPageLabel: 'Page précédente du document',
  nextPageLabel: 'Page suivante du document',
  pageOfLabel: (page, total) => `Page ${page} sur ${total}`,
  pageHasNoTextLabel: 'Aucun texte sur cette page : elle est une image',
  thumbnailLabel: (page) => `Page ${page}`,
  linkToPageLabel: (page) => `Aller à la page ${page}`,
  searchLabel: 'Rechercher dans le document',
  searchDocumentLabel: 'Rechercher dans le document',
  searchingLabel: 'Recherche…',
  noMatchesLabel: 'Aucun résultat',
  matchOfLabel: (match, total) => `${match} sur ${total}`,
  matchOnPageLabel: (match, total, page) => `Résultat ${match} sur ${total}, page ${page}`,
  previousMatchLabel: 'Résultat précédent',
  nextMatchLabel: 'Résultat suivant',
  closeSearchLabel: 'Fermer la recherche',
  matchCaseLabel: 'Respecter les majuscules',
  wholeWordsLabel: 'Mots entiers',
  matchAccentsLabel: 'Respecter les accents',
  opensInNewTabLabel: '(nouvel onglet)',
  pdfNotConfiguredLabel: 'Ce PDF ne s’affiche pas ici : téléchargez-le.',
  pdfWorkerMissingLabel: 'Ce PDF ne s’affiche pas ici : téléchargez-le.',
  pdfErrorLabel: 'Ce PDF n’a pas pu être ouvert : téléchargez-le.',
  imageErrorLabel: 'Cette image n’a pas pu être affichée : téléchargez-la.',
  unsupportedLabel: 'Ce fichier ne s’affiche pas ici : téléchargez-le.',
};

/** What each kind of file offers; « Imprimer » and « Télécharger » would need an address of the file. */
const CONTROLS = {
  title: false,
  layout: false,
  outline: false,
  info: false,
  presentation: false,
  print: false,
  download: false,
} as const;

/** Nothing else is fetched: no WebAssembly, font, CMap or colour profile from an address (the policy of the site refuses them). */
const CLOSED = { useWasm: false, useWorkerFetch: false, enableXfa: false };

/** A link of a file received from outside goes nowhere. */
const stay = (_url: string, event: { preventDefault: () => void }) => event.preventDefault();

export interface VisionneuseMoteurProps {
  bytes?: Uint8Array;
  url?: string;
  name: string;
  onError?: () => void;
}

export default function VisionneuseMoteur({ bytes, url, name, onError }: VisionneuseMoteurProps) {
  const pdf = useMemo(
    () =>
      createPdfJsAdapter(() => import('pdfjs-dist/legacy/build/pdf.mjs'), {
        workerSrc: worker,
        // pdf.js keeps the bytes it is given: a copy each time. Given them, it never reads `src`.
        options: () => ({ ...CLOSED, data: bytes?.slice() }),
      }),
    [bytes],
  );
  return (
    <DocViewerAdapterProvider pdf={pdf}>
      <DocViewer
        key={url ? 'image' : 'pdf'}
        className={css.viewer}
        classNames={{ toolbar: css.toolbar, controls: css.controls }}
        src={url ?? 'document.pdf'}
        type={url ? 'image' : 'pdf'}
        fileName={name}
        locale="fr-FR"
        labels={LABELS}
        size="sm"
        toolbarControls={CONTROLS}
        pagesProps={{ onLinkClick: stay }}
        onDocumentError={onError}
      />
    </DocViewerAdapterProvider>
  );
}
