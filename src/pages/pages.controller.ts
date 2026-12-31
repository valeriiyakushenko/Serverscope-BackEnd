import { Controller, Get, Header, Param, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
import { Page, PagesService } from './pages.service';

// The pages of the website with their text, for the nginx of the website: it passes the addresses of pages here and
// opens its own index.html when the answer is 429 or 5xx
@ApiExcludeController()
@UseGuards(RateLimitGuard)
@Controller('pages')
export class PagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Get()
  async home(@Res() response: Response): Promise<void> {
    send(response, await this.pagesService.home());
  }

  @Get('games')
  async games(@Res() response: Response): Promise<void> {
    send(response, await this.pagesService.games());
  }

  @Get('games/:appid')
  async game(
    @Param('appid') appid: string,
    @Res() response: Response,
  ): Promise<void> {
    send(response, await this.pagesService.game(appid));
  }

  @Get('servers/:id')
  async server(
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    send(response, await this.pagesService.server(id));
  }

  @Get('sitemap.xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  sitemap(): Promise<string> {
    return this.pagesService.sitemap();
  }
}

// no-cache as index.html has: the page names the files of the current release
function send(response: Response, { status, html }: Page): void {
  response.status(status).type('html').set('Cache-Control', 'no-cache');
  response.send(html);
}
