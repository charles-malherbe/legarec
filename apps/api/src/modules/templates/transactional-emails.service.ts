import { TRANSACTIONAL_EMAILS, type EmailConfig, type TransactionalEmail } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { emailConfigOf } from '../../emails/config';
import { renderDemonstration } from '../../emails/demonstration';
import { EmailRenderer, type RenderedEmail } from '../../emails/renderer';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { SettingValues } from '../settings/values';

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): the e-mails Legarec sends on its own, read only, each
 * rendered by the kit as it leaves, with the demonstration (`emails/demonstration.ts`) and the values of the firm, never
 * the data of a case. Nothing is written, nothing leaves.
 */
@Injectable()
export class TransactionalEmailsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(EmailRenderer) private readonly renderer: EmailRenderer,
  ) {}

  async list(): Promise<{ items: TransactionalEmail[] }> {
    const firm = await this.firm();
    return { items: TRANSACTIONAL_EMAILS.map((item) => ({ ...item, subject: renderDemonstration(this.renderer, item.id, firm, this.config).subject })) };
  }

  /** A reminder (`reminder-1` to `reminder-3`) is a template of « Recouvrement »: unknown here, as any other name. */
  async preview(id: string): Promise<RenderedEmail> {
    const item = TRANSACTIONAL_EMAILS.find((entry) => entry.id === id);
    if (!item) throw notFound();
    return renderDemonstration(this.renderer, item.id, await this.firm(), this.config);
  }

  /** As the e-mails leave: a value the firm has not typed stays between brackets; one that cannot be read stops them all. */
  private async firm(): Promise<EmailConfig> {
    const values = await SettingValues.read(this.database.tx);
    try {
      return emailConfigOf(values, this.config);
    } catch {
      throw conflict('FIRM_INCOMPLETE');
    }
  }
}
