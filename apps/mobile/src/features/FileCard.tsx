import { useState } from 'react';
import { pickFiles, weight, type PickedFile } from '../lib/files';
import { Button, Card, Problem, Txt } from '../ui/kit';

interface Props {
  title: string;
  description: string;
  /** What is accepted, said under the button. */
  hint: string;
  types: string[];
  maxMb: number;
  sendLabel: string;
  /** The file goes once taken; null, or why it was refused. */
  onSend: (file: PickedFile) => Promise<string | null>;
}
/** One file chosen in the phone's own window, then sent: nothing leaves before « Envoyer » is pressed. */
export function FileCard({ title, description, hint, types, maxMb, sendLabel, onSend }: Props) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const [picked] = await pickFiles(types);
    if (!picked) return;
    const heavy = picked.size > maxMb * 1_000_000;
    setFile(heavy ? null : picked);
    setProblem(heavy ? `« ${picked.name} » refusé : ${maxMb} Mo au plus.` : '');
  };
  const send = async (chosen: PickedFile) => {
    setBusy(true);
    setProblem('');
    const refused = await onSend(chosen);
    if (refused === null) setFile(null);
    else setProblem(refused);
    setBusy(false);
  };
  return (
    <Card title={title}>
      <Txt kind="small">{description}</Txt>
      <Button look="secondary" icon="folder" label={file ? 'Choisir un autre fichier' : 'Choisir le fichier'} disabled={busy} onPress={() => void pick()} />
      <Txt kind={file ? 'body' : 'small'}>{file ? `${file.name} · ${weight(file.size)}` : hint}</Txt>
      {!!problem && <Problem text={problem} />}
      <Button icon="upload" label={sendLabel} disabled={!file} busy={busy} onPress={() => file && void send(file)} />
    </Card>
  );
}
