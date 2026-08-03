import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: { memberships: { include: { workspace: true } } },
    });
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      isAdmin: u.isAdmin,
      emailVerified: u.emailVerified,
      status: u.status,
      createdAt: u.createdAt,
      workspaces: u.memberships.map((m) => ({
        workspaceId: m.workspaceId,
        workspaceName: m.workspace.name,
        role: m.role,
      })),
    }));
  }

  async listWorkspaces() {
    return this.prisma.workspace.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  private assertNotSelf(callingUserId: string, targetId: string) {
    if (callingUserId === targetId) {
      throw new BadRequestException('You cannot perform this action on your own account');
    }
  }

  private async findUserOrThrow(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  // Deliberately omit passwordHash/verificationToken from anything returned
  // to the client — same rule this codebase already applies to connection
  // secrets (see ConnectionsService.toPublicShape).
  private readonly publicUserSelect = {
    id: true,
    email: true,
    isAdmin: true,
    emailVerified: true,
    status: true,
    createdAt: true,
  } as const;

  async approve(callingUserId: string, targetId: string) {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    return this.prisma.user.update({
      where: { id: targetId },
      data: { status: 'approved' },
      select: this.publicUserSelect,
    });
  }

  async reject(callingUserId: string, targetId: string) {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    return this.prisma.user.update({
      where: { id: targetId },
      data: { status: 'rejected' },
      select: this.publicUserSelect,
    });
  }

  async setStatus(callingUserId: string, targetId: string, status: 'pending' | 'approved' | 'rejected') {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    return this.prisma.user.update({
      where: { id: targetId },
      data: { status },
      select: this.publicUserSelect,
    });
  }

  async setEmailVerified(callingUserId: string, targetId: string, emailVerified: boolean) {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    return this.prisma.user.update({
      where: { id: targetId },
      // Manually flipping this bypasses the verification-link flow entirely,
      // so clear any outstanding token — it should no longer be usable.
      data: { emailVerified, ...(emailVerified ? { verificationToken: null, verificationTokenExpiresAt: null } : {}) },
      select: this.publicUserSelect,
    });
  }

  async remove(callingUserId: string, targetId: string) {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    await this.prisma.user.delete({ where: { id: targetId } });
    return { deleted: true };
  }

  async grantWorkspace(callingUserId: string, targetId: string, workspaceId: string) {
    this.assertNotSelf(callingUserId, targetId);
    await this.findUserOrThrow(targetId);
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundException('Workspace not found');

    return this.prisma.workspaceMember.upsert({
      where: { userId_workspaceId: { userId: targetId, workspaceId } },
      // A user already granted access keeps whatever role they have —
      // re-granting is a no-op, not a downgrade of an existing owner.
      update: {},
      create: { userId: targetId, workspaceId, role: 'member' },
    });
  }

  async revokeWorkspace(callingUserId: string, targetId: string, workspaceId: string) {
    this.assertNotSelf(callingUserId, targetId);
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId: targetId, workspaceId } },
    });
    if (!membership) throw new NotFoundException('Membership not found');
    if (membership.role === 'owner') {
      throw new BadRequestException('Cannot revoke an owner\'s membership from here');
    }
    await this.prisma.workspaceMember.delete({ where: { id: membership.id } });
    return { revoked: true };
  }
}
