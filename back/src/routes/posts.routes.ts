import { wallSummary } from '../controllers/wall-summary.controller.js';
import { Router } from 'express';
import { activeAccount, requireAuth } from '../middleware/auth.middleware.js';
import {
  addComment, deleteComment, deletePost, listPosts, postInteractions, readPosts, reportComment,
  reportPost, savePost, setReaction, setReunionPreference,
} from '../controllers/posts.controller.js';

const router = Router();
router.use(requireAuth, activeAccount);
router.get('/', listPosts);
router.get('/summary', wallSummary);
router.post('/read', readPosts);
router.patch('/events/:id/reunion-notices', setReunionPreference);
router.post('/', savePost);
router.patch('/:id', savePost);
router.delete('/:id', deletePost);
router.post('/:id/report', reportPost);
router.get('/:id/interactions', postInteractions);
router.post('/:id/comments', addComment);
router.delete('/:id/comments/:commentId', deleteComment);
router.post('/:id/comments/:commentId/report', reportComment);
router.put('/:id/reaction', setReaction);
export default router;
