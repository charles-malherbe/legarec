import { useDropzone } from 'react-dropzone';
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { Bouton } from './Bouton';
import css from './DepotFichiers.module.css';
import { Icone } from './Icone';
import { Information } from './Information';
import type { IconName } from './icons';
import { Statut } from './Statut';
import type { Tone } from './types';

/** Where a file stands once the page sends it: shown beside its name. */
export interface EtatFichier {
  label: string;
  tone: Tone;
  /** Sent or being sent: it can no longer be removed from the list. */
  locked?: boolean;
}

export interface DepotFichiersProps {
  label: string;
  hint?: string;
  /** How to fill the file, behind an « i » beside the label. The formats stay in `hint`. */
  info?: string;
  accept: string;
  multiple?: boolean;
  maxMb?: number;
  files: File[];
  onChange: (files: File[]) => void;
  /** The state of each file, by its position in `files`. */
  states?: (EtatFichier | undefined)[];
  /** While the files are sent: nothing is added nor removed. */
  busy?: boolean;
  /** A file dropped anywhere on the page is added too, as in a software (26/12/2026). */
  wholePage?: boolean;
}

/** « 820 Ko », « 2,4 Mo »: as the file explorer says it. */
export const tailleFichier = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000)).toLocaleString('fr-FR')} Ko`
    : `${(bytes / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;

const ICONS: Record<string, IconName> = { png: 'image', jpg: 'image', jpeg: 'image' };
const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/**
 * Drag-and-drop and file picker (react-dropzone since 19/12/2026, as the dropzone of Mantine was): a file dropped beside the zone never opens in the tab. The
 * files are only listed here: the API reads and checks them (real type, ClamAV). Each refused file says why, a file
 * already listed is not added twice, and the page may show where each file stands once sent (03/12/2026).
 */
export function DepotFichiers({ label, hint, info, accept, multiple, maxMb = 10, files, onChange, states, busy, wholePage }: DepotFichiersProps) {
  const [problems, setProblems] = useState<string[]>([]);
  const hintId = useId();
  const extensions = accept.split(',').map((item) => item.trim().toLowerCase());
  const formats = extensions.map((ext) => ext.slice(1).toUpperCase()).join(', ');
  const add = (picked: File[]) => {
    if (busy) return;
    const refused: string[] = [];
    const allowed: File[] = [];
    for (const file of picked) {
      if (!extensions.some((ext) => file.name.toLowerCase().endsWith(ext))) refused.push(`« ${file.name} » refusé : format non accepté (${formats}).`);
      else if (file.size > maxMb * 1_000_000)
        refused.push(`« ${file.name} » refusé : ${tailleFichier(file.size)}, au-delà de ${tailleFichier(maxMb * 1_000_000)}.`);
      else if (multiple && [...files, ...allowed].some((other) => sameFile(other, file))) refused.push(`« ${file.name} » est déjà dans la liste.`);
      else allowed.push(file);
    }
    setProblems(refused);
    if (allowed.length > 0) onChange(multiple ? [...files, ...allowed] : allowed.slice(0, 1));
  };
  // The extension and the size are checked in `add`, to say why a file is refused; the picker opens with the button.
  const zone = useDropzone({
    multiple,
    disabled: busy,
    noClick: true,
    noKeyboard: true,
    useFsAccessApi: false,
    preventDropOnDocument: !wholePage,
    onDrop: (accepted, rejected) => add([...accepted, ...rejected.map((item) => item.file)]),
  });
  const [over, setOver] = useState(false);
  const inZone = useEffectEvent((event: DragEvent) => !!zone.rootRef.current?.contains(event.target as Node));
  const dropped = useEffectEvent((event: DragEvent) => {
    setOver(false);
    // Over the zone, the zone receives it.
    if (!inZone(event)) add([...(event.dataTransfer?.files ?? [])]);
  });
  useEffect(() => {
    if (!wholePage) return;
    const stop = new AbortController();
    const listen = (type: 'dragover' | 'dragleave' | 'drop', act: (event: DragEvent) => void) =>
      window.addEventListener(
        type,
        (event) => {
          if (event.dataTransfer?.types.includes('Files')) act(event);
        },
        { signal: stop.signal },
      );
    listen('dragover', (event) => {
      event.preventDefault();
      setOver(!inZone(event));
    });
    // Out of the window, never from one element of the page to the next.
    listen('dragleave', (event) => void (event.relatedTarget === null && setOver(false)));
    listen('drop', (event) => {
      event.preventDefault();
      dropped(event);
    });
    return () => stop.abort();
  }, [wholePage]);
  const shown = zone.isDragReject ? 'reject' : zone.isDragAccept ? 'accept' : 'idle';
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const removable = files.filter((_file, index) => !states?.[index]?.locked);
  return (
    <div className={css.root}>
      {over && !busy && (
        <div aria-hidden className={css.page}>
          <Icone icon="upload" size={22} />
          Relâchez pour ajouter {multiple ? 'les fichiers' : 'le fichier'}
        </div>
      )}
      <div
        {...zone.getRootProps({ className: css.drop })}
        data-accept={shown === 'accept' || undefined}
        data-reject={shown === 'reject' || undefined}
        data-disabled={busy || undefined}
      >
        <input {...zone.getInputProps({ accept, 'aria-label': label, 'aria-describedby': hint ? hintId : undefined })} />
        <div className={css.inner}>
          <Icone icon={shown === 'accept' ? 'check' : shown === 'reject' ? 'alert' : 'upload'} size={22} />
          <span className={css.label}>
            {label}
            {info && <Information title={label}>{info}</Information>}
          </span>
          {shown === 'accept' && <span className={css.hint}>Relâchez pour ajouter {multiple ? 'les fichiers' : 'le fichier'}</span>}
          {hint && (
            <span id={hintId} className={css.hint}>
              {hint}
            </span>
          )}
          <Bouton
            variant="secondary"
            size="sm"
            icon="upload"
            label={multiple ? 'Choisir des fichiers' : 'Choisir un fichier'}
            disabled={busy}
            onPress={zone.open}
          />
        </div>
      </div>
      {problems.length > 0 && (
        <div role="alert" className={css.error}>
          {problems.length === 1 ? (
            problems[0]
          ) : (
            <ul>
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {files.length > 0 && (
        <>
          {multiple && (
            <div className={css.summary}>
              <span>
                {files.length} fichier{files.length > 1 ? 's' : ''} · {tailleFichier(total)}
              </span>
              {removable.length > 1 && !busy && (
                <Bouton variant="link" size="sm" label="Tout retirer" onPress={() => onChange(files.filter((_file, index) => states?.[index]?.locked))} />
              )}
            </div>
          )}
          <ul className={css.files} aria-label="Fichiers choisis">
            {files.map((file, index) => {
              const state = states?.[index];
              const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
              return (
                <li key={`${file.name}-${file.size}-${index}`}>
                  <Icone icon={ICONS[extension] ?? 'file'} size={16} />
                  <span className={css.name}>{file.name}</span>
                  <span className={css.hint}>{tailleFichier(file.size)}</span>
                  {state && <Statut label={state.label} tone={state.tone} size="sm" />}
                  {!state?.locked && !busy && (
                    <Bouton
                      variant="ghost"
                      size="xs"
                      icon="x"
                      iconOnly
                      label={`Retirer ${file.name}`}
                      onPress={() => onChange(files.filter((_item, position) => position !== index))}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
