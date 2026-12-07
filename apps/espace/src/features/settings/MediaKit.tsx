import { openExternal } from '@legarec/platform';
import { Bouton, Carte, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { CSSProperties } from 'react';
import css from './Settings.module.css';

// The firm's media kit (édition de novembre 2026), as media.legarec.fr serves it: from the bucket, or from the copy
// kept with Caddy (infra/media/marque). Its 12 logos, under the names of the kit, and its ZIP.
const BASE = 'https://media.legarec.fr/marque';
const KIT = `${BASE}/legarec-kit-media.zip`;
const LOGOS = [
  ['Logo horizontal', 'Usage principal : site, e-mails, documents', 'legarec-logo-horizontal'],
  ['Logo vertical', 'Formats carrés, réseaux sociaux, signalétique', 'legarec-logo-vertical'],
  ['Emblème', 'Favicon, avatar, petits formats', 'legarec-embleme'],
] as const;
const VERSIONS = [
  ['Couleur', 'couleur'],
  ['Négatif', 'negatif'],
  ['Monochrome marine', 'monochrome-marine'],
  ['Monochrome blanc', 'monochrome-blanc'],
] as const;
// The favicon and the icons that each portal serves at its root (packages/tokens/vite-icons.ts, files of
// packages/ui/src/marque): the emblem on night blue (07/12/2026).
const ICONS = [
  ['Favicon', 'ICO 16, 32, 48 et 96 px · onglets, favoris, barre d’adresse', 'favicon.ico'],
  ['Icône iPhone et iPad', 'PNG 180 × 180 px · écran d’accueil', 'apple-touch-icon.png'],
  ['Icône d’application', 'PNG 192 × 192 px · Android, application installée', 'icon-192.png'],
  ['Icône d’application, grand format', 'PNG 512 × 512 px · écran de lancement', 'icon-512.png'],
  ['Icône adaptative', 'PNG 512 × 512 px avec marge · Android, toutes formes de découpe', 'icon-maskable-512.png'],
] as const;
const iconUrl = (file: string) => new URL(`/${file}`, window.location.origin).href;
// Brand values published in the kit: content to copy, shown as they are in both themes, not styles of the app.
const COLORS = [
  ['Marine', '#002B74', 'rgb(0, 43, 116)', 'Couleur dominante : fonds, titres, logo'],
  ['Or', '#FCBE03', 'rgb(252, 190, 3)', 'Accent : filets, pastilles. Jamais pour du texte'],
  ['Ardoise', '#5D7087', 'rgb(93, 112, 135)', 'Textes secondaires, légendes'],
  ['Encre', '#16233B', 'rgb(22, 35, 59)', 'Texte courant sur fond clair'],
] as const;

export function MediaKit() {
  const toast = useToast();
  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    toast({ message: 'Copié.' });
  };
  return (
    <>
      <Carte title="Kit complet" description="Logos, avatars, visuels, guide PDF et textes de présentation · ZIP de 2,4 Mo · édition de novembre 2026">
        <div className={layout.inline}>
          <Bouton variant="secondary" label="Copier le lien du kit" onPress={() => void copy(KIT)} />
          <Bouton label="Télécharger le kit (.zip)" icon="download" onPress={() => openExternal(KIT)} />
        </div>
      </Carte>
      <Carte
        title="Logos"
        description="PNG à fond transparent. Couleur et monochrome marine sur fond clair ; négatif et monochrome blanc sur fond marine ou sombre."
      >
        <div className={layout.grid}>
          {LOGOS.map(([name, use, file]) => (
            <article key={file} className={layout.stack}>
              {/* The files of the kit, never the name written in their place: colour on a light surface, negative in dark mode. */}
              <div className={css.logo}>
                <img className={css.onLight} src={`${BASE}/${file}-couleur.png`} alt={`${name}, couleur`} />
                <img className={css.onDark} src={`${BASE}/${file}-negatif.png`} alt={`${name}, négatif`} />
              </div>
              <div className={layout.text}>
                <span className={layout.strong}>{name}</span>
                <span className={layout.hint}>{use}</span>
              </div>
              <div className={layout.inline}>
                {VERSIONS.map(([label, version]) => (
                  <Bouton
                    key={version}
                    variant="secondary"
                    size="xs"
                    icon="download"
                    label={label}
                    ariaLabel={`PNG ${label.toLowerCase()} : ${name}`}
                    onPress={() => openExternal(`${BASE}/${file}-${version}.png`)}
                  />
                ))}
                <Bouton
                  variant="ghost"
                  size="xs"
                  label="Copier l’URL"
                  ariaLabel={`Copier l’URL : ${name}`}
                  onPress={() => void copy(`${BASE}/${file}-couleur.png`)}
                />
              </div>
            </article>
          ))}
        </div>
      </Carte>
      <Carte
        title="Favicon et icônes"
        description="Emblème sur fond bleu nuit, servi par chaque portail. ICO pour les navigateurs ; PNG pour les téléphones et les applications installées."
      >
        <div className={layout.grid}>
          {ICONS.map(([name, use, file]) => (
            <article key={file} className={layout.stack}>
              <div className={css.logo}>
                <img className={css.icon} src={`/${file}`} alt={name} />
              </div>
              <div className={layout.text}>
                <span className={layout.strong}>{name}</span>
                <span className={layout.hint}>{use}</span>
              </div>
              <div className={layout.inline}>
                <Bouton
                  variant="secondary"
                  size="xs"
                  icon="download"
                  label={file.endsWith('.ico') ? 'ICO' : 'PNG'}
                  ariaLabel={`Télécharger : ${name}`}
                  onPress={() => openExternal(iconUrl(file))}
                />
                <Bouton variant="ghost" size="xs" label="Copier l’URL" ariaLabel={`Copier l’URL : ${name}`} onPress={() => void copy(iconUrl(file))} />
              </div>
            </article>
          ))}
        </div>
      </Carte>
      <Carte title="Couleurs" description="Le marine domine, l’ardoise accompagne, l’or souligne.">
        <div className={layout.grid}>
          {COLORS.map(([name, hex, rgb, use]) => (
            <div key={hex} className={layout.tightStack}>
              <div className={css.swatch} style={{ '--swatch': hex } as CSSProperties} aria-hidden />
              <span className={layout.strong}>{name}</span>
              <span className={layout.hint}>
                {hex} · {rgb}
              </span>
              <span className={layout.hint}>{use}</span>
              <Bouton variant="link" size="sm" label="Copier" ariaLabel={`Copier ${hex}`} onPress={() => void copy(hex)} />
            </div>
          ))}
        </div>
      </Carte>
    </>
  );
}
