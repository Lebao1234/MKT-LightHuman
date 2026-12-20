import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { fold, isKnownLabel, parseNotebook, vnDateLabel, type NotebookBlock } from '../../../lib/postNotebook';

/* Tô viền từng bài nhận ra trong văn bản, gắn nhãn "Bài N · dd/mm" ở lề trái,
   làm nổi các nhãn mẫu ("Ngày đăng:", "Link:"…) và nhắc khi dòng "Tổng:" lệch
   với số bài tự đếm. Chỉ là decoration — không thay đổi nội dung đã lưu. */

/** Các khối cấp cao nhất của tài liệu kèm vị trí và chữ. */
export const docBlocks = (doc: PMNode): NotebookBlock[] => {
  const blocks: NotebookBlock[] = [];
  doc.forEach((node, offset) => {
    blocks.push({ pos: offset, size: node.nodeSize, text: node.textBetween(0, node.content.size, '\n', '\n') });
  });
  return blocks;
};

const LABEL_AT_START = /^\s*([^:：\n]{1,24})[:：]/;

const buildDecorations = (doc: PMNode, year: number): DecorationSet => {
  const blocks = docBlocks(doc);
  const parsed = parseNotebook(blocks, year);
  const decorations: Decoration[] = [];

  parsed.posts.forEach((post, i) => {
    for (let b = post.firstBlock; b <= post.lastBlock; b++) {
      const block = blocks[b];
      const classes = ['nb-post'];
      if (i % 2 === 1) classes.push('nb-post-alt');
      if (b === post.firstBlock) classes.push('nb-post-first');
      if (b === post.lastBlock) classes.push('nb-post-last');
      if (post.warnings.length > 0) classes.push('nb-post-warn');
      const attrs: Record<string, string> = { class: classes.join(' ') };
      if (b === post.firstBlock) {
        attrs['data-badge'] = post.publishedAt ? `Bài ${post.index} · ${vnDateLabel(post.publishedAt).slice(0, 5)}` : `Bài ${post.index}`;
      }
      decorations.push(Decoration.node(block.pos, block.pos + block.size, attrs));
    }
  });

  if (parsed.totalBlock !== null && parsed.writtenTotal !== parsed.posts.length) {
    const block = blocks[parsed.totalBlock];
    decorations.push(Decoration.node(block.pos, block.pos + block.size, {
      class: 'nb-hint',
      'data-hint': `Tự đếm: ${parsed.posts.length} bài`,
    }));
  }

  // Nhãn ở đầu đoạn văn: chỉ tô khi đoạn bắt đầu bằng chữ (không có ảnh hay
  // node khác đứng trước), để vị trí ký tự khớp vị trí trong tài liệu.
  blocks.forEach((block) => {
    const node = doc.nodeAt(block.pos);
    if (!node?.isTextblock || !node.firstChild?.isText) return;
    const m = block.text.match(LABEL_AT_START);
    if (!m || !isKnownLabel(fold(m[1]).trim())) return;
    const from = block.pos + 1;
    decorations.push(Decoration.inline(from, from + m[0].length, { class: 'nb-key' }));
  });

  return DecorationSet.create(doc, decorations);
};

export interface PostNotebookOptions {
  /** Năm dùng khi ngày đăng chỉ ghi "dd/mm". */
  year: number;
}

const notebookKey = new PluginKey<DecorationSet>('postNotebook');

export const PostNotebook = Extension.create<PostNotebookOptions>({
  name: 'postNotebook',

  addOptions() {
    return { year: new Date().getFullYear() };
  },

  addProseMirrorPlugins() {
    const { year } = this.options;
    return [
      new Plugin<DecorationSet>({
        key: notebookKey,
        state: {
          init: (_, state) => buildDecorations(state.doc, year),
          apply: (tr, old) => (tr.docChanged ? buildDecorations(tr.doc, year) : old),
        },
        props: {
          decorations: (state) => notebookKey.getState(state),
        },
      }),
    ];
  },
});
