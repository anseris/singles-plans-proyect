import { getEventChat, readEventChat, sendEventMessage } from '../controllers/event-chat.controller.js';
import { Router } from 'express';
import {
  getConversation,
  listConversations,
  markConversationRead,
  sendMessage,
  startConversation,
} from '../controllers/messages.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.use(requireAuth);
router.get('/', listConversations);
router.post('/conversations', startConversation);
router.get('/events/:eventId', getEventChat);
router.post('/events/:eventId/read', readEventChat);
router.post('/events/:eventId', sendEventMessage);
router.get('/:id', getConversation);
router.post('/:id/read', markConversationRead);
router.post('/:id', sendMessage);

export default router;
