import { User } from '@/modules/users/schemas/User.schema';
import { Types } from 'mongoose';
import { NotFoundError, ConflictError } from '@/core/errors/AppError';

/** Restore a soft-deleted member without Mongoose's normal soft-delete query filter. */
export async function reactivateMember(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new NotFoundError('Member not found');
  const result = await User.collection.updateOne(
    { _id: new Types.ObjectId(id), role: 'member', deletedAt: { $exists: true } },
    { $set: { isActive: true }, $unset: { deletedAt: '', activeSessionId: '' } }
  );
  if (result.matchedCount === 1) {
    const restored = await User.findById(id);
    if (restored) return restored;
  }
  const visible = await User.findOne({ _id: id, role: 'member' });
  if (!visible) throw new NotFoundError('Member not found');
  if (visible.isActive) throw new ConflictError('Member is already active');
  visible.isActive = true;
  visible.activeSessionId = undefined;
  await visible.save();
  return visible;
}
