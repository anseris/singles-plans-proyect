import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { activeAccount, deletePost, listPosts, reportPost, savePost } from '../controllers/posts.controller.js';

const router = Router();
router.use(requireAuth, activeAccount);
router.get('/', listPosts);
router.post('/', savePost);
router.patch('/:id', savePost);
router.delete('/:id', deletePost);
router.post('/:id/report', reportPost);
export default router;
