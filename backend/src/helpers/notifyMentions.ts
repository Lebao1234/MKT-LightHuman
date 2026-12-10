import { prisma } from '../config/db';
import { sendRealtimeNotification } from '../sockets/socketManager';
import { NOTIFY } from '../constants/messages';

// Parse tất cả ID từ @mention trong nội dung ghi chú (ví dụ: "@[Nguyen Van A](2)" -> [2])
const parseMentionedIds = (content: string): number[] => {
  const tagRegex = /@\[.*?\]\((\d+)\)/g;
  const ids = new Set<number>();
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(content)) !== null) {
    ids.add(Number(match[1]));
  }
  return [...ids];
};

export interface MentionTarget {
  type:  'post' | 'campaign';
  id:    number;
  title: string;
}

interface SyncMentionsArgs {
  noteId:  number;
  content: string;
  author:  { id: number; name?: string | null };
  target:  MentionTarget;
}

const TARGET_LABEL: Record<MentionTarget['type'], string> = {
  post:     'bài đăng',
  campaign: 'chiến dịch',
};

// Tạo preview ngắn gọn: bỏ markup @[Tên](id) → @Tên
const buildPreview = (content: string): string => {
  const plain = content.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
  return plain.length > 120 ? `${plain.slice(0, 120)}...` : plain;
};

/**
 * Đồng bộ danh sách người được tag của MỘT ghi chú, và chỉ báo cho người MỚI.
 *
 * Bản cũ chạy lại toàn bộ việc tag mỗi khi lưu: chỉ cần sửa một dấu chấm trong
 * ghi chú là mọi người đã được tag nhận thêm một thông báo y hệt. Bảng
 * note_mentions nay có note_id, nên so được với lần lưu trước:
 *
 *   - Người vẫn còn trong nội dung: giữ nguyên, không báo lại.
 *   - Người mới xuất hiện: ghi lại và gửi thông báo.
 *   - Người đã bị xoá khỏi nội dung: gỡ bản ghi, để lần tag sau vẫn được báo.
 *
 * Chỉ tag được tài khoản đã duyệt. Mọi tài khoản đã duyệt đều xem được bài
 * đăng và chiến dịch, nên người được tag luôn mở được thứ mình được nhắc tới.
 *
 * Trả về số người được báo mới.
 */
export const syncNoteMentions = async ({ noteId, content, author, target }: SyncMentionsArgs): Promise<number> => {
  const markupIds = parseMentionedIds(content);

  // Ngoài markup @[Tên](id) của ô soạn thảo, vẫn bắt dạng gõ tay "@Tên Nhân Viên"
  const candidates = content.includes('@')
    ? await prisma.user.findMany({
        where:  { approved: true, id: { not: author.id } },
        select: { id: true, name: true },
      })
    : [];

  const mentionedIds = new Set(
    candidates
      .filter((u) => markupIds.includes(u.id) || (u.name && content.includes(`@${u.name}`)))
      .map((u) => u.id)
  );

  const existing = await prisma.noteMention.findMany({
    where:  { note_id: noteId },
    select: { mentioned_user_id: true },
  });
  const existingIds = new Set(existing.map((m) => m.mentioned_user_id));

  const added   = [...mentionedIds].filter((id) => !existingIds.has(id));
  const removed = [...existingIds].filter((id) => !mentionedIds.has(id));

  if (removed.length > 0) {
    await prisma.noteMention.deleteMany({
      where: { note_id: noteId, mentioned_user_id: { in: removed } },
    });
  }

  if (added.length === 0) return 0;

  await prisma.noteMention.createMany({
    data: added.map((userId) => ({
      note_id:           noteId,
      mentioned_user_id: userId,
      mentioned_by:      author.id,
    })),
    skipDuplicates: true,
  });

  const authorName = author.name ?? 'Một đồng nghiệp';
  const payload    = NOTIFY.mention(authorName, TARGET_LABEL[target.type], target.title);
  const preview    = buildPreview(content);

  // Thông báo hỏng không được làm hỏng việc lưu ghi chú
  try {
    const created = await prisma.notification.createManyAndReturn({
      data: added.map((userId) => ({
        user_id:      userId,
        type:         'mention',
        title:        payload.title,
        content:      payload.content,
        note_content: preview,
        author_name:  authorName,
        ref_type:     target.type,
        ref_id:       target.id,
        ref_title:    target.title,
        is_read:      false,
      })),
    });

    for (const notification of created) {
      sendRealtimeNotification(notification.user_id, notification);
    }
  } catch (err) {
    console.error('Không thể lưu thông báo tag vào PostgreSQL:', err);
  }

  return added.length;
};
