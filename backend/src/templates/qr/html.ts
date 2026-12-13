/* ==========================================================================
   MINI TEMPLATE HTML — tự escape mọi giá trị chèn vào
   --------------------------------------------------------------------------
   html`<p>${tenViec}</p>` → tenViec được escape (chống chèn mã: dữ liệu do
   người dùng nhập hiện trên trang công khai). Chèn một đoạn HTML đã dựng sẵn
   thì truyền kết quả của html`` khác (SafeHtml) hoặc mảng của chúng.
   ========================================================================== */

export class SafeHtml {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

type Value = SafeHtml | string | number | boolean | null | undefined | Value[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const render = (v: Value): string => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (v instanceof SafeHtml) return v.value;
  if (Array.isArray(v)) return v.map(render).join('');
  return escapeHtml(String(v));
};

export const html = (strings: TemplateStringsArray, ...values: Value[]): SafeHtml =>
  new SafeHtml(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

/** Chuỗi HTML tin cậy (CSS, SVG tự dựng). Không dùng cho dữ liệu người dùng. */
export const raw = (s: string) => new SafeHtml(s);

/** Ghép class có điều kiện: cls('a', late && 'late') → 'a late' */
export const cls = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ');
