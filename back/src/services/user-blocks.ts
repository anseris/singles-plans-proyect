import mongoose from 'mongoose';
import { UserBlock } from '../models/user-block.model.js';
import { UserReport } from '../models/user-report.model.js';

async function hasPendingReport(reporterId: string, reportedId: string): Promise<boolean> {
  return !!(await UserReport.exists({ reporter: reporterId, reported: reportedId, status: 'pending' }));
}

export async function isBlockedBetween(userA: string, userB: string): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  if (!mongoose.isValidObjectId(userA) || !mongoose.isValidObjectId(userB)) return false;
  const [block, report] = await Promise.all([
    UserBlock.exists({
      $or: [
        { blocker: userA, blocked: userB },
        { blocker: userB, blocked: userA },
      ],
    }),
    UserReport.exists({
      status: 'pending',
      $or: [
        { reporter: userA, reported: userB },
        { reporter: userB, reported: userA },
      ],
    }),
  ]);
  return !!(block || report);
}

export async function isBlockedBy(blockerId: string, blockedId: string): Promise<boolean> {
  if (!blockerId || !blockedId || blockerId === blockedId) return false;
  if (!mongoose.isValidObjectId(blockerId) || !mongoose.isValidObjectId(blockedId)) return false;
  const [block, report] = await Promise.all([
    UserBlock.exists({ blocker: blockerId, blocked: blockedId }),
    hasPendingReport(blockerId, blockedId),
  ]);
  return !!(block || report);
}

/** IDs que el visor no puede ver en absoluto (le bloquearon/denunciaron). */
export async function getHiddenUserIdsForViewer(viewerId: string): Promise<Set<string>> {
  if (!viewerId || !mongoose.isValidObjectId(viewerId)) return new Set();
  const [blocks, reportsAgainstViewer] = await Promise.all([
    UserBlock.find({ blocked: viewerId }).select('blocker').lean(),
    UserReport.find({ reported: viewerId, status: 'pending' }).select('reporter').lean(),
  ]);
  const ids = new Set<string>();
  for (const b of blocks) ids.add(String(b.blocker));
  for (const r of reportsAgainstViewer) ids.add(String(r.reporter));
  return ids;
}

/** IDs que el visor ha bloqueado/denunciado (puede verlos, pero marcados). */
export async function getBlockedByViewerIds(viewerId: string): Promise<Set<string>> {
  if (!viewerId || !mongoose.isValidObjectId(viewerId)) return new Set();
  const [blocks, reportsByViewer] = await Promise.all([
    UserBlock.find({ blocker: viewerId }).select('blocked').lean(),
    UserReport.find({ reporter: viewerId, status: 'pending' }).select('reported').lean(),
  ]);
  const ids = new Set<string>();
  for (const b of blocks) ids.add(String(b.blocked));
  for (const r of reportsByViewer) ids.add(String(r.reported));
  return ids;
}

/** Compatibilidad: todos los IDs con relación de bloqueo/denuncia con el visor. */
export async function getBlockedUserIdsForViewer(viewerId: string): Promise<Set<string>> {
  const [hidden, blockedByViewer] = await Promise.all([
    getHiddenUserIdsForViewer(viewerId),
    getBlockedByViewerIds(viewerId),
  ]);
  return new Set([...hidden, ...blockedByViewer]);
}

export async function getUsersWhoBlocked(blockedId: string): Promise<string[]> {
  if (!blockedId || !mongoose.isValidObjectId(blockedId)) return [];
  const [blocks, reports] = await Promise.all([
    UserBlock.find({ blocked: blockedId }).select('blocker').lean(),
    UserReport.find({ reported: blockedId, status: 'pending' }).select('reporter').lean(),
  ]);
  return [...new Set([...blocks.map((b) => String(b.blocker)), ...reports.map((r) => String(r.reporter))])];
}
