import React, { useRef, useState } from 'react';
import { Download, FileUp, Loader2 } from 'lucide-react';
import { primaryButton, toolbarButton } from '../common/ui';
import { notify } from '../../lib/notify';
import type { BulkResult } from '../../hooks/useMedia';

/* ==========================================================================
   NHẬP SỐ LIỆU TỪ CSV / EXCEL
   --------------------------------------------------------------------------
   Đọc file ngay trên trình duyệt, đổi tiêu đề cột (tiếng Việt hoặc tiếng
   Anh) về tên trường của API, xem trước vài dòng rồi mới gửi. Máy chủ bỏ qua
   dòng không khớp bài / kênh và trả lại số dòng đó để người nhập sửa file.
   ========================================================================== */

export interface ColumnSpec {
  field: string;
  /** Các tiêu đề cột được chấp nhận, so khớp không phân biệt hoa thường / dấu */
  aliases: string[];
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

// CSV tối giản nhưng đúng chuẩn: hỗ trợ ô có dấu phẩy / xuống dòng trong ngoặc
// kép và "" thoát dấu nháy. Tự nhận dấu phân cách ; nếu file xuất từ Excel
// tiếng Việt.
const parseCsv = (text: string): string[][] => {
  // eslint-disable-next-line no-irregular-whitespace
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }

  return rows.filter((r) => r.some((c) => c.trim() !== ''));
};

const readXlsx = async (file: File): Promise<string[][]> => {
  // exceljs nặng ~900KB: chỉ tải khi người dùng thực sự chọn file Excel
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheet = wb.worksheets[0];
  if (!sheet) return [];

  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (r) => {
    const values = (r.values as unknown[]).slice(1);
    rows.push(
      values.map((v) => {
        if (v instanceof Date) return v.toISOString();
        if (v && typeof v === 'object' && 'text' in v) return String((v as { text: unknown }).text);
        if (v && typeof v === 'object' && 'result' in v) return String((v as { result: unknown }).result ?? '');
        return v === null || v === undefined ? '' : String(v);
      })
    );
  });
  return rows;
};

const mapRows = (table: string[][], columns: ColumnSpec[]) => {
  const [header = [], ...body] = table;
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = normalize(h);
    const col = columns.find((c) => [c.field, ...c.aliases].some((a) => normalize(a) === key));
    if (col && !index.has(col.field)) index.set(col.field, i);
  });

  const rows = body.map((cells) => {
    const out: Record<string, string> = {};
    for (const [field, i] of index) {
      const v = (cells[i] ?? '').trim();
      if (v !== '') out[field] = v;
    }
    return out;
  });

  return { rows, matched: [...index.keys()] };
};

interface Props {
  title: string;
  description: string;
  columns: ColumnSpec[];
  templateName: string;
  templateRows: string[][];
  /** Bắt buộc phải có ít nhất một trong các trường này mới gửi được */
  requiredAnyOf: string[];
  /** Đổi giá trị chuỗi sang dạng API cần (ví dụ ngày) trước khi gửi */
  transform?: (row: Record<string, string>) => Record<string, unknown>;
  submit: (rows: Record<string, unknown>[]) => Promise<BulkResult>;
}

export const CsvImport: React.FC<Props> = ({ title, description, columns, templateName, templateRows, requiredAnyOf, transform, submit }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<{ fileName: string; rows: Record<string, string>[]; matched: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);

  const downloadTemplate = () => {
    const csv = '﻿' + templateRows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = templateName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResult(null);
    try {
      const table = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await file.text());
      const { rows, matched } = mapRows(table, columns);
      if (!requiredAnyOf.some((f) => matched.includes(f))) {
        notify.error(`Không tìm thấy cột nhận diện (${requiredAnyOf.join(' hoặc ')}). Hãy dùng file mẫu.`);
        return;
      }
      setParsed({ fileName: file.name, rows, matched });
    } catch (err) {
      notify.error(err, 'Không đọc được file. Hãy lưu dưới dạng CSV UTF-8 hoặc .xlsx.');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const send = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      const res = await submit(parsed.rows.map((r) => (transform ? transform(r) : r)));
      setResult(res);
      setParsed(null);
      notify.success(`Đã nhập ${res.saved.toLocaleString('vi-VN')} dòng.`);
    } catch (err) {
      notify.error(err, 'Không nhập được số liệu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <p className="mt-0.5 max-w-xl text-xs text-fg-subtle">{description}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={toolbarButton} onClick={downloadTemplate}>
            <Download className="h-3.5 w-3.5" /> File mẫu
          </button>
          <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv" className="hidden" onChange={onFile} />
          <button type="button" className={primaryButton} onClick={() => inputRef.current?.click()}>
            <FileUp className="h-3.5 w-3.5" /> Chọn file
          </button>
        </div>
      </div>

      {parsed && (
        <div className="rounded-control border border-line bg-surface-alt p-3">
          <p className="text-xs text-fg-body">
            <b>{parsed.fileName}</b> · {parsed.rows.length.toLocaleString('vi-VN')} dòng · cột nhận diện được:{' '}
            {parsed.matched.join(', ')}
          </p>
          <div className="custom-scrollbar mt-2 max-h-48 overflow-auto">
            <table className="w-full text-left text-2xs">
              <thead className="text-fg-subtle">
                <tr>{parsed.matched.map((f) => <th key={f} className="px-2 py-1 font-medium">{f}</th>)}</tr>
              </thead>
              <tbody className="tnum text-fg-body">
                {parsed.rows.slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-t border-divider">
                    {parsed.matched.map((f) => <td key={f} className="max-w-[220px] truncate px-2 py-1">{r[f] ?? ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className={toolbarButton} onClick={() => setParsed(null)}>Huỷ</button>
            <button type="button" className={primaryButton} disabled={busy || parsed.rows.length === 0} onClick={send}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Nhập {parsed.rows.length.toLocaleString('vi-VN')} dòng
            </button>
          </div>
        </div>
      )}

      {result && result.skipped.length > 0 && (
        <div className="rounded-control border border-warn/40 bg-warn/5 p-3 text-xs text-fg-body">
          <p className="font-medium">Bỏ qua {result.skipped.length.toLocaleString('vi-VN')} dòng:</p>
          <ul className="custom-scrollbar mt-1 max-h-32 overflow-auto">
            {result.skipped.slice(0, 50).map((s) => (
              <li key={s.row}>Dòng {s.row + 1}: {s.reason}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
