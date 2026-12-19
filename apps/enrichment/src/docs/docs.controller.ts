import { Controller, Get } from '@nestjs/common';
import { openapi } from './openapi';

/** The contract, behind a key like everything else, and only where `ENRICHMENT_DOCS` asks for it: elsewhere the route does not exist. */
@Controller('v1')
export class DocsController {
  @Get('openapi.json')
  contract() {
    return openapi();
  }
}
