import { linkOf, readMessage, TABLE_COLUMNS_MAX, TABLE_ROWS_MAX, writeMessage, type MessageBlock, type MessageRun } from '@legarec/contracts';
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Button } from './shadcn/button';
import { Champ } from './Champ';
import { Icone } from './Icone';
import type { IconName } from './icons';
import css from './EditeurTexte.module.css';
import type { LayoutProps } from './types';

export interface EditeurTexteProps extends LayoutProps {
  label: string;
  /** Text with its marks (`messageText.ts` of the contracts): `**gras**`, `*italique*`, lines `- ` and `1. `, rows `| a | b |`, `[mots](https://…)`. */
  value: string;
  onChange: (value: string) => void;
  help?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  /** What ends the message without being typed (a signature): drawn under the text, in the same frame, and scrolled with it. */
  end?: ReactNode;
}

const runsOf = (nodes: JSONContent[] = []): MessageRun[] => {
  const runs: MessageRun[] = [];
  for (const node of nodes) {
    const text = node.type === 'hardBreak' ? '\n' : (node.text ?? '');
    if (!text) continue;
    const bold = node.marks?.some((mark) => mark.type === 'bold') ? true : undefined;
    const italic = node.marks?.some((mark) => mark.type === 'italic') ? true : undefined;
    const link = node.marks?.find((mark) => mark.type === 'link');
    const href = (link && linkOf(String(link.attrs?.href ?? ''))) ?? undefined;
    const last = runs.at(-1);
    if (last && (last.href === href || text === '\n') && (last.bold === bold || text === '\n') && (last.italic === italic || text === '\n')) last.text += text;
    else runs.push({ text, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}), ...(href ? { href } : {}) });
  }
  return runs;
};
/** What the editor holds, as the blocks of the message; a list inside a list is flattened. */
function blocksOf(doc: JSONContent): MessageBlock[] {
  const items = (list: JSONContent): MessageRun[][] =>
    (list.content ?? []).flatMap((item) =>
      (item.content ?? []).flatMap((child) => (child.type === 'paragraph' ? [runsOf(child.content)] : items(child))).filter((runs) => runs.length > 0),
    );
  return (doc.content ?? []).flatMap((node): MessageBlock[] => {
    if (node.type === 'bulletList') {
      const list = items(node);
      return list.length > 0 ? [{ bullets: list }] : [];
    }
    if (node.type === 'orderedList') {
      const list = items(node);
      return list.length > 0 ? [{ numbers: list }] : [];
    }
    if (node.type === 'table') {
      // A cell holds lines of text: one line in the message.
      const cell = (item: JSONContent) =>
        runsOf((item.content ?? []).flatMap((child, index) => [...(index > 0 ? [{ type: 'text', text: ' ' }] : []), ...(child.content ?? [])]));
      const table = (node.content ?? []).map((row) => (row.content ?? []).map(cell));
      return table.some((row) => row.some((runs) => runs.length > 0)) ? [{ table }] : [];
    }
    const runs = runsOf(node.content);
    return runs.length > 0 ? [{ paragraph: runs }] : [];
  });
}
const nodesOf = (runs: MessageRun[]): JSONContent[] =>
  runs.flatMap((run) => {
    const marks = [
      ...(run.bold ? [{ type: 'bold' }] : []),
      ...(run.italic ? [{ type: 'italic' }] : []),
      ...(run.href ? [{ type: 'link', attrs: { href: run.href } }] : []),
    ];
    return run.text
      .split('\n')
      .flatMap((part, index): JSONContent[] => [
        ...(index > 0 ? [{ type: 'hardBreak' }] : []),
        ...(part ? [{ type: 'text', text: part, ...(marks.length > 0 ? { marks } : {}) }] : []),
      ]);
  });
const docOf = (text: string): JSONContent => {
  const blocks = readMessage(text);
  const item = (runs: MessageRun[]) => ({ type: 'listItem', content: [{ type: 'paragraph', content: nodesOf(runs) }] });
  return {
    type: 'doc',
    content:
      blocks.length === 0
        ? [{ type: 'paragraph' }]
        : blocks.map((block) =>
            'paragraph' in block
              ? { type: 'paragraph', content: nodesOf(block.paragraph) }
              : 'table' in block
                ? {
                    type: 'table',
                    content: block.table.map((row, index) => ({
                      type: 'tableRow',
                      content: row.map((runs) => ({
                        type: index === 0 ? 'tableHeader' : 'tableCell',
                        content: [{ type: 'paragraph', content: nodesOf(runs) }],
                      })),
                    })),
                  }
                : 'bullets' in block
                  ? { type: 'bulletList', content: block.bullets.map(item) }
                  : { type: 'orderedList', content: block.numbers.map(item) },
          ),
  };
};

/** The buttons of the toolbar, in two groups: the marks, then the lists. */
const CONTROLS: { label: string; icon: IconName; active: string; run: (editor: Editor) => void }[][] = [
  [
    { label: 'Gras', icon: 'bold', active: 'bold', run: (editor) => editor.chain().focus().toggleBold().run() },
    { label: 'Italique', icon: 'italic', active: 'italic', run: (editor) => editor.chain().focus().toggleItalic().run() },
  ],
  [
    { label: 'Liste à puces', icon: 'list', active: 'bulletList', run: (editor) => editor.chain().focus().toggleBulletList().run() },
    { label: 'Liste numérotée', icon: 'list-numbers', active: 'orderedList', run: (editor) => editor.chain().focus().toggleOrderedList().run() },
  ],
  [
    {
      label: 'Tableau',
      icon: 'table',
      active: 'table',
      // Pressed inside a table: nothing is put in it twice.
      run: (editor) => !editor.isActive('table') && editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ],
];

/** The link the cursor is in or the words selected: what the form of a link starts from. */
interface LinkDraft {
  words: string;
  /** As selected: left unchanged, the words keep their bold and their lines. */
  selected: string;
  href: string;
  existing: boolean;
  tried: boolean;
}

/** The rows and columns of the table the cursor is in. */
const sizeOf = (editor: Editor) => {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'table') return { rows: node.childCount, columns: node.firstChild?.childCount ?? 0 };
  }
  return { rows: 0, columns: 0 };
};
/** Shown under the toolbar while the cursor is in a table (22/12/2026). */
const TABLE_CONTROLS: { label: string; full?: (size: { rows: number; columns: number }) => boolean; run: (editor: Editor) => void }[] = [
  { label: 'Ajouter une ligne', full: (size) => size.rows >= TABLE_ROWS_MAX, run: (editor) => editor.chain().focus().addRowAfter().run() },
  { label: 'Ajouter une colonne', full: (size) => size.columns >= TABLE_COLUMNS_MAX, run: (editor) => editor.chain().focus().addColumnAfter().run() },
  { label: 'Supprimer la ligne', full: (size) => size.rows <= 1, run: (editor) => editor.chain().focus().deleteRow().run() },
  { label: 'Supprimer la colonne', full: (size) => size.columns <= 1, run: (editor) => editor.chain().focus().deleteColumn().run() },
  { label: 'Supprimer le tableau', run: (editor) => editor.chain().focus().deleteTable().run() },
];

/**
 * Text of a message with a few marks: bold, italic, bullets, numbered items (Tiptap, its toolbar our own since 19/12/2026). It gives
 * and takes text with marks, never HTML: the API reads it and the template of the e-mail escapes every word
 * (DECISIONS.md, 28/11/2026). Ctrl+B and Ctrl+I as in a word processor; « - » or « 1. » at the start of a line opens a list.
 */
export function EditeurTexte({ label, value, onChange, help, error, required, disabled, end, layout }: EditeurTexteProps) {
  const id = useId();
  const written = useRef(value);
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        // An address typed whole becomes a link; a figure or « facture.pdf » does not.
        link: {
          openOnClick: false,
          defaultProtocol: 'https',
          shouldAutoLink: (url) => /^https?:\/\//iu.test(url) && linkOf(url) !== null,
          isAllowedUri: (url) => linkOf(url) !== null,
        },
      }),
      // In a frame that scrolls: on a phone, an amount is never cut in two.
      Table.configure({ resizable: false, renderWrapper: true }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: docOf(value),
    editorProps: {
      attributes: {
        id,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': `${id}-label`,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(required ? { 'aria-required': 'true' } : {}),
        ...(error ? { 'aria-invalid': 'true' } : {}),
        class: css.content ?? '',
      },
    },
    onUpdate: ({ editor: current }) => {
      const next = writeMessage(blocksOf(current.getJSON()));
      written.current = next;
      onChange(next);
    },
  });
  // A text put from outside (a template inserted, « Annuler »): the editor takes it.
  useEffect(() => {
    if (!editor || value === written.current) return;
    written.current = value;
    editor.commands.setContent(docOf(value), { emitUpdate: false });
  }, [editor, value]);
  useEffect(() => editor?.setEditable(!disabled), [editor, disabled]);

  const [link, setLink] = useState<LinkDraft | null>(null);
  const linkOpen = link !== null;
  // The form opens below the button: bring the keyboard to it.
  useEffect(() => {
    if (linkOpen) document.getElementById(`${id}-href`)?.focus();
  }, [linkOpen, id]);
  const openLink = () => {
    if (!editor) return;
    if (link) return closeLink();
    const existing = editor.isActive('link');
    // The whole link, wherever the cursor is in it.
    if (existing) editor.commands.extendMarkRange('link');
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to, ' ', ' ');
    const href = existing ? String(editor.getAttributes('link').href ?? '') : (/^(?:https?:|www\.)/iu.test(selected.trim()) && linkOf(selected)) || '';
    setLink({ words: selected, selected, href: href.replace(/^mailto:/iu, ''), existing, tried: false });
  };
  const closeLink = () => {
    setLink(null);
    editor?.commands.focus();
  };
  const putLink = () => {
    if (!editor || !link) return;
    const href = linkOf(link.href);
    if (!href) return setLink({ ...link, tried: true });
    const words = link.words.trim() || link.href.trim();
    if (link.selected.trim() && words === link.selected.trim()) editor.chain().focus().setLink({ href }).run();
    else {
      const marks = (['bold', 'italic'] as const).filter((mark) => editor.isActive(mark)).map((type) => ({ type }));
      editor
        .chain()
        .focus()
        .insertContent({ type: 'text', text: words, marks: [...marks, { type: 'link', attrs: { href } }] })
        .run();
    }
    setLink(null);
  };

  return (
    <div className={css.root} style={layout}>
      <span id={`${id}-label`} className={css.label} onClick={() => editor?.commands.focus()}>
        {label}
        {required && (
          <span aria-hidden className={css.required}>
            {' '}
            *
          </span>
        )}
      </span>
      <div className={css.editor} data-invalid={error ? true : undefined} data-disabled={disabled || undefined}>
        {/* The icons of the catalogue (Tabler only, 18/12/2026). */}
        <div role="toolbar" aria-label={`Mise en forme : ${label}`} className={css.toolbar}>
          {CONTROLS.map((group) => (
            <div key={group[0]!.label} className={css.group}>
              {group.map((control) => {
                const active = editor?.isActive(control.active) ?? false;
                return (
                  <Button
                    variant="bare"
                    key={control.label}
                    className={css.control}
                    aria-label={control.label}
                    title={control.label}
                    aria-pressed={active}
                    data-active={active || undefined}
                    disabled={disabled}
                    // The selection stays in the text.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => editor && control.run(editor)}
                  >
                    <Icone icon={control.icon} size={16} />
                  </Button>
                );
              })}
            </div>
          ))}
          <div className={css.group}>
            <Button
              variant="bare"

              className={css.control}
              aria-label="Lien"
              title="Lien"
              aria-pressed={editor?.isActive('link') ?? false}
              aria-expanded={!!link}
              data-active={editor?.isActive('link') || undefined}
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={openLink}
            >
              <Icone icon="link" size={16} />
            </Button>
          </div>
        </div>
        {link && !disabled && (
          // Not a form: the editor is most often inside one already.
          <div
            role="group"
            aria-label={`Lien : ${label}`}
            className={css.link}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              // A button keeps its own Enter; Escape closes this, not the window around it.
              if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'Enter') putLink();
              else closeLink();
            }}
          >
            <Champ
              label="Adresse du lien"
              value={link.href}
              onChange={(href) => setLink({ ...link, href, tried: false })}
              placeholder="https://www.exemple.fr"
              inputMode="url"
              autocomplete="off"
              spellCheck={false}
              fieldId={`${id}-href`}
              error={link.tried ? 'Indiquez une adresse complète, par exemple https://www.exemple.fr ou contact@exemple.fr' : undefined}
            />
            <Champ label="Texte affiché" value={link.words} onChange={(words) => setLink({ ...link, words })} placeholder="L’adresse, si vide" />
            <div className={css.linkActions}>
              {link.existing && (
                <Bouton
                  label="Retirer le lien"
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
                    setLink(null);
                  }}
                />
              )}
              <Bouton label="Annuler" variant="secondary" size="sm" onPress={closeLink} />
              <Bouton label={link.existing ? 'Modifier le lien' : 'Insérer le lien'} size="sm" onPress={putLink} />
            </div>
          </div>
        )}
        {editor && !disabled && editor.isActive('table') && (
          <div role="toolbar" aria-label={`Tableau : ${label}`} className={css.toolbar}>
            {TABLE_CONTROLS.map((control) => (
              <Button
                variant="bare"
                key={control.label}
                className={`${css.control} ${css.words}`}
                disabled={control.full?.(sizeOf(editor))}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => control.run(editor)}
              >
                {control.label}
              </Button>
            ))}
          </div>
        )}
        {end ? (
          <div
            className={css.page}
            // A click beside the text writes at its end, as on a sheet.
            onMouseDown={(event) => {
              if (!editor || editor.view.dom.contains(event.target as Node)) return;
              event.preventDefault();
              editor.commands.focus('end');
            }}
          >
            <EditorContent editor={editor} className={css.area} />
            <div className={css.end}>{end}</div>
          </div>
        ) : (
          <EditorContent editor={editor} className={css.area} />
        )}
      </div>
      {help && !error && (
        <span id={`${id}-help`} className={css.help}>
          {help}
        </span>
      )}
      {error && (
        <span id={`${id}-err`} role="alert" className={css.error}>
          <Icone icon="alert" size={14} />
          {error}
        </span>
      )}
    </div>
  );
}
