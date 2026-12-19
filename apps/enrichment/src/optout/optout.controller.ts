import { Body, Controller, Delete, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { AdminOnly, keyOf, type KeyedRequest } from '../auth/guard';
import { invalid, notFound } from '../http/errors';
import { OptOutList } from './optout';

/** In the body, never in the URL: an e-mail must not reach an access log. */
export const optOutBody = z.object({
  type: z.enum(['email', 'domain', 'siren']),
  value: z.string().trim().min(1).max(320),
});
type OptOutBody = z.infer<typeof optOutBody>;

@Controller('v1/optout')
export class OptOutController {
  constructor(@Inject(OptOutList) private readonly list: OptOutList) {}

  /** Any key may add. The answer is the same whether it was already there or not. */
  @Post()
  @HttpCode(204)
  add(@Body({ schema: optOutBody }) body: OptOutBody, @Req() request: KeyedRequest): void {
    if (!this.list.add(body.type, body.value, keyOf(request).id)) throw invalid({ fields: ['value'] });
  }

  /** Only an admin key removes: a removal makes someone reachable again. */
  @Delete()
  @AdminOnly()
  @HttpCode(204)
  remove(@Body({ schema: optOutBody }) body: OptOutBody): void {
    const removed = this.list.remove(body.type, body.value);
    if (removed === null) throw invalid({ fields: ['value'] });
    if (!removed) throw notFound();
  }
}
