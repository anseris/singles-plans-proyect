import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { User } from '../models/user.model.js';
import { isBlockedBetween } from '../services/user-blocks.js';
import { rooms } from './event-chat.controller.js';
import { access } from './group-chat.controller.js';

type Channel = 'private' | 'events' | 'groups';
type Listener = (actor: string) => void;
const listeners = new Map<string, Set<Listener>>();

function key(channel: Channel, req: AuthenticatedRequest) {
  return channel + ':' + String(req.params['id'] ?? req.params['eventId']).toLowerCase();
}

// Las señales solo invalidan el hilo. El contenido siempre pasa por el GET autorizado.
export function notifyThread(channel: Channel) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const room = key(channel, req);
    const actor = req.auth!.userId;
    res.once('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        for (const listener of listeners.get(room) ?? []) listener(actor);
      }
    });
    next();
  };
}

async function allowed(channel: Channel, req: AuthenticatedRequest) {
  const id = String(req.params['id']);
  const user = req.auth!.userId;
  if (!/^[a-f0-9]{24}$/i.test(id)) return false;
  if (channel === 'events') return !!(await rooms(user, id))[0];
  if (channel === 'groups') {
    const context = await access(req);
    return !!context && !await isBlockedBetween(user, String(context.group.createdBy));
  }
  const room = await ChatConversation.findOne({ _id: id, participants: user, group: null })
    .select('participants').lean();
  const other = room?.participants.find(p => !p.equals(user));
  if (!other || await isBlockedBetween(user, String(other))) return false;
  return await User.countDocuments({ _id: { $in: [user, other] }, deactivatedAt: null }) === 2;
}

export function streamThread(channel: Channel) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const until = (req.auth!.expiresAt ?? 0) * 1000;
    if (Date.now() >= until || !await allowed(channel, req)) {
      res.status(403).json({ message: 'No tienes acceso a esta conversación.' });
      return;
    }
    if (res.destroyed) return;
    const room = key(channel, req);
    const subscribers = listeners.get(room) ?? new Set<Listener>();
    listeners.set(room, subscribers);
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    let closed = false;
    let checking = false;
    const pending = new Set<string>();
    const stop = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(expiration);
      subscribers.delete(change);
      if (!subscribers.size) listeners.delete(room);
    };
    const revoke = () => {
      stop();
      res.end('data: revoked\n\n');
    };
    async function check() {
      if (checking || closed) return;
      checking = true;
      const actors = [...pending];
      pending.clear();
      try {
        const authorized = await allowed(channel, req);
        if (closed) return;
        if (!authorized || Date.now() >= until) return revoke();
        let changed = false;
        for (const actor of actors) {
          if (!await isBlockedBetween(req.auth!.userId, actor)) {
            changed = true;
            break;
          }
        }
        // Un cambio de una persona bloqueada tampoco debe producir un latido observable.
        if (actors.length && !changed) return;
        if (!closed && !res.write(changed ? 'data: changed\n\n' : ': ping\n\n')) {
          stop();
          res.end();
        }
      } catch {
        stop();
        res.end();
      } finally {
        checking = false;
        if (pending.size && !closed) void check();
      }
    }
    function change(actor: string) {
      if (actor === req.auth!.userId) return;
      pending.add(actor);
      void check();
    }
    const heartbeat = setInterval(check, 15_000);
    // Las sesiones recordadas pueden superar el límite de setTimeout de Node.
    const expiration = setTimeout(() => {
      if (Date.now() >= until) revoke();
      else { stop(); res.end(); }
    }, Math.min(until - Date.now(), 2_147_483_647));
    res.once('close', stop);
    res.once('error', stop);
    subscribers.add(change);
    res.write('data: ready\n\n');
  };
}
