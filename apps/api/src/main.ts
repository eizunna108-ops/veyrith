import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { SESSION_COOKIE_NAME } from './auth/auth.types.js';
import { getEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.enableCors({
    origin: env.WEB_URL,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.setGlobalPrefix('api/v1');

  const config = new DocumentBuilder()
    .setTitle('Veyrith API')
    .setDescription('Universal Onchain Reputation Passport API')
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth(SESSION_COOKIE_NAME)
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'api-key')
    .build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, documentFactory);

  await app.listen(env.API_PORT);
  console.log(`Veyrith API listening on http://localhost:${env.API_PORT}/api/v1`);
}

void bootstrap();
