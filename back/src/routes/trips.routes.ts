import { Router } from 'express';
import { getPublicTrip, listPublicTrips } from '../controllers/trips.controller.js';

const router = Router();

router.get('/', listPublicTrips);
router.get('/:id', getPublicTrip);

export default router;
