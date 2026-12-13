import { transactionalEmailPreview, transactionalEmailsData } from '@legarec/contracts';
import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AnyStaff } from '../../platform/access/access';
import { TransactionalEmailsService } from './transactional-emails.service';

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): read by the team, as the templates; written by nobody
 * (the kit is copied without rewriting). The demonstration only: neither a case nor a person, no access code.
 */
@ApiTags('templates')
@Controller('staff/transactional-emails')
export class TransactionalEmailsController {
  constructor(@Inject(TransactionalEmailsService) private readonly emails: TransactionalEmailsService) {}

  @Get()
  @AnyStaff()
  @ApiOkResponse({ standardSchema: transactionalEmailsData })
  list() {
    return this.emails.list();
  }

  /** The e-mail as it leaves (subject and HTML), shown by the screen in a sandboxed frame. */
  @Get(':id/preview')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: transactionalEmailPreview })
  preview(@Param('id') id: string) {
    return this.emails.preview(id);
  }
}
