import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware.js';
import {
  createEvent,
  createGroupInterest,
  deleteEvent,
  deleteGroup,
  deleteReportedUser,
  dismissReport,
  getPlanSettings,
  listGroupInterests,
  listEvents,
  listGroups,
  listReports,
  messageReportedUser,
  updateEvent,
  updatePlanSettings
} from '../controllers/admin.controller.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/groups', listGroups);
router.delete('/groups/:id', deleteGroup);
router.get('/interests', listGroupInterests);
router.post('/interests', createGroupInterest);
router.get('/plans', getPlanSettings);
router.put('/plans', updatePlanSettings);
router.post('/events', createEvent);
router.get('/events', listEvents);
router.patch('/events/:id', updateEvent);
router.delete('/events/:id', deleteEvent);
router.get('/reports', listReports);
router.post('/reports/:id/dismiss', dismissReport);
router.post('/reports/:id/message', messageReportedUser);
router.post('/reports/:id/delete-user', deleteReportedUser);

export default router;
