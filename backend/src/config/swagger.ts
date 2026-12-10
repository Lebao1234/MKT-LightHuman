import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { Express, Request, Response } from 'express';
import apiRoute from '../routes/api';
import { apiComponentSchemas, buildApiPaths, findUndocumentedRoutes } from './swaggerPaths';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.1.0',
    info: {
      title: 'LightHuman API',
      version: '1.0.0',
      description: 'Hệ thống nội bộ cho đội Truyền thông — quản lý kênh, chiến dịch, bài đăng, số liệu, công việc/lịch, ghi chú, kho tài nguyên, thông báo realtime.',
      contact: {
        name: 'LightHuman Team',
        email: 'support@lighthuman.internal',
      },
    },
    servers: [
      {
        url: '/api',
        description: 'API Base Path (mounted at /api)',
      },
      {
        url: 'http://localhost:5000/api',
        description: 'Local Development Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Access token JWT (15 phút). Gửi trong header: Authorization: Bearer <token>',
        },
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'lh_rt',
          description: 'Refresh token httpOnly cookie (path: /api/auth). Dùng cho /auth/refresh và /auth/logout',
        },
        csrfHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Requested-With',
          description: 'Header chống CSRF bắt buộc cho /auth/refresh và /auth/logout. Giá trị: "XMLHttpRequest"',
        },
      },
      schemas: {
        // Common
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Mô tả lỗi' },
          },
        },
        Success: {
          type: 'object',
          properties: {
            message: { type: 'string', example: 'Thành công' },
          },
        },
        Pagination: {
          type: 'object',
          properties: {
            page: { type: 'integer', minimum: 1, default: 1 },
            limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            total: { type: 'integer' },
            totalPages: { type: 'integer' },
          },
        },
        // User
        UserRole: {
          type: 'string',
          enum: ['admin', 'leader', 'user'],
        },
        UserStatus: {
          type: 'string',
          enum: ['pending', 'approved', 'rejected'],
        },
        Permission: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            code: { type: 'string' },
            name: { type: 'string' },
            group: { type: 'string' },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            email: { type: 'string', format: 'email' },
            name: { type: 'string' },
            role: { $ref: '#/components/schemas/UserRole' },
            status: { $ref: '#/components/schemas/UserStatus' },
            avatarUrl: { type: 'string', nullable: true },
            permissions: { type: 'array', items: { type: 'string' } },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        CreateUserRequest: {
          type: 'object',
          required: ['email', 'name', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            name: { type: 'string', minLength: 1, maxLength: 100 },
            password: { type: 'string', minLength: 8, maxLength: 100 },
            role: { $ref: '#/components/schemas/UserRole' },
          },
        },
        UpdateUserRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            avatarUrl: { type: 'string', nullable: true },
          },
        },
        ChangeRoleRequest: {
          type: 'object',
          required: ['role'],
          properties: {
            role: { $ref: '#/components/schemas/UserRole' },
          },
        },
        ResetPasswordRequest: {
          type: 'object',
          required: ['password'],
          properties: {
            password: { type: 'string', minLength: 8, maxLength: 100 },
          },
        },
        UpdatePermissionsRequest: {
          type: 'object',
          required: ['permissions'],
          properties: {
            permissions: { type: 'array', items: { type: 'string' } },
          },
        },
        // Auth
        LoginRequest: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string' },
          },
        },
        RegisterRequest: {
          type: 'object',
          required: ['email', 'name', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            name: { type: 'string', minLength: 1, maxLength: 100 },
            password: { type: 'string', minLength: 8, maxLength: 100 },
          },
        },
        AuthResponse: {
          type: 'object',
          properties: {
            user: { $ref: '#/components/schemas/User' },
            accessToken: { type: 'string' },
          },
        },
        ProfileResponse: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            email: { type: 'string', format: 'email' },
            name: { type: 'string' },
            role: { $ref: '#/components/schemas/UserRole' },
            status: { $ref: '#/components/schemas/UserStatus' },
            avatarUrl: { type: 'string', nullable: true },
            permissions: { type: 'array', items: { type: 'string' } },
          },
        },
        // Channel
        ChannelType: {
          type: 'string',
          enum: ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'website', 'email', 'other'],
        },
        Channel: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            type: { $ref: '#/components/schemas/ChannelType' },
            url: { type: 'string', nullable: true },
            avatarUrl: { type: 'string', nullable: true },
            ownerId: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            owner: { $ref: '#/components/schemas/User', nullable: true },
          },
        },
        CreateChannelRequest: {
          type: 'object',
          required: ['name', 'type'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            type: { $ref: '#/components/schemas/ChannelType' },
            url: { type: 'string', nullable: true },
            avatarUrl: { type: 'string', nullable: true },
            ownerId: { type: 'string', nullable: true },
          },
        },
        UpdateChannelRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            type: { $ref: '#/components/schemas/ChannelType' },
            url: { type: 'string', nullable: true },
            avatarUrl: { type: 'string', nullable: true },
            ownerId: { type: 'string', nullable: true },
          },
        },
        // Campaign
        CampaignStatus: {
          type: 'string',
          enum: ['planning', 'active', 'paused', 'completed', 'cancelled'],
        },
        Campaign: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string', nullable: true },
            status: { $ref: '#/components/schemas/CampaignStatus' },
            startDate: { type: 'string', format: 'date', nullable: true },
            endDate: { type: 'string', format: 'date', nullable: true },
            ownerId: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            owner: { $ref: '#/components/schemas/User', nullable: true },
            _count: {
              type: 'object',
              properties: {
                posts: { type: 'integer' },
              },
            },
          },
        },
        CreateCampaignRequest: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', nullable: true },
            status: { $ref: '#/components/schemas/CampaignStatus', default: 'planning' },
            startDate: { type: 'string', format: 'date', nullable: true },
            endDate: { type: 'string', format: 'date', nullable: true },
          },
        },
        UpdateCampaignRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', nullable: true },
            status: { $ref: '#/components/schemas/CampaignStatus' },
            startDate: { type: 'string', format: 'date', nullable: true },
            endDate: { type: 'string', format: 'date', nullable: true },
          },
        },
        // Post
        PostType: {
          type: 'string',
          enum: ['post', 'video', 'reel', 'image', 'story', 'article'],
        },
        PostStatus: {
          type: 'string',
          enum: ['draft', 'scheduled', 'published', 'archived'],
        },
        Post: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string', nullable: true },
            type: { $ref: '#/components/schemas/PostType' },
            status: { $ref: '#/components/schemas/PostStatus' },
            scheduledAt: { type: 'string', format: 'date-time', nullable: true },
            publishedAt: { type: 'string', format: 'date-time', nullable: true },
            campaignId: { type: 'string', nullable: true },
            ownerId: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            campaign: { $ref: '#/components/schemas/Campaign', nullable: true },
            owner: { $ref: '#/components/schemas/User', nullable: true },
            assignees: { type: 'array', items: { $ref: '#/components/schemas/User' } },
            tags: { type: 'array', items: { type: 'string' } },
            documents: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  fileName: { type: 'string' },
                  fileUrl: { type: 'string' },
                  fileSize: { type: 'integer' },
                  mimeType: { type: 'string' },
                  uploadedAt: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        },
        CreatePostRequest: {
          type: 'object',
          required: ['title', 'type'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            content: { type: 'string', nullable: true },
            type: { $ref: '#/components/schemas/PostType' },
            status: { $ref: '#/components/schemas/PostStatus', default: 'draft' },
            scheduledAt: { type: 'string', format: 'date-time', nullable: true },
            campaignId: { type: 'string', nullable: true },
            assigneeIds: { type: 'array', items: { type: 'string' } },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
        UpdatePostRequest: {
          type: 'object',
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            content: { type: 'string', nullable: true },
            type: { $ref: '#/components/schemas/PostType' },
            status: { $ref: '#/components/schemas/PostStatus' },
            scheduledAt: { type: 'string', format: 'date-time', nullable: true },
            campaignId: { type: 'string', nullable: true },
            assigneeIds: { type: 'array', items: { type: 'string' } },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
        SetAssigneesRequest: {
          type: 'object',
          required: ['assigneeIds'],
          properties: {
            assigneeIds: { type: 'array', items: { type: 'string' } },
          },
        },
        UpdatePostChannelRequest: {
          type: 'object',
          properties: {
            scheduledAt: { type: 'string', format: 'date-time', nullable: true },
            status: { $ref: '#/components/schemas/PostStatus' },
          },
        },
        // Metric
        PostMetric: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            postId: { type: 'string' },
            date: { type: 'string', format: 'date' },
            views: { type: 'integer', nullable: true },
            reach: { type: 'integer', nullable: true },
            impressions: { type: 'integer', nullable: true },
            likes: { type: 'integer', nullable: true },
            comments: { type: 'integer', nullable: true },
            shares: { type: 'integer', nullable: true },
            saves: { type: 'integer', nullable: true },
            clicks: { type: 'integer', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        ChannelMetric: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            channelId: { type: 'string' },
            date: { type: 'string', format: 'date' },
            followers: { type: 'integer', nullable: true },
            reach: { type: 'integer', nullable: true },
            impressions: { type: 'integer', nullable: true },
            profileViews: { type: 'integer', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        CreatePostMetricRequest: {
          type: 'object',
          required: ['postId', 'date'],
          properties: {
            postId: { type: 'string' },
            date: { type: 'string', format: 'date' },
            views: { type: 'integer', nullable: true, minimum: 0 },
            reach: { type: 'integer', nullable: true, minimum: 0 },
            impressions: { type: 'integer', nullable: true, minimum: 0 },
            likes: { type: 'integer', nullable: true, minimum: 0 },
            comments: { type: 'integer', nullable: true, minimum: 0 },
            shares: { type: 'integer', nullable: true, minimum: 0 },
            saves: { type: 'integer', nullable: true, minimum: 0 },
            clicks: { type: 'integer', nullable: true, minimum: 0 },
          },
        },
        CreateChannelMetricRequest: {
          type: 'object',
          required: ['channelId', 'date'],
          properties: {
            channelId: { type: 'string' },
            date: { type: 'string', format: 'date' },
            followers: { type: 'integer', nullable: true, minimum: 0 },
            reach: { type: 'integer', nullable: true, minimum: 0 },
            impressions: { type: 'integer', nullable: true, minimum: 0 },
            profileViews: { type: 'integer', nullable: true, minimum: 0 },
          },
        },
        BulkPostMetricsRequest: {
          type: 'object',
          required: ['metrics'],
          properties: {
            metrics: { type: 'array', items: { $ref: '#/components/schemas/CreatePostMetricRequest' } },
          },
        },
        BulkChannelMetricsRequest: {
          type: 'object',
          required: ['metrics'],
          properties: {
            metrics: { type: 'array', items: { $ref: '#/components/schemas/CreateChannelMetricRequest' } },
          },
        },
        // Note
        NoteType: {
          type: 'string',
          enum: ['post', 'campaign'],
        },
        Note: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            content: { type: 'string' },
            type: { $ref: '#/components/schemas/NoteType' },
            refId: { type: 'string' },
            authorId: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            author: { $ref: '#/components/schemas/User' },
            mentions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  userId: { type: 'string' },
                  noteId: { type: 'string' },
                  user: { $ref: '#/components/schemas/User' },
                },
              },
            },
          },
        },
        CreateNoteRequest: {
          type: 'object',
          required: ['content', 'type', 'refId'],
          properties: {
            content: { type: 'string', minLength: 1 },
            type: { $ref: '#/components/schemas/NoteType' },
            refId: { type: 'string' },
            mentionIds: { type: 'array', items: { type: 'string' } },
          },
        },
        UpdateNoteRequest: {
          type: 'object',
          properties: {
            content: { type: 'string', minLength: 1 },
            mentionIds: { type: 'array', items: { type: 'string' } },
          },
        },
        // KPI
        KpiPeriod: {
          type: 'string',
          enum: ['weekly', 'monthly'],
        },
        Kpi: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string', nullable: true },
            period: { $ref: '#/components/schemas/KpiPeriod' },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            targetValue: { type: 'number' },
            currentValue: { type: 'number', nullable: true },
            unit: { type: 'string' },
            ownerId: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            owner: { $ref: '#/components/schemas/User' },
          },
        },
        CreateKpiRequest: {
          type: 'object',
          required: ['name', 'period', 'startDate', 'endDate', 'targetValue', 'unit'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', nullable: true },
            period: { $ref: '#/components/schemas/KpiPeriod' },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            targetValue: { type: 'number', minimum: 0 },
            unit: { type: 'string', minLength: 1, maxLength: 20 },
          },
        },
        UpdateKpiRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', nullable: true },
            period: { $ref: '#/components/schemas/KpiPeriod' },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            targetValue: { type: 'number', minimum: 0 },
            currentValue: { type: 'number', nullable: true },
            unit: { type: 'string', minLength: 1, maxLength: 20 },
          },
        },
        CloneKpiRequest: {
          type: 'object',
          required: ['sourceKpiId', 'startDate', 'endDate'],
          properties: {
            sourceKpiId: { type: 'string' },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            targetValue: { type: 'number', nullable: true },
          },
        },
        // Task
        TaskPriority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
        },
        Task: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string', nullable: true },
            dueAt: { type: 'string', format: 'date-time', nullable: true },
            priority: { $ref: '#/components/schemas/TaskPriority', default: 'medium' },
            completed: { type: 'boolean', default: false },
            completedAt: { type: 'string', format: 'date-time', nullable: true },
            ownerId: { type: 'string' },
            assigneeId: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            owner: { $ref: '#/components/schemas/User' },
            assignee: { $ref: '#/components/schemas/User', nullable: true },
          },
        },
        CreateTaskRequest: {
          type: 'object',
          required: ['title'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            description: { type: 'string', nullable: true },
            dueAt: { type: 'string', format: 'date-time', nullable: true },
            priority: { $ref: '#/components/schemas/TaskPriority', default: 'medium' },
            assigneeId: { type: 'string', nullable: true },
          },
        },
        UpdateTaskRequest: {
          type: 'object',
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            description: { type: 'string', nullable: true },
            dueAt: { type: 'string', format: 'date-time', nullable: true },
            priority: { $ref: '#/components/schemas/TaskPriority' },
            completed: { type: 'boolean' },
            assigneeId: { type: 'string', nullable: true },
          },
        },
        // Asset
        AssetType: {
          type: 'string',
          enum: ['image', 'video', 'document', 'audio', 'other'],
        },
        AssetSource: {
          type: 'string',
          enum: ['local', 'google_drive'],
        },
        Asset: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            type: { $ref: '#/components/schemas/AssetType' },
            source: { $ref: '#/components/schemas/AssetSource' },
            fileUrl: { type: 'string', nullable: true },
            fileSize: { type: 'integer', nullable: true },
            mimeType: { type: 'string', nullable: true },
            googleDriveFileId: { type: 'string', nullable: true },
            googleDriveWebViewLink: { type: 'string', nullable: true },
            folder: { type: 'string', nullable: true },
            tags: { type: 'array', items: { type: 'string' } },
            usageCount: { type: 'integer', default: 0 },
            lastUsedAt: { type: 'string', format: 'date-time', nullable: true },
            uploadedById: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            uploadedBy: { $ref: '#/components/schemas/User', nullable: true },
          },
        },
        CreateAssetRequest: {
          type: 'object',
          required: ['name', 'type', 'source'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 255 },
            type: { $ref: '#/components/schemas/AssetType' },
            source: { $ref: '#/components/schemas/AssetSource' },
            fileUrl: { type: 'string', nullable: true },
            fileSize: { type: 'integer', nullable: true },
            mimeType: { type: 'string', nullable: true },
            googleDriveFileId: { type: 'string', nullable: true },
            googleDriveWebViewLink: { type: 'string', nullable: true },
            folder: { type: 'string', nullable: true },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
        UpdateAssetRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 255 },
            type: { $ref: '#/components/schemas/AssetType' },
            fileUrl: { type: 'string', nullable: true },
            fileSize: { type: 'integer', nullable: true },
            mimeType: { type: 'string', nullable: true },
            googleDriveFileId: { type: 'string', nullable: true },
            googleDriveWebViewLink: { type: 'string', nullable: true },
            folder: { type: 'string', nullable: true },
            tags: { type: 'array', items: { type: 'string' } },
          },
        },
        RecordUsageRequest: {
          type: 'object',
          properties: {
            count: { type: 'integer', minimum: 1, default: 1 },
          },
        },
        BulkCreateAssetsRequest: {
          type: 'object',
          required: ['assets'],
          properties: {
            assets: { type: 'array', items: { $ref: '#/components/schemas/CreateAssetRequest' } },
          },
        },
        BulkDeleteAssetsRequest: {
          type: 'object',
          required: ['ids'],
          properties: {
            ids: { type: 'array', items: { type: 'string' } },
          },
        },
        // Notification
        Notification: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            userId: { type: 'string' },
            type: { type: 'string' },
            title: { type: 'string' },
            message: { type: 'string' },
            refId: { type: 'string', nullable: true },
            refType: { type: 'string', nullable: true },
            read: { type: 'boolean', default: false },
            readAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        // Report
        OverviewReport: {
          type: 'object',
          properties: {
            totalPosts: { type: 'integer' },
            publishedPosts: { type: 'integer' },
            scheduledPosts: { type: 'integer' },
            draftPosts: { type: 'integer' },
            totalViews: { type: 'integer' },
            totalReach: { type: 'integer' },
            totalImpressions: { type: 'integer' },
            totalEngagement: { type: 'integer' },
            byType: {
              type: 'object',
              additionalProperties: {
                type: 'object',
                properties: {
                  count: { type: 'integer' },
                  views: { type: 'integer' },
                  reach: { type: 'integer' },
                  engagement: { type: 'integer' },
                },
              },
            },
            byChannel: {
              type: 'object',
              additionalProperties: {
                type: 'object',
                properties: {
                  count: { type: 'integer' },
                  views: { type: 'integer' },
                  reach: { type: 'integer' },
                  engagement: { type: 'integer' },
                },
              },
            },
            recentPosts: { type: 'array', items: { $ref: '#/components/schemas/Post' } },
          },
        },
        TasksByDueReport: {
          type: 'object',
          properties: {
            overdue: { type: 'integer' },
            dueToday: { type: 'integer' },
            dueThisWeek: { type: 'integer' },
            dueLater: { type: 'integer' },
            completed: { type: 'integer' },
            byPriority: {
              type: 'object',
              additionalProperties: { type: 'integer' },
            },
            byAssignee: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  userId: { type: 'string' },
                  name: { type: 'string' },
                  total: { type: 'integer' },
                  overdue: { type: 'integer' },
                  dueToday: { type: 'integer' },
                },
              },
            },
          },
        },
        LeaderWeeklyReport: {
          type: 'object',
          properties: {
            weekStart: { type: 'string', format: 'date' },
            weekEnd: { type: 'string', format: 'date' },
            teamMembers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  userId: { type: 'string' },
                  name: { type: 'string' },
                  tasksCreated: { type: 'integer' },
                  tasksCompleted: { type: 'integer' },
                  tasksOverdue: { type: 'integer' },
                  notesCreated: { type: 'integer' },
                  mentionsReceived: { type: 'integer' },
                },
              },
            },
          },
        },
        MonthlyOverviewReport: {
          type: 'object',
          properties: {
            month: { type: 'string' },
            posts: {
              type: 'object',
              properties: {
                total: { type: 'integer' },
                published: { type: 'integer' },
                scheduled: { type: 'integer' },
                draft: { type: 'integer' },
              },
            },
            metrics: {
              type: 'object',
              properties: {
                totalViews: { type: 'integer' },
                totalReach: { type: 'integer' },
                totalImpressions: { type: 'integer' },
                totalEngagement: { type: 'integer' },
              },
            },
            topPosts: { type: 'array', items: { $ref: '#/components/schemas/Post' } },
            topChannels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  channelId: { type: 'string' },
                  channelName: { type: 'string' },
                  views: { type: 'integer' },
                  reach: { type: 'integer' },
                },
              },
            },
            kpis: { type: 'array', items: { $ref: '#/components/schemas/Kpi' } },
          },
        },
        // Support Request
        SupportRequestStatus: {
          type: 'string',
          enum: ['open', 'in_progress', 'resolved', 'closed'],
        },
        SupportRequest: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            status: { $ref: '#/components/schemas/SupportRequestStatus' },
            requesterId: { type: 'string' },
            assigneeId: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            requester: { $ref: '#/components/schemas/User' },
            assignee: { $ref: '#/components/schemas/User', nullable: true },
          },
        },
        CreateSupportRequestRequest: {
          type: 'object',
          required: ['title', 'description'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            description: { type: 'string', minLength: 1 },
          },
        },
        UpdateSupportRequestRequest: {
          type: 'object',
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            description: { type: 'string', minLength: 1 },
            status: { $ref: '#/components/schemas/SupportRequestStatus' },
            assigneeId: { type: 'string', nullable: true },
          },
        },
        // Query params
        ListQuery: {
          type: 'object',
          properties: {
            page: { type: 'integer', minimum: 1, default: 1 },
            limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            search: { type: 'string' },
            sortBy: { type: 'string' },
            sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
          },
        },
        ChannelMetricAggregateQuery: {
          type: 'object',
          properties: {
            channelId: { type: 'string' },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            groupBy: { type: 'string', enum: ['day', 'week', 'month'], default: 'day' },
          },
        },
        MetricRangeQuery: {
          type: 'object',
          properties: {
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
          },
        },
        OverviewQuery: {
          type: 'object',
          properties: {
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date' },
            channelId: { type: 'string' },
            campaignId: { type: 'string' },
          },
        },
        MonthlyOverviewQuery: {
          type: 'object',
          properties: {
            month: { type: 'string', pattern: '^\\d{4}-\\d{2}$' },
          },
        },
      },
    },
    security: [
      { bearerAuth: [] },
    ],
    tags: [
      { name: 'Authentication', description: 'Đăng ký, đăng nhập, refresh token, đăng xuất, profile' },
      { name: 'Users', description: 'Quản trị người dùng (chỉ admin)' },
      { name: 'Channels', description: 'Quản lý kênh truyền thông' },
      { name: 'Campaigns', description: 'Quản lý chiến dịch' },
      { name: 'Posts', description: 'Quản lý bài đăng (bài viết, video, reel, ảnh, story, article)' },
      { name: 'Metrics', description: 'Nhập và xem số liệu (views, reach, impressions, engagement...)' },
      { name: 'Notes', description: 'Ghi chú timeline (gắn với bài đăng hoặc chiến dịch) + @mention' },
      { name: 'Reports', description: 'Dashboard & báo cáo: tổng quan, task theo hạn, leader weekly, monthly overview' },
      { name: 'KPIs', description: 'KPI tuần/tháng của thành viên' },
      { name: 'Support Requests', description: 'Yêu cầu hỗ trợ nội bộ' },
      { name: 'Tasks', description: 'Công việc & lịch hẹn (dữ liệu cá nhân)' },
      { name: 'Assets', description: 'Kho tài nguyên (ảnh, video, tài liệu, audio) — local & Google Drive' },
      { name: 'Notifications', description: 'Thông báo realtime' },
    ],
  },
  apis: [
    './src/routes/*.ts',
    './src/controllers/*.ts',
    './src/schemas/*.ts',
  ],
};

// /auth/* lấy từ JSDoc @swagger; mọi API nghiệp vụ sinh từ schema Zod (swaggerPaths.ts).
const swaggerSpec = swaggerJsdoc(options) as {
  paths?: Record<string, unknown>;
  components?: { schemas?: Record<string, unknown> };
};
swaggerSpec.paths = { ...(swaggerSpec.paths ?? {}), ...buildApiPaths() };
swaggerSpec.components = {
  ...swaggerSpec.components,
  schemas: { ...(swaggerSpec.components?.schemas ?? {}), ...apiComponentSchemas },
};

export function setupSwagger(app: Express): void {
  if (process.env.NODE_ENV !== 'production') {
    const missing = findUndocumentedRoutes(apiRoute);
    if (missing.length > 0) {
      console.warn(`Swagger: ${missing.length} route chưa khai báo trong config/swaggerPaths.ts:\n  ${missing.join('\n  ')}`);
    }
  }

  // Swagger UI
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: `
      .swagger-ui .topbar { display: none; }
      .swagger-ui .info .title { color: #2563eb; }
      .swagger-ui .scheme-container { background: #f8fafc; border-radius: 8px; padding: 16px; }
    `,
    customSiteTitle: 'LightHuman API Documentation',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
      showExtensions: true,
      showCommonExtensions: true,
    },
  }));

  // Raw OpenAPI JSON
  app.get('/api-docs.json', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  // Redirect /api-docs to /api-docs/
  app.get('/api-docs', (_req: Request, res: Response) => {
    res.redirect('/api-docs/');
  });
}

export { swaggerSpec };