import { useState } from 'react';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { Champ, type ChampProps } from './Champ';
import css from './PageConnexion.module.css';

/** A password, which the person may show while typing it. */
export function ChampMotDePasse(props: Omit<ChampProps, 'type' | 'action' | 'spellCheck' | 'capsLockWarning'>) {
  const [visible, setVisible] = useState(false);
  return (
    <Champ
      {...props}
      type={visible ? 'text' : 'password'}
      spellCheck={false}
      capsLockWarning
      action={
        <Bouton
          variant="ghost"
          size="sm"
          label={visible ? 'Masquer' : 'Afficher'}
          ariaLabel={`${visible ? 'Masquer' : 'Afficher'} : ${props.label}`}
          onPress={() => setVisible(!visible)}
        />
      }
    />
  );
}

/** What a new password must follow, ticked as it is typed. */
export function ReglesMotDePasse({ rules }: { rules: [label: string, kept: boolean][] }) {
  return (
    <ul aria-label="Règles du mot de passe" className={css.rules}>
      {rules.map(([label, ok]) => (
        <li key={label} data-ok={ok || undefined}>
          <span aria-hidden className={css.mark}>
            <Icone icon={ok ? 'check' : 'minus'} size={12} />
          </span>
          {label}
          <span hidden>{ok ? ' : respectée' : ''}</span>
        </li>
      ))}
    </ul>
  );
}
