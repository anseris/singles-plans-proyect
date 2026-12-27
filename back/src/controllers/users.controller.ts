import { removeFollows } from '../services/follows.js';
import { Follow } from '../models/follow.model.js';
import type { Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { User } from '../models/user.model.js';
import { getContactDecision } from '../services/contact-permission.js';
import { isBlockedBy } from '../services/user-blocks.js';
import { UserBlock } from '../models/user-block.model.js';
import { UserReport } from '../models/user-report.model.js';

interface PublicGroup {
  id: string;
  name: string;
  city: string;
  imageUrl: string;
  status: 'active' | 'cancelled';
}

interface PublicSocialLinks {
  facebook?: string;
  instagram?: string;
  twitter?: string;
  linkedin?: string;
}

interface PublicUser {
  id: string;
  name: string;
  avatarUrl: string;
  location: string;
  aboutMe: string;
  interests: string[];
  memberSince: string;
  followStatus?: 'pending' | 'accepted';
  canContact: boolean;
  isBlockedByMe: boolean;
  isReportedByMe: boolean;
  maritalStatus?: string;
  phone?: string;
  occupation?: string;
  socialLinks?: PublicSocialLinks;
  groups: PublicGroup[];
}

export async function getPublicUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    const user = await User.findOne({ _id: id, deactivatedAt: null })
      .select(
        'name avatarUrl location aboutMe interests showGroups showMaritalStatus showSocialLinks showOccupation phone showPhone showInterests maritalStatus occupation createdAt contactPermission facebookUrl instagramUrl twitterUrl linkedinUrl',
      )
      .lean();
    if (!user) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    let isBlockedByMe = false;
    let isReportedByMe = false;
    if (req.auth?.userId && req.auth.userId !== String(user._id)) {
      const [hiddenByTarget, blockByMe, reportByMe] = await Promise.all([
        isBlockedBy(String(user._id), req.auth.userId),
        UserBlock.exists({ blocker: req.auth.userId, blocked: user._id }),
        UserReport.exists({ reporter: req.auth.userId, reported: user._id, status: 'pending' }),
      ]);
      if (hiddenByTarget) {
        res.status(404).json({ message: 'Usuario no encontrado.' });
        return;
      }
      isBlockedByMe = !!blockByMe;
      isReportedByMe = !!reportByMe;
    }

    const result: PublicUser = {
      id: String(user._id),
      name: user.name,
      avatarUrl: user.avatarUrl ?? '',
      location: user.location ?? '',
      aboutMe: user.aboutMe ?? '',
      interests: user.showInterests === false ? [] : (user.interests ?? []),
      memberSince: user.createdAt ? new Date(user.createdAt).toISOString() : '',
      canContact: false,
      isBlockedByMe,
      isReportedByMe,
      groups: [],
    };

    if (req.auth && req.auth.userId !== String(user._id)) {
      const decision = await getContactDecision(req.auth.userId, user, req.auth.role === 'admin');
      result.canContact = decision.allowed;
      const follow = await Follow.findOne({ follower: req.auth.userId, followed: user._id }).select('status');
      if (follow) result.followStatus = follow.status;
    }

    if (user.showMaritalStatus && user.maritalStatus && user.maritalStatus !== 'prefiero-no-decirlo') {
      result.maritalStatus = user.maritalStatus;
    }

    if (req.auth && !isBlockedByMe && !isReportedByMe && user.showPhone && user.phone) {
      result.phone = user.phone;
    }
    if (user.showOccupation && user.occupation && user.occupation !== 'prefiero-no-decirlo') {
      result.occupation = user.occupation;
    }

    if (user.showSocialLinks) {
      const socialLinks: PublicSocialLinks = {
        facebook: user.facebookUrl ?? '',
        instagram: user.instagramUrl ?? '',
        twitter: user.twitterUrl ?? '',
        linkedin: user.linkedinUrl ?? '',
      };
      if (Object.values(socialLinks).some((url) => url.length > 0)) {
        result.socialLinks = socialLinks;
      }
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

export async function blockUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const targetId = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const viewerId = req.auth?.userId;
    if (!viewerId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!targetId || !mongoose.isValidObjectId(targetId)) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    if (targetId === viewerId) {
      res.status(400).json({ message: 'No puedes bloquearte a ti mismo.' });
      return;
    }
    const target = await User.findOne({ _id: targetId }).select('_id').lean();
    if (!target) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    await UserBlock.updateOne(
      { blocker: viewerId, blocked: targetId },
      { $setOnInsert: { blocker: viewerId, blocked: targetId } },
      { upsert: true },
    );
    await removeFollows(viewerId, targetId);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function unblockUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const targetId = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const viewerId = req.auth?.userId;
    if (!viewerId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!targetId || !mongoose.isValidObjectId(targetId)) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    await UserBlock.deleteOne({ blocker: viewerId, blocked: targetId });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function reportUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const targetId = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const viewerId = req.auth?.userId;
    if (!viewerId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!targetId || !mongoose.isValidObjectId(targetId)) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    if (targetId === viewerId) {
      res.status(400).json({ message: 'No puedes denunciarte a ti mismo.' });
      return;
    }
    const reason = typeof req.body?.['reason'] === 'string' ? req.body['reason'].trim() : '';
    if (!reason) {
      res.status(400).json({ message: 'Indica el motivo de la denuncia.' });
      return;
    }
    if (reason.length > 2000) {
      res.status(400).json({ message: 'El motivo de la denuncia es demasiado largo.' });
      return;
    }
    const target = await User.findOne({ _id: targetId }).select('_id').lean();
    if (!target) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }
    await UserReport.create({
      reporter: viewerId,
      reported: targetId,
      reason,
    });
    await removeFollows(viewerId, targetId);
    res.status(201).json({ message: 'Denuncia enviada. El equipo de administración la revisará.' });
  } catch (error) {
    next(error);
  }
}
