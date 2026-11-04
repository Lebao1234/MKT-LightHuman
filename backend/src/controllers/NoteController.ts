import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import { validBody, validQuery } from '../middlewares/validate';
import { prisma } from '../config/db';
import { parseId } from '../helpers/parseId';
import { badRequest, forbidden, notFound } from '../helpers/http';
import { isManagerOrOwner } from '../helpers/permissions';
import { MentionTarget, syncNoteMentions } from '../helpers/notifyMentions';
import { USER_MINIMAL_SELECT } from '../helpers/userSelect';
import { MSG } from '../constants/messages';
import type { CreateNoteInput, ListNotesQuery, UpdateNoteInput } from '../schemas/media';

/**
 * Ghi chú timeline trên bài đăng hoặc chiến dịch.
 *
 * Mọi tài khoản đã duyệt xem và viết được ghi chú (bài đăng, chiến dịch là dữ
 * liệu chung của team). Sửa / xoá: chỉ người viết hoặc admin.
 */

const noteInclude = { writer: { select: USER_MINIMAL_SELECT } };

const resolveTarget = async (ref: { post_id?: number | null; campaign_id?: number | null }): Promise<MentionTarget> => {
  if (ref.post_id) {
    const post = await prisma.post.findUnique({ where: { id: ref.post_id }, select: { id: true, title: true } });
    if (!post) throw notFound('Không tìm thấy bài đăng.');
    return { type: 'post', id: post.id, title: post.title };
  }
  if (ref.campaign_id) {
    const campaign = await prisma.campaign.findUnique({ where: { id: ref.campaign_id }, select: { id: true, name: true } });
    if (!campaign) throw notFound('Không tìm thấy chiến dịch.');
    return { type: 'campaign', id: campaign.id, title: campaign.name };
  }
  throw badRequest(MSG.NOTE_MISSING_FIELDS);
};

const loadOwnNote = async (user: { id: number; role: string }, rawId: string) => {
  const id = parseId(rawId);
  if (id === null) throw badRequest('ID ghi chú không hợp lệ.');

  const note = await prisma.exchange.findUnique({ where: { id } });
  if (!note) throw notFound(MSG.NOTE_NOT_FOUND);
  if (!isManagerOrOwner(user, note.writer_id)) throw forbidden(MSG.NOTE_FORBIDDEN);
  return note;
};

export const list = async (req: AuthRequest, res: Response) => {
  const { post_id, campaign_id } = validQuery<ListNotesQuery>(req);

  const notes = await prisma.exchange.findMany({
    where:   post_id ? { post_id } : { campaign_id },
    include: noteInclude,
    orderBy: { created_at: 'desc' },
    take:    500,
  });

  res.json(notes);
};

export const create = async (req: AuthRequest, res: Response) => {
  const author = req.user!;
  const data = validBody<CreateNoteInput>(req);
  const target = await resolveTarget(data);

  const note = await prisma.exchange.create({
    data: {
      post_id:     target.type === 'post' ? target.id : null,
      campaign_id: target.type === 'campaign' ? target.id : null,
      writer_id:   author.id,
      content:     data.content,
    },
    include: noteInclude,
  });

  await syncNoteMentions({ noteId: note.id, content: note.content, author, target });

  res.status(201).json(note);
};

export const update = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const existing = await loadOwnNote(user, req.params.id);
  const { content } = validBody<UpdateNoteInput>(req);

  const note = await prisma.exchange.update({
    where:   { id: existing.id },
    data:    { content },
    include: noteInclude,
  });

  // Chỉ báo cho người MỚI được tag; nội dung không đổi thì không ai bị báo lại
  if (content !== existing.content) {
    const target = await resolveTarget(existing);
    await syncNoteMentions({ noteId: note.id, content, author: user, target });
  }

  res.json(note);
};

export const remove = async (req: AuthRequest, res: Response) => {
  const note = await loadOwnNote(req.user!, req.params.id);
  // note_mentions của ghi chú xoá theo nhờ onDelete: Cascade
  await prisma.exchange.delete({ where: { id: note.id } });
  res.json({ message: MSG.NOTE_DELETED });
};

// Danh sách người có thể tag: mọi tài khoản đã duyệt trừ chính mình. Ai cũng
// xem được bài đăng và chiến dịch, nên không cần lọc theo đối tượng.
export const mentionable = async (req: AuthRequest, res: Response) => {
  const users = await prisma.user.findMany({
    where:   { approved: true, id: { not: req.user!.id } },
    select:  { id: true, name: true, role: true, avatar_url: true },
    orderBy: { name: 'asc' },
  });

  res.json(users.map((u) => ({ ...u, tag: u.name?.replace(/ /g, '_') ?? '' })));
};
