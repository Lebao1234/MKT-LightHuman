import swaggerUi from 'swagger-ui-express';
import type { Express, Request, Response } from 'express';
import apiRoute from '../../routes/api';
import authRoute from '../../routes/authRoute';
import { API_SECTIONS } from './routes';
import { RESPONSE_SCHEMAS, buildPaths, buildTags, findUndocumentedRoutes } from './openapi';

/* ==========================================================================
   SWAGGER — tài liệu API tại /api-docs (UI) và /api-docs.json (OpenAPI).
     index.ts   : thông tin chung + gắn Swagger UI (file này)
     routes.ts  : DANH MỤC API — nơi thêm / sửa mô tả route
     openapi.ts : bộ chuyển danh mục sang OpenAPI + schema phản hồi dùng chung
   ========================================================================== */

export const swaggerSpec = {
  openapi: '3.1.0',
  info: {
    title: 'LightHuman API',
    version: '1.0.0',
    description:
      'Hệ thống nội bộ cho đội Truyền thông — kênh, chiến dịch, bài đăng, số liệu, công việc/lịch, ghi chú, kho tài nguyên, thông báo.\n\n' +
      'Đăng nhập qua `POST /auth/login`, lấy `token` rồi bấm **Authorize** để dán vào `bearerAuth`.',
  },
  servers: [
    { url: '/api', description: 'Cùng máy chủ đang mở trang này' },
    { url: 'http://localhost:5000/api', description: 'Local' },
  ],
  security: [{ bearerAuth: [] }],
  tags: buildTags(API_SECTIONS),
  paths: buildPaths(API_SECTIONS),
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token JWT (15 phút), header `Authorization: Bearer <token>`.',
      },
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'lh_rt',
        description: 'Refresh token (cookie httpOnly, path /api/auth). Dùng cho /auth/refresh và /auth/logout.',
      },
      csrfHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Requested-With',
        description: 'Chống CSRF cho /auth/refresh và /auth/logout. Giá trị: `XMLHttpRequest`.',
      },
    },
    schemas: RESPONSE_SCHEMAS,
  },
};

export function setupSwagger(app: Express): void {
  if (process.env.NODE_ENV !== 'production') {
    const missing = findUndocumentedRoutes(API_SECTIONS, [
      { prefix: '', router: apiRoute },
      { prefix: '/auth', router: authRoute },
    ]);
    if (missing.length > 0) {
      console.warn(`Swagger: ${missing.length} route chưa khai báo trong config/swagger/routes.ts:\n  ${missing.join('\n  ')}`);
    }
  }

  app.get('/api-docs.json', (_req: Request, res: Response) => {
    res.json(swaggerSpec);
  });

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: `
      .swagger-ui .topbar { display: none; }
      .swagger-ui .info .title { color: #2563eb; }
    `,
    customSiteTitle: 'LightHuman API Documentation',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
    },
  }));
}
