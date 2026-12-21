import { setReunionPreference } from '../controllers/posts.controller.js';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { activeAccount, addComment, deleteComment, deletePost, listPosts, postInteractions, reportComment, reportPost, savePost, setReaction } from '../controllers/posts.controller.js';

const router = Router();
router.use(requireAuth, activeAccount);
router.get('/', listPosts);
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
