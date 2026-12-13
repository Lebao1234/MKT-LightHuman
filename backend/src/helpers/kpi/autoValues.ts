import type { PostType, TaskType } from '@prisma/client';

/* ── GIÁ TRỊ TỰ ĐỘNG CỦA KPI (source = 'AUTO') ──────────────────────────────
   Các hàm ở đây chỉ TÍNH từ dữ liệu đã truy vấn sẵn (không gọi DB), nên đọc
   và kiểm tra riêng được. Truy vấn nằm ở KpiController.

   auto_key được hỗ trợ:
     posts_published           tổng bài đã đăng trong kỳ
     posts_published:<PostType> bài đã đăng theo loại (vd posts_published:REEL)
     channel_views / channel_engagement / channel_reach / channel_new_followers
                               tổng số liệu kênh trong kỳ
     tasks_done                việc hoàn thành trong kỳ
     tasks_done:<TaskType>     việc hoàn thành theo loại
   KPI có owner_id chỉ đếm việc của người đó; posts/channel luôn tính cả team. */

export const AUTO_KEY = {
  postsPublished: 'posts_published',
  tasksDone: 'tasks_done',
} as const;

const CHANNEL_KEYS = {
  channel_views: 'views',
  channel_engagement: 'engagement',
  channel_reach: 'reach',
  channel_new_followers: 'new_followers',
} as const;

type ChannelSumField = (typeof CHANNEL_KEYS)[keyof typeof CHANNEL_KEYS];

/** Tổng số liệu kênh như Prisma trả về (_sum): BigInt / number / null. */
export type ChannelSums = Partial<Record<ChannelSumField, bigint | number | null>>;

/** Số bài đã đăng theo loại (kết quả groupBy). */
export type PublishedCountByType = Array<{ type: PostType; _count: { _all: number } }>;

/** Việc đã hoàn thành, chỉ cần các trường dùng để đếm. */
export type DoneTask = { type: TaskType; owner_id: number; assignee_id: number | null };

/** Tách 'prefix:VALUE' → VALUE; không có ':' thì null. */
const keySuffix = (key: string, prefix: string): string | null =>
  key.startsWith(`${prefix}:`) ? key.slice(prefix.length + 1) : null;

export const isTaskKey = (key: string) => key === AUTO_KEY.tasksDone || key.startsWith(`${AUTO_KEY.tasksDone}:`);
const isPostKey = (key: string) => key === AUTO_KEY.postsPublished || key.startsWith(`${AUTO_KEY.postsPublished}:`);
const isChannelKey = (key: string): key is keyof typeof CHANNEL_KEYS => key in CHANNEL_KEYS;

/** Có key nào cần truy vấn bài đăng / số liệu kênh không. */
export const needsPostOrChannelData = (keys: string[]) => keys.some((k) => isPostKey(k) || isChannelKey(k));

/**
 * BigInt (tổng số liệu kênh) → number. Vượt Number.MAX_SAFE_INTEGER thì kẹp
 * lại để không âm thầm sai số.
 */
export const bigintToNumber = (value: bigint | number | null | undefined): number => {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(value);
};

/** Giá trị cho các key bài đăng / kênh. Key không nhận ra thì bỏ qua (không có trong Map). */
export const computePostAndChannelValues = (
  keys: string[],
  publishedByType: PublishedCountByType,
  channelSums: ChannelSums,
): Map<string, number> => {
  const byType = new Map<string, number>(publishedByType.map((g) => [g.type, g._count._all]));
  const totalPublished = publishedByType.reduce((sum, g) => sum + g._count._all, 0);
  const values = new Map<string, number>();

  for (const key of keys) {
    if (key === AUTO_KEY.postsPublished) {
      values.set(key, totalPublished);
      continue;
    }
    const postType = keySuffix(key, AUTO_KEY.postsPublished);
    if (postType) {
      values.set(key, byType.get(postType) ?? 0);
      continue;
    }
    if (isChannelKey(key)) {
      values.set(key, bigintToNumber(channelSums[CHANNEL_KEYS[key]]));
    }
  }
  return values;
};

/**
 * Đếm việc hoàn thành cho một KPI tasks_done[:<TaskType>].
 * Người thực hiện = assignee, không có assignee thì là người tạo.
 * `ownerId = null` (KPI của cả team) thì đếm mọi người.
 */
export const countDoneTasks = (key: string, ownerId: number | null, doneTasks: DoneTask[]): number => {
  const taskType = keySuffix(key, AUTO_KEY.tasksDone);
  return doneTasks.filter((t) => {
    if (taskType && t.type !== taskType) return false;
    if (ownerId !== null && (t.assignee_id ?? t.owner_id) !== ownerId) return false;
    return true;
  }).length;
};
