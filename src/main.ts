import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  DocumentBuilder,
  SwaggerCustomOptions,
  SwaggerModule,
} from '@nestjs/swagger';
import { Request } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  const config = new DocumentBuilder()
    .setTitle('Serverscope API')
    .setDescription(
      'Backend API for Serverscope — Steam game server tracking service',
    )
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', name: 'X-API-Key', in: 'header' }, 'X-API-Key')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  // behind the site's nginx the API lives under /api (nginx sends X-Forwarded-Prefix),
  // so "Try it out" must send requests there; a direct request keeps the root
  const swaggerOptions: SwaggerCustomOptions = {
    patchDocumentOnRequest: (req, _res, doc) => {
      const prefix = (req as Request).headers['x-forwarded-prefix'];
      return typeof prefix === 'string' && /^\/[\w-]+$/.test(prefix)
        ? { ...doc, servers: [{ url: prefix }] }
        : doc;
    },
  };
  SwaggerModule.setup('api/docs', app, document, swaggerOptions);
  SwaggerModule.setup('v1/docs', app, document, swaggerOptions);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
  console.log(`Swagger docs: http://localhost:${port}/api/docs`);
}

void bootstrap();
