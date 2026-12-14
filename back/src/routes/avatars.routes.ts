import { Router } from 'express';
import { listAvatarOptions } from '../controllers/avatar.controller.js';

const router = Router();

router.get('/', listAvatarOptions);

export default router;
