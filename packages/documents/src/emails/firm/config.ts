/**
 * Configuration du cabinet, commune aux 22 e-mails de l'application.
 * Les relances (reminder-0 à 3) ne l'utilisent pas : elles reçoivent `cabinet.*` et `paiement.*`.
 */
export interface FirmConfig {
  /** Nom du cabinet (ex. LEGAREC). */
  firm_name: string;
  /** Sous-titre affiché sous le nom dans l'en-tête texte. */
  firm_tagline?: string | null;
  /** Adresse de l'image du logo ; si vide, l'en-tête affiche le nom en texte. */
  logo_url?: string | null;
  /** Largeur d'affichage du logo en pixels (260 par défaut). */
  logo_width?: number | null;
  /** Logo négatif, affiché à la place du logo par Outlook en mode sombre. */
  logo_dark_url?: string | null;
  firm_siren?: string | null;
  /** Téléphone affiché (ex. 01 87 88 02 98). */
  phone?: string | null;
  /** Téléphone au format international, pour les liens tel: (ex. +33187880298). */
  phone_href?: string | null;
  collection_email?: string | null;
  /** Adresse de support (créanciers et collaborateurs). */
  support_email: string;
  /** Adresse complète de l'espace débiteur. */
  portal_url: string;
  /** Adresse de l'espace débiteur telle qu'affichée. */
  portal_label: string;
  account_holder: string;
  bank_name?: string | null;
  iban: string;
  bic: string;
  cheque_payee: string;
  cheque_address: string;
  /** Durée au-delà de laquelle un échéancier exige l'accord du créancier (ex. 6 mois). */
  plan_approval_threshold: string;
}

/** Configuration d'exemple (config.example.json), utilisée par les aperçus. */
export const exampleConfig: FirmConfig = {
  firm_name: 'LEGAREC',
  firm_tagline: 'Cabinet de recouvrement',
  logo_url: 'https://media.legarec.fr/e-mails/v1/legarec-logo-en-tete.png',
  logo_width: 260,
  logo_dark_url: 'https://media.legarec.fr/e-mails/v1/legarec-logo-en-tete-negatif.png',
  firm_siren: '107 794 018',
  phone: '01 87 88 02 98',
  phone_href: '+33187880298',
  collection_email: 'recouvrement@legarec.fr',
  support_email: 'administratif@legarec.fr',
  portal_url: 'https://paiement.legarec.fr',
  portal_label: 'paiement.legarec.fr',
  account_holder: 'LEGAREC',
  bank_name: 'Banque Populaire Méditerranée',
  iban: 'FR76 1460 7000 2071 3215 1266 527',
  bic: 'CCBPFRPPMAR',
  cheque_payee: 'LEGAREC',
  cheque_address: 'LEGAREC, 42 rue Monge, 75005 Paris',
  plan_approval_threshold: '6 mois',
};
