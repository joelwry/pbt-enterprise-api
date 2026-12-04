import { User } from '@/modules/users/schemas/User.schema';
import { NotFoundError, ConflictError } from '@/core/errors/AppError';

export async function reactivateMember(id: string) {
  const user = await User.findOne({ _id: id, role: 'member', deletedAt: { $exists: true } });
  if (!user) {
    const active = await User.findOne({ _id: id, role: 'member' });
    if (!active) throw new NotFoundError('Member not found');
    if (active.isActive) throw new ConflictError('Member is already active');
  }
  const updated = await User.findOneAndUpdate(
    { _id: id, role: 'member' },
    { $set: { isActive: true }, $unset: { deletedAt: '' } },
    { new: true, runValidators: true }
  );
  if (!updated) throw new NotFoundError('Member not found');
  return updated;
}
