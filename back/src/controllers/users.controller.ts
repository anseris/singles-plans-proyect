import type { Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { User } from '../models/user.model.js';
import { getContactDecision } from '../services/contact-permission.js';

interface PublicGroup {
  id: string;
  name: string;
  city: string;
  imageUrl: string;
  status: 'active' | 'cancelled';
}

interface PublicUser {
  id: string;
  name: string;
  avatarUrl: string;
  location: string;
  aboutMe: string;
  interests: string[];
  memberSince: string;
  canContact: boolean;
  maritalStatus?: string;
  groups: PublicGroup[];
}

export async function getPublicUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const user = await User.findById(id)
      .select('name avatarUrl location aboutMe interests showGroups showMaritalStatus maritalStatus createdAt contactPermission')
      .lean();
    if (!user) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const result: PublicUser = {
      id: String(user._id),
      name: user.name,
      avatarUrl: user.avatarUrl ?? '',
      location: user.location ?? '',
      aboutMe: user.aboutMe ?? '',
      interests: user.interests ?? [],
      memberSince: user.createdAt ? new Date(user.createdAt).toISOString() : '',
      canContact: false,
      groups: [],
    };

    if (req.auth && req.auth.userId !== String(user._id)) {
      const decision = await getContactDecision(req.auth.userId, user);
      result.canContact = decision.allowed;
    }

    if (user.showMaritalStatus && user.maritalStatus && user.maritalStatus !== 'prefiero-no-decirlo') {
      result.maritalStatus = user.maritalStatus;
    }

    if (user.showGroups) {
      const memberships = await GroupMembership.find({ user: user._id })
        .populate('group', 'name city imageUrl status')
        .limit(30)
        .lean();
      result.groups = memberships
        .map((membership) => membership.group as unknown as PublicGroup & { _id: mongoose.Types.ObjectId } | null)
        .filter((group): group is PublicGroup & { _id: mongoose.Types.ObjectId } => !!group)
        .map((group) => ({
          id: String(group._id),
          name: group.name,
          city: group.city ?? '',
          imageUrl: group.imageUrl ?? '',
          status: group.status === 'cancelled' ? 'cancelled' : 'active',
        }));
    }

    res.json(result);
  } catch (error) {
    next(error);
  }
}
