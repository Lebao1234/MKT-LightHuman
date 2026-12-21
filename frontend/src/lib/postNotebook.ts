import type { PostType } from '../types/media';

/* ==========================================================================
   SỔ BÀI ĐĂNG — NHẬN RA TỪNG BÀI TRONG VĂN BẢN
   --------------------------------------------------------------------------
   Văn bản được viết tự do như Word, nhưng mỗi bài theo mẫu:

     Ngày đăng: 19/12/2026 22:04
     Nội dung: Ding Da Dong…
     Link: https://www.facebook.com/2014045979802915

   Hàm ở đây chỉ làm việc với danh sách "khối" (đoạn văn / tiêu đề / danh
   sách) kèm vị trí trong tài liệu, để vừa dùng cho bảng bên phải vừa dùng
   cho decoration tô viền từng bài trong trình soạn thảo.
   ========================================================================== */

export interface NotebookBlock {
  /** Vị trí bắt đầu của node trong tài liệu ProseMirror. */
  pos: number;
  /** Kích thước node — `pos + size` là vị trí kết thúc. */
  size: number;
  /** Chữ trong khối; xuống dòng mềm (Shift+Enter) thành '\n'. */
  text: string;
}

export type FieldKey = 'date' | 'content' | 'link' | 'type';

export interface ParsedPost {
  /** Khoá ổn định theo thứ tự trong văn bản, dùng khi đồng bộ. */
  key: string;
  index: number;
  /** Chỉ số khối đầu / cuối (bao gồm) thuộc bài này. */
  firstBlock: number;
  lastBlock: number;
  dateText: string;
  /** ISO có múi giờ +07:00, hoặc null nếu thiếu / sai định dạng. */
  publishedAt: string | null;
  content: string;
  url: string;
  type?: PostType;
  warnings: string[];
}

export interface ParsedNotebook {
  posts: ParsedPost[];
  /** Khối chứa "Thời gian:" / "Tổng:" ở phần đầu (nếu có). */
  periodBlock: number | null;
  totalBlock: number | null;
  /** Số bài ghi tay ở dòng "Tổng:" (để so với số tự đếm). */
  writtenTotal: number | null;
  /** Ngày sớm nhất / muộn nhất trong các bài (dd/mm/yyyy). */
  range: { from: string; to: string } | null;
}

/** Bỏ dấu + chữ thường để so khớp nhãn ("Ngày đăng" = "ngay dang"). */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const FIELD_LABELS: Record<FieldKey, string[]> = {
  date:    ['ngay dang', 'ngay', 'thoi diem dang', 'date'],
  content: ['noi dung', 'tieu de', 'content'],
  link:    ['link', 'lien ket', 'url', 'duong dan'],
  type:    ['loai', 'dang', 'type'],
};
const HEAD_LABELS = { period: ['thoi gian', 'ky bao cao'], total: ['tong', 'tong cong', 'tong so'] };

const LABEL_RE = /^\s*([^:：\n]{1,24})[:：]\s?(.*)$/s;

/** Tách "Nhãn: giá trị" — trả về nhãn đã bỏ dấu và phần giá trị. */
export const splitLabel = (line: string): { label: string; rawLabel: string; value: string } | null => {
  const m = line.match(LABEL_RE);
  if (!m) return null;
  return { label: fold(m[1]).trim(), rawLabel: m[1], value: m[2] };
};

const fieldOf = (label: string): FieldKey | null => {
  for (const key of Object.keys(FIELD_LABELS) as FieldKey[]) {
    if (FIELD_LABELS[key].includes(label)) return key;
  }
  return null;
};

/** Nhãn đã bỏ dấu có phải nhãn mẫu ("Ngày đăng", "Tổng"…) không — để tô màu. */
export const isKnownLabel = (label: string): boolean =>
  fieldOf(label) !== null || HEAD_LABELS.period.includes(label) || HEAD_LABELS.total.includes(label);

const pad = (n: number) => String(n).padStart(2, '0');

/** "19/12/2026 22:04", "19-12-2026", "19/12" (lấy năm của tháng đang xem). */
export const parseVnDate = (text: string, fallbackYear: number): string | null => {
  const m = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?:[\s,]+(?:lúc\s*)?(\d{1,2})[:hg](\d{2})?)?/i);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : fallbackYear;
  if (year < 100) year += 2000;
  const hour = m[4] ? Number(m[4]) : 0;
  const minute = m[5] ? Number(m[5]) : 0;
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay) return null;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+07:00`;
};

const TYPE_WORDS: [string, PostType][] = [
  ['reel', 'REEL'], ['short', 'REEL'], ['video', 'VIDEO'], ['live', 'VIDEO'],
  ['poster', 'POSTER'], ['thiet ke', 'POSTER'], ['jd', 'JD'], ['tuyen dung', 'JD'],
  ['anh', 'IMAGE'], ['hinh', 'IMAGE'], ['bai viet', 'ARTICLE'], ['bai', 'ARTICLE'], ['khac', 'OTHER'],
];

const typeFromWord = (value: string): PostType | undefined => {
  const v = fold(value).trim();
  return TYPE_WORDS.find(([w]) => v.startsWith(w))?.[1];
};

/** Đoán loại từ link khi không ghi "Loại:". */
const typeFromUrl = (url: string): PostType | undefined => {
  const u = url.toLowerCase();
  if (/facebook\.com\/reel|instagram\.com\/reel|youtube\.com\/shorts/.test(u)) return 'REEL';
  if (/youtube\.com\/watch|youtu\.be\/|tiktok\.com\/|fb\.watch|facebook\.com\/[^?]*\/videos\/|facebook\.com\/watch/.test(u)) return 'VIDEO';
  return undefined;
};

const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s);

/** dd/mm/yyyy theo giờ Việt Nam từ chuỗi ISO +07:00 đã tạo ở trên. */
export const vnDateLabel = (iso: string, withTime = false) => {
  const [d, t] = iso.split('T');
  const [y, m, day] = d.split('-');
  const date = `${day}/${m}/${y}`;
  return withTime && t && !t.startsWith('00:00') ? `${date} ${t.slice(0, 5)}` : date;
};

interface Draft {
  firstBlock: number;
  lastBlock: number;
  dateText: string | null;
  content: string[] | null;
  url: string | null;
  typeText: string | null;
  last: FieldKey | null;
}

export const parseNotebook = (blocks: NotebookBlock[], year: number): ParsedNotebook => {
  const drafts: Draft[] = [];
  let cur: Draft | null = null;
  let periodBlock: number | null = null;
  let totalBlock: number | null = null;
  let writtenTotal: number | null = null;

  const open = (bi: number): Draft => {
    cur = { firstBlock: bi, lastBlock: bi, dateText: null, content: null, url: null, typeText: null, last: null };
    drafts.push(cur);
    return cur;
  };

  blocks.forEach((block, bi) => {
    for (const rawLine of block.text.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = splitLabel(line);
      const field = parts ? fieldOf(parts.label) : null;

      if (parts && !field && cur === null) {
        if (HEAD_LABELS.period.includes(parts.label)) { periodBlock = bi; continue; }
        if (HEAD_LABELS.total.includes(parts.label)) {
          totalBlock = bi;
          const n = parts.value.match(/\d+/);
          writtenTotal = n ? Number(n[0]) : null;
          continue;
        }
      }

      if (field) {
        let d: Draft = cur ?? open(bi);
        // Gặp lại một trường đã điền (hoặc "Ngày đăng" khi bài đang có nội
        // dung) = bắt đầu bài mới, kể cả khi người viết quên dòng ngày.
        const filled =
          (field === 'date' && (d.dateText !== null || d.content !== null || d.url !== null)) ||
          (field === 'content' && d.content !== null) ||
          (field === 'link' && d.url !== null) ||
          (field === 'type' && d.typeText !== null);
        if (filled) d = open(bi);
        d.lastBlock = bi;
        d.last = field;
        const value = parts!.value.trim();
        if (field === 'date') d.dateText = value;
        else if (field === 'content') d.content = value ? [value] : [];
        else if (field === 'link') d.url = value;
        else d.typeText = value;
        continue;
      }

      // Dòng không có nhãn: nối vào trường vừa viết của bài hiện tại.
      if (cur) {
        const d: Draft = cur;
        d.lastBlock = bi;
        if (d.last === 'link' && !d.url && isUrl(line)) d.url = line;
        else if (d.content !== null) d.content.push(line);
        else if (d.last === 'date' || d.last === 'type') d.content = [line];
        else if (d.last === 'link') (d.content ??= []).push(line);
      }
    }
  });

  let min: string | null = null;
  let max: string | null = null;

  const posts: ParsedPost[] = drafts.map((d, i) => {
    const warnings: string[] = [];
    const dateText = d.dateText ?? '';
    const publishedAt = dateText ? parseVnDate(dateText, year) : null;
    if (!dateText) warnings.push('Thiếu ngày đăng');
    else if (!publishedAt) warnings.push('Ngày đăng sai định dạng (dd/mm/yyyy hh:mm)');
    const url = (d.url ?? '').trim();
    if (!url) warnings.push('Thiếu link — chưa đồng bộ được');
    else if (!isUrl(url)) warnings.push('Link không hợp lệ');
    const content = (d.content ?? []).join('\n').trim();
    if (!content) warnings.push('Thiếu nội dung');

    if (publishedAt) {
      if (!min || publishedAt < min) min = publishedAt;
      if (!max || publishedAt > max) max = publishedAt;
    }
    const type = (d.typeText ? typeFromWord(d.typeText) : undefined) ?? (url ? typeFromUrl(url) : undefined);
    return {
      key: `p${i + 1}`,
      index: i + 1,
      firstBlock: d.firstBlock,
      lastBlock: d.lastBlock,
      dateText,
      publishedAt,
      content,
      url,
      type,
      warnings,
    };
  });

  return {
    posts,
    periodBlock,
    totalBlock,
    writtenTotal,
    range: min && max ? { from: vnDateLabel(min), to: vnDateLabel(max) } : null,
  };
};

/** Bài đủ điều kiện gửi đi đồng bộ (có link hợp lệ). */
export const syncablePosts = (posts: ParsedPost[]) => posts.filter((p) => isUrl(p.url));
