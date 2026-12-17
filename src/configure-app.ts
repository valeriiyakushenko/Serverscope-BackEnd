import { ValidationPipe, VersioningType } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Request } from 'express';
import { RfcExceptionFilter } from './common/filters/rfc-exception.filter';

// Any site may call /v1 from a browser: access is by key or token, never by cookies.
// The open routes serve only our own site, which is on the same origin.
function corsOptions(
  req: Request,
  callback: (error: Error | null, options: CorsOptions) => void,
) {
  callback(
    null,
    /^\/v1(\/|$)/i.test(req.path)
      ? {
          origin: '*',
          exposedHeaders: [
            'X-RateLimit-Limit',
            'X-RateLimit-Remaining',
            'X-RateLimit-Reset',
            'Retry-After',
            'X-Cache',
          ],
          maxAge: 3600, // X-API-Key makes every call preflighted
        }
      : { origin: false },
  );
}

export function configureApp(app: NestExpressApplication) {
  // behind nginx and the Cloudflare tunnel request.ip would be the proxy's address;
  // skip private hops in X-Forwarded-For so the per-IP rate limit sees the visitor
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');

  app.enableCors(corsOptions);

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
