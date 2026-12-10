import { Response } from 'express';
import { isManager } from '../helpers/permissions';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middlewares/auth';
import { prisma } from '../config/db';
import { supabase } from '../config/supabase';
import { parseId } from '../helpers/parseId';
import { cleanFileNameForStorage } from '../helpers/fileUtils';
import { validBody } from '../middlewares/validate';
import type {
  BulkCreateAssetsInput,
  BulkDeleteAssetsInput,
  CreateAssetInput,
  RecordUsageInput,
  UpdateAssetInput,
} from '../schemas/asset';
import { ASSET_TYPES } from '../schemas/asset';

// Bảng quy tắc nhận diện định dạng tài nguyên từ URL
interface DriveFormatRule {
  pattern: RegExp;
  format: string;
}

const DRIVE_FORMAT_RULES: readonly DriveFormatRule[] = [
  { pattern: /docs\.google\.com\/document/i, format: 'docs' },
  { pattern: /docs\.google\.com\/spreadsheets/i, format: 'sheets' },
  { pattern: /docs\.google\.com\/presentation/i, format: 'slides' },
  { pattern: /drive\.google\.com\/drive\/folders/i, format: 'folder' },
  { pattern: /drive\.google\.com\/file|\/file\/d\//i, format: 'drive_file' },
  { pattern: /\.pdf($|\?)/i, format: 'pdf' },
];

export const detectDriveFormat = (url: string): string => {
  if (!url) return 'other';
  const matched = DRIVE_FORMAT_RULES.find((rule) => rule.pattern.test(url));
  return matched ? matched.format : 'other';
};

// Nhận diện định dạng tệp tin tải lên trực tiếp
export const detectUploadedFileFormat = (fileName: string, mimeType?: string): string => {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (['doc', 'docx'].includes(ext) || mimeType?.includes('word')) return 'docs';
  if (['xls', 'xlsx', 'csv'].includes(ext) || mimeType?.includes('spreadsheet') || mimeType?.includes('csv')) return 'sheets';
  if (['ppt', 'pptx'].includes(ext) || mimeType?.includes('presentation')) return 'slides';
  if (['pdf'].includes(ext) || mimeType?.includes('pdf')) return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) || mimeType?.startsWith('image/')) return 'image';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  return 'other';
};


// ── GET /api/assets ──────────────────────────────────────────────────────────
// Trần an toàn cho một lần gọi danh sách tài nguyên. Vượt ngưỡng này thì giao
// diện phải phân trang hoặc lọc, chứ không phải kéo thêm.
const DEFAULT_ASSET_PAGE_SIZE = 200;
const MAX_ASSET_PAGE_SIZE = 500;

export const getAssets = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) 
    return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const { type = 'DOCUMENT', category, search, scope } = req.query;

  try {
    // scope=team: quản lý (admin, trưởng nhóm) xem toàn bộ kho của team — họ có
    // quyền sửa/xoá tài nguyên của người khác nên phải nhìn thấy được chúng.
    // Nhân viên luôn chỉ thấy kho của mình, kể cả khi gửi scope=team.
    const teamView = scope === 'team' && isManager(user);

    const whereClause: any = {
      ...(teamView ? {} : { owner_id: user.id }),
      type: (type as any) || 'DOCUMENT',
    };

    if (category && category !== 'all' && category !== 'Tất cả') {
      whereClause.category = String(category);
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      whereClause.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { category: { contains: q, mode: 'insensitive' } },
      ];
    }

    // Trước đây hàm này findMany KHÔNG kèm `take`. Trang Email Marketing gọi
    // `/assets?type=EMAIL_TEMPLATE` để lấy toàn bộ kho lưu trữ, mà mỗi bản ghi
    // mang theo cột `meta` chứa nguyên nội dung thư — sau một lần nhập Excel
    // vài nghìn dòng thì response này là hàng megabyte cho mỗi lần mở trang.
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(MAX_ASSET_PAGE_SIZE, Math.max(1, Number(req.query.limit) || DEFAULT_ASSET_PAGE_SIZE));

    const [assets, total] = await Promise.all([
      prisma.asset.findMany({
        where: whereClause,
        include: {
          owner: {
            select: { id: true, name: true, email: true },
          },
          _count: {
            select: { usages: true }
          }
        },
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.asset.count({ where: whereClause }),
    ]);

    return res.json({
      data: assets,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    console.error('Lỗi lấy danh sách tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể lấy danh sách tài nguyên.' });
  }
};

// ── POST /api/assets ─────────────────────────────────────────────────────────
export const createAsset = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const { title, description, category, file_url, format, tags, type, meta, status, file_name } =
    validBody<CreateAssetInput>(req);

  const effectiveUrl = file_url ?? '';

  try {
    const detectedFormat = format || (file_url ? detectDriveFormat(file_url) : 'other');

    const newAsset = await prisma.asset.create({
      data: {
        title,
        description,
        category: category || 'Khác',
        file_url: effectiveUrl,
        file_name,
        format: detectedFormat,
        tags: tags ?? [],
        type: type ?? 'DOCUMENT',
        status: status ?? 'READY',
        meta: meta as Prisma.InputJsonValue | undefined,
        owner_id: user.id,
      }
    });

    return res.status(201).json(newAsset);
  } catch (err) {
    console.error('Lỗi tạo tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể tạo tài nguyên.' });
  }
};

// ── POST /api/assets/bulk ────────────────────────────────────────────────────
export const bulkCreateAssets = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const { assets } = validBody<BulkCreateAssetsInput>(req);

  try {
    const dataToInsert = assets.map((item) => ({
      title: item.title || 'Email tiếp thị',
      description: item.description,
      category: item.category || 'Cold Outreach',
      file_url: item.file_url ?? '',
      file_name: item.file_name,
      format: item.format || 'email',
      tags: item.tags ?? [],
      type: item.type ?? 'EMAIL_TEMPLATE',
      status: item.status ?? 'PUBLISHED',
      meta: item.meta as Prisma.InputJsonValue | undefined,
      owner_id: user.id,
    }));

    const result = await prisma.asset.createMany({
      data: dataToInsert,
    });

    return res.status(201).json({
      message: 'Nhập danh sách tài nguyên thành công.',
      count: result.count,
    });
  } catch (err) {
    console.error('Lỗi nhập hàng loạt tài nguyên:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi nhập hàng loạt.' });
  }
};

// ── PUT /api/assets/:id ──────────────────────────────────────────────────────
export const updateAsset = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  const { id } = req.params;

  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const parsedId = parseId(id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID tài nguyên không hợp lệ.' });
  }

  const { title, description, category, file_url, format, tags, meta, status, file_name } =
    validBody<UpdateAssetInput>(req);

  try {
    const existing = await prisma.asset.findUnique({
      where: { id: parsedId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy tài nguyên.' });
    }

    if (existing.owner_id !== user.id && !isManager(user)) {
      return res.status(403).json({ error: 'Không có quyền chỉnh sửa tài nguyên này.' });
    }

    const detectedFormat = format || (file_url ? detectDriveFormat(file_url) : existing.format);

    const updated = await prisma.asset.update({
      where: { id: parsedId },
      data: {
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(category !== undefined && { category: category || 'Khác' }),
        ...(file_url !== undefined && { file_url: file_url ?? '' }),
        ...(file_name !== undefined && { file_name }),
        ...(detectedFormat !== undefined && { format: detectedFormat }),
        ...(tags !== undefined && { tags }),
        ...(meta !== undefined && { meta: meta as Prisma.InputJsonValue }),
        ...(status !== undefined && { status }),
      }
    });

    return res.json(updated);
  } catch (err) {
    console.error('Lỗi cập nhật tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể cập nhật tài nguyên.' });
  }
};

// ── POST /api/assets/upload ──────────────────────────────────────────────────
// Tải tệp tài liệu trực tiếp từ máy lên Supabase Storage (chạy song song với link Google Drive)
export const uploadAsset = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  const file = req.file;

  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });
  if (!file) return res.status(400).json({ error: 'Không tìm thấy file để tải lên.' });

  try {
    const decodedFileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const cleanFileName = cleanFileNameForStorage(decodedFileName);
    const filePath = `assets/${user.id}/${Date.now()}_${cleanFileName}`;

    const { error: uploadError } = await supabase.storage
      .from('attachments')
      .upload(filePath, file.buffer, {
        contentType: file.mimetype,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      console.error('Lỗi upload asset lên Supabase:', uploadError);
      return res.status(500).json({ error: 'Không thể tải file lên hệ thống lưu trữ.' });
    }

    const { data: { publicUrl } } = supabase.storage
      .from('attachments')
      .getPublicUrl(filePath);

    const { title, description, category, tags, type = 'DOCUMENT' } = req.body;
    const finalTitle = title && String(title).trim() ? String(title).trim() : decodedFileName.replace(/\.[^/.]+$/, '');
    const detectedFormat = detectUploadedFileFormat(decodedFileName, file.mimetype);

    let parsedTags: string[] = [];
    if (typeof tags === 'string') {
      try {
        const parsed = JSON.parse(tags);
        if (Array.isArray(parsed)) parsedTags = parsed;
        else parsedTags = tags.split(',').map((t: string) => t.trim()).filter(Boolean);
      } catch {
        parsedTags = tags.split(',').map((t: string) => t.trim()).filter(Boolean);
      }
    } else if (Array.isArray(tags)) {
      parsedTags = tags;
    }

    let newAsset;
    try {
      newAsset = await prisma.asset.create({
        data: {
          title: finalTitle,
          description: description?.trim() || null,
          category: category?.trim() || 'Khác',
          file_url: publicUrl,
          file_name: decodedFileName,
          format: detectedFormat,
          tags: parsedTags,
          // Form multipart không qua được validate() của zod, nên tự chặn enum lạ
          type: (ASSET_TYPES as readonly string[]).includes(type) ? type : 'DOCUMENT',
          status: 'READY',
          owner_id: user.id,
        },
      });
    } catch (dbErr) {
      await supabase.storage.from('attachments').remove([filePath]).catch((cleanErr) => {
        console.warn('Cảnh báo: Không thể dọn file tạm trên Supabase Storage:', cleanErr);
      });
      throw dbErr;
    }

    return res.status(201).json(newAsset);
  } catch (err) {
    console.error('Lỗi tải tệp tài nguyên:', err);
    return res.status(500).json({ error: 'Lỗi hệ thống khi tải lên tài nguyên.' });
  }
};

/**
 * Suy ra đường dẫn file trong bucket `attachments` từ `file_url` của tài nguyên.
 * `file_url` do người dùng gửi lên được (tạo tài nguyên bằng link), nên chỉ chấp nhận
 * URL đúng domain Supabase của dự án và nằm trong thư mục `assets/{ownerId}/` của
 * chính chủ tài nguyên — nếu không, ai cũng có thể xoá file của người khác bằng cách
 * tạo tài nguyên trỏ vào đường dẫn đó rồi xoá tài nguyên.
 */
const STORAGE_PUBLIC_PREFIX = '/storage/v1/object/public/attachments/';

const extractAttachmentPath = (
  fileUrl: string | null | undefined,
  ownerId: number | null | undefined,
): string | null => {
  if (!fileUrl || !ownerId) return null;
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  if (!supabaseUrl) return null;

  let url: URL;
  let base: URL;
  try {
    url = new URL(fileUrl);
    base = new URL(supabaseUrl);
  } catch {
    return null;
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(STORAGE_PUBLIC_PREFIX)) return null;

  let path: string;
  try {
    path = decodeURIComponent(url.pathname.slice(STORAGE_PUBLIC_PREFIX.length));
  } catch {
    return null;
  }
  if (!path.startsWith(`assets/${ownerId}/`) || path.includes('..') || path.includes('\\')) return null;
  return path;
};

/** supabase-js không ném lỗi khi xoá thất bại mà trả về `{ error }` — phải tự kiểm tra để có log. */
const removeStorageFiles = async (paths: string[]) => {
  if (paths.length === 0) return;
  try {
    const { error } = await supabase.storage.from('attachments').remove(paths);
    if (error) console.warn('Cảnh báo: Không thể xóa file trên Supabase Storage:', error.message, paths);
  } catch (err) {
    console.warn('Cảnh báo: Không thể xóa file trên Supabase Storage:', err, paths);
  }
};

// ── DELETE /api/assets/:id ───────────────────────────────────────────────────
export const deleteAsset = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  const { id } = req.params;

  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const parsedId = parseId(id);
  if (parsedId === null) {
    return res.status(400).json({ error: 'ID tài nguyên không hợp lệ.' });
  }

  try {
    const existing = await prisma.asset.findUnique({
      where: { id: parsedId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy tài nguyên.' });
    }

    if (existing.owner_id !== user.id && !isManager(user)) {
      return res.status(403).json({ error: 'Không có quyền xóa tài nguyên này.' });
    }

    // Xóa bản ghi DB trước để tránh mất file vĩnh viễn nếu DB rollback/lỗi
    await prisma.asset.delete({
      where: { id: parsedId }
    });

    const storageFilePath = extractAttachmentPath(existing.file_url, existing.owner_id);
    if (storageFilePath) await removeStorageFiles([storageFilePath]);

    return res.json({ success: true, message: 'Đã xóa tài nguyên thành công.' });
  } catch (err) {
    console.error('Lỗi xóa tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể xóa tài nguyên.' });
  }
};

// ── POST /api/assets/bulk-delete ─────────────────────────────────────────────
export const bulkDeleteAssets = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const { ids: numericIds } = validBody<BulkDeleteAssetsInput>(req);

  try {
    const whereClause: { id: { in: number[] }; owner_id?: number } = { id: { in: numericIds } };
    if (!isManager(user)) {
      whereClause.owner_id = user.id;
    }

    // Lấy danh sách đường dẫn trước, xóa DB trước rồi mới dọn file trên Storage
    const assetsToDelete = await prisma.asset.findMany({
      where: whereClause,
      select: { file_url: true, owner_id: true }
    });

    const result = await prisma.asset.deleteMany({
      where: whereClause,
    });

    const storagePathsToRemove = assetsToDelete
      .map(a => extractAttachmentPath(a.file_url, a.owner_id))
      .filter((p): p is string => Boolean(p));
    await removeStorageFiles(storagePathsToRemove);

    return res.json({ success: true, count: result.count, message: `Đã xóa ${result.count} tài nguyên.` });
  } catch (err) {
    console.error('Lỗi xóa hàng loạt tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể xóa các tài nguyên đã chọn.' });
  }
};

// ── POST /api/assets/:id/usage ───────────────────────────────────────────────
// Ghi nhận lịch sử mỗi khi tài nguyên được dùng, có thể gắn với một bài đăng
export const recordAssetUsage = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  const { id } = req.params;
  const { post_id, note } = validBody<RecordUsageInput>(req);

  if (!user) return res.status(401).json({ error: 'Chưa xác thực người dùng.' });

  const assetId = parseId(id);
  if (assetId === null) {
    return res.status(400).json({ error: 'ID tài nguyên không hợp lệ.' });
  }

  try {
    // 1. Kiểm tra tài nguyên tồn tại và quyền sở hữu (hoặc admin)
    const existingAsset = await prisma.asset.findUnique({
      where: { id: assetId }
    });

    if (!existingAsset) {
      return res.status(404).json({ error: 'Không tìm thấy tài nguyên.' });
    }

    if (existingAsset.owner_id !== user.id && !isManager(user)) {
      return res.status(403).json({ error: 'Không có quyền truy cập hoặc ghi nhận cho tài nguyên này.' });
    }

    // 2. Bài đăng là dữ liệu chung của team nên chỉ cần kiểm tra tồn tại
    const validPostId = post_id ?? null;
    if (validPostId !== null) {
      const existingPost = await prisma.post.findUnique({
        where: { id: validPostId },
        select: { id: true }
      });

      if (!existingPost) {
        return res.status(404).json({ error: 'Không tìm thấy bài đăng được chỉ định.' });
      }
    }

    const usage = await prisma.assetUsage.create({
      data: {
        asset_id: assetId,
        post_id: validPostId,
        note: note ?? 'Đã sao chép/mở tài liệu',
      }
    });

    return res.status(201).json(usage);
  } catch (err) {
    console.error('Lỗi ghi nhận sử dụng tài nguyên:', err);
    return res.status(500).json({ error: 'Không thể ghi nhận lượt sử dụng.' });
  }
};
