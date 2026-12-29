import 'dotenv/config';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { StructuredExceptionFilter } from './common/filters/structured-exception.filter';
import { getEnv } from './config/env.config';

async function bootstrap() {
  const env = getEnv();
  const app = await NestFactory.create(AppModule);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cookieParser());

  const allowedOrigins = env.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'ngrok-skip-browser-warning'],
  });

  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'api/auth/youtube/callback', method: RequestMethod.GET }],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    })
  );

  app.useGlobalFilters(new StructuredExceptionFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('CineScript AI 2.0 API')
    .setDescription('Production-oriented AI video creation and YouTube automation API')
    .setVersion('2.0.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, doc);

  await app.listen(env.PORT);
  console.log(`CineScript AI 2.0 API listening on http://localhost:${env.PORT}/api/v1`);
  console.log(`Swagger UI available at http://localhost:${env.PORT}/docs`);
}

bootstrap().catch((err) => {
  console.error('Failed to start CineScript AI 2.0 API:', err);
  process.exit(1);
});
