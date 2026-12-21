import { z } from 'zod';

/**
 * « État des services » of the help page (13/12/2026): what every member of the team may know of each service the
 * application relies on, read from what the database and the worker already know. Nothing is asked of a provider to
 * answer it, and nothing in it is secret: a state and a reason from closed lists, never a value of a setting, a key, an
 * address nor what a provider answered.
 */
export const SERVICE_STATUS_IDS = ['APP', 'EMAILS', 'MAILBOXES', 'SMS', 'TELEPHONY', 'LETTERS', 'AI', 'ANTIVIRUS'] as const;
export const serviceStatusId = z.enum(SERVICE_STATUS_IDS);
export type ServiceStatusId = z.infer<typeof serviceStatusId>;
/** The names of the card, in its order: the five of the mockup first. */
export const SERVICE_STATUS_LABELS: Record<ServiceStatusId, string> = {
  APP: 'Application',
  EMAILS: 'E-mails automatiques (Resend)',
  MAILBOXES: 'Messagerie (OVH)',
  SMS: 'Envoi des SMS (SMS Partner)',
  TELEPHONY: 'Téléphonie 3CX',
  LETTERS: 'Courriers et LRAR (MySendingBox)',
  AI: 'Assistant IA',
  ANTIVIRUS: 'Antivirus (ClamAV)',
};

/**
 * OPERATIONAL: it works for real, and nothing says otherwise. SIMULATED: nothing reaches the provider (test server, or a
 * mode other than « Production »). NOT_CONFIGURED: « Production » without what it needs. INCIDENT: what the last hour (or
 * day) recorded says it fails. OFF: turned off, or nothing more until next month.
 */
export const serviceState = z.enum(['OPERATIONAL', 'SIMULATED', 'NOT_CONFIGURED', 'INCIDENT', 'OFF']);
export type ServiceState = z.infer<typeof serviceState>;
export const SERVICE_STATE_LABELS: Record<ServiceState, string> = {
  OPERATIONAL: 'En service',
  SIMULATED: 'Simulé',
  NOT_CONFIGURED: 'Non configuré',
  INCIDENT: 'Incident',
  OFF: 'Coupé',
};

/** Why a service is not simply in service: a constant sentence, chosen by the API. */
export const serviceStateReason = z.enum([
  'TEST_SERVER',
  'NOT_IN_PRODUCTION',
  'DIRECTOR_CHOICE',
  'SIMULATED_ANSWERS',
  'NO_KEY',
  'NO_ADDRESS',
  'NO_API_LICENCE',
  'SETTINGS_INCOMPLETE',
  'TASKS_WAITING',
  'KEY_REFUSED',
  'PROVIDER_BUSY',
  'PROVIDER_FAILING',
  'MAILBOX_FAILED',
  'MAILBOX_NOT_READ',
  'TELEPHONY_SILENT',
  'FILES_WAITING',
  'ANTIVIRUS_SILENT',
  'TURNED_OFF',
  'MONTH_LIMIT',
]);
export type ServiceStateReason = z.infer<typeof serviceStateReason>;
export const SERVICE_STATE_REASONS: Record<ServiceStateReason, string> = {
  TEST_SERVER: 'Serveur de test',
  NOT_IN_PRODUCTION: 'Pas en production : rien ne part vraiment',
  DIRECTOR_CHOICE: 'Production non choisie par le Directeur : rien ne part vraiment',
  SIMULATED_ANSWERS: 'Réponses simulées : aucun fournisseur n’est appelé',
  NO_KEY: 'Clé du prestataire absente',
  NO_ADDRESS: 'Adresse du standard absente',
  NO_API_LICENCE: 'Licence 4 postes, sans clé d’API : les appels partent de l’application 3CX, Legarec ne les suit pas',
  SETTINGS_INCOMPLETE: 'Réglages incomplets',
  TASKS_WAITING: 'Tâches en attente depuis plus de 5 minutes',
  KEY_REFUSED: 'Clé refusée par le prestataire dans l’heure',
  PROVIDER_BUSY: 'Prestataire saturé dans l’heure',
  PROVIDER_FAILING: 'Dernières demandes en échec dans l’heure',
  MAILBOX_FAILED: 'Une boîte e-mail est en erreur',
  MAILBOX_NOT_READ: 'Une boîte e-mail n’est plus relevée depuis 30 minutes',
  TELEPHONY_SILENT: '3CX ne répond plus depuis 2 minutes',
  FILES_WAITING: 'Fichiers reçus en attente d’analyse depuis 15 minutes',
  ANTIVIRUS_SILENT: 'Antivirus sans réponse dans les dernières 24 heures',
  TURNED_OFF: 'Coupé dans Paramètres techniques',
  MONTH_LIMIT: 'Limite du mois atteinte : reprise le mois prochain',
};

export const serviceStatus = z.object({ id: serviceStatusId, state: serviceState, reason: serviceStateReason.nullable() });
export type ServiceStatus = z.infer<typeof serviceStatus>;
/** `GET /staff/services-status`, for any member of the team. */
export const servicesStatus = z.object({
  /** When the API read it: « Vérifié à 17:42 ». */
  checkedAt: z.iso.datetime({ offset: true }),
  /** Each service once, in the order of the card. */
  services: z.array(serviceStatus).max(SERVICE_STATUS_IDS.length),
});
export type ServicesStatus = z.infer<typeof servicesStatus>;
