import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.middleware.js';
import { unifiedSearch } from '../controllers/search.controller.js';

const router = Router();

router.get('/', optionalAuth, unifiedSearch);

export default router;
