import { Controller, Get, Header, Inject, Injectable } from '@nestjs/common';
import { ApiOkResponse, ApiTags, type OpenAPIObject } from '@nestjs/swagger';
import { Docs } from '../../platform/access/access';
import { NoTransaction } from '../../platform/http/transaction.interceptor';
import { DOCS_POLICY, docsPage, openPart } from './docs-page';

/** The description of the routes is read from the application itself (`createApp`), once, at the first request. */
@Injectable()
export class ApiDescription {
  private known: OpenAPIObject | null = null;
  source: (() => OpenAPIObject) | null = null;

  /** Public address of the API: the documentation names no other machine. */
  static readonly API = 'https://api.legarec.fr';

  read(): OpenAPIObject {
    if (!this.source) throw new Error('No description of the API');
    return (this.known ??= openPart(this.source(), ApiDescription.API));
  }
}

/** https://api.legarec.fr/docs (26/12/2026): public, it describes the `/open` routes and no other. */
@ApiTags('docs')
@Controller('docs')
@Docs()
@NoTransaction()
export class DocsController {
  constructor(@Inject(ApiDescription) private readonly description: ApiDescription) {}

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', DOCS_POLICY)
  @ApiOkResponse({ description: 'Page de la documentation (HTML).' })
  page(): string {
    return docsPage(this.description.read(), ApiDescription.API);
  }

  @Get('openapi.json')
  @ApiOkResponse({ description: 'Description des routes ouvertes par une clé d’API (OpenAPI).' })
  json(): OpenAPIObject {
    return this.description.read();
  }
}
