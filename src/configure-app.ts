import { ValidationPipe, VersioningType } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { RfcExceptionFilter } from './common/filters/rfc-exception.filter';

export function configureApp(app: NestExpressApplication) {
  // behind nginx and the Cloudflare tunnel request.ip would be the proxy's address;
  // skip private hops in X-Forwarded-For so the per-IP rate limit sees the visitor
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');

  app.enableVersioning({
    type: VersioningType.URI,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
    }),
  );

  app.useGlobalFilters(new RfcExceptionFilter());
}
