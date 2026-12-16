import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { PlanSettings } from '../models/plan-settings.model.js';

export async function simulatedCreationFee(input: Record<string, unknown>, userId: string): Promise<number> {
  if (input['simulatedCreationPayment'] !== true) return 0;
  const group = await Group.findOne({
    _id: input['groupId'], createdBy: userId, plan: 'standard', status: 'active',
  }).select('_id');
  if (!group) return 0;
  const [settings, count] = await Promise.all([
    PlanSettings.findOne({ key: 'group-plans' }).lean(),
    Event.countDocuments({ group: group._id }),
  ]);
  if (count < (settings?.standardFreeEvents ?? 3)) return 0;
  return Math.round((settings?.standardPrice ?? 2) * 100) / 100;
}
