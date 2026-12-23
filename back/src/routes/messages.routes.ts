import { getEventChat, readEventChat, sendEventMessage } from '../controllers/event-chat.controller.js';
import { Router } from 'express';
import { messageAction } from '../controllers/message-actions.controller.js';
import { groupThread, manageGroup, openGroup, readGroup, sendGroup } from '../controllers/group-chat.controller.js';
import {
  getConversation,
  listConversations,
  markConversationRead,
  sendMessage,
  startConversation,
} from '../controllers/messages.controller.js';
import { activeAccount, requireAuth } from '../middleware/auth.middleware.js';
import { planOptions } from '../services/chat-plans.js';

const router = Router();

router.use(requireAuth);
for (const channel of ['events', 'groups', 'private'] as const) {
  const prefix = channel === 'private' ? '' : '/' + channel;
  const action = messageAction(channel);
  router.patch(prefix + '/:id/messages/:messageId/reaction', action);
  router.delete(prefix + '/:id/messages/:messageId', action);
}
router.get('/', listConversations);
router.get('/plans', activeAccount, planOptions);
router.post('/conversations', startConversation);
router.post('/groups', openGroup);
router.get('/groups/:id', groupThread);
router.patch('/groups/:id', manageGroup);
router.post('/groups/:id/read', readGroup);
router.post('/groups/:id', sendGroup);
router.get('/events/:eventId', getEventChat);
router.post('/events/:eventId/read', readEventChat);
router.post('/events/:eventId', sendEventMessage);
router.get('/:id', getConversation);
router.post('/:id/read', markConversationRead);
router.post('/:id', sendMessage);

export default router;
