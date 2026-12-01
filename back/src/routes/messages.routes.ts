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
router.get('/:id', getConversation);
router.post('/:id/read', markConversationRead);
router.post('/:id', sendMessage);

export default router;
