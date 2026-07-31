import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CreateSavedViewDto } from './dto/create-saved-view.dto';

@Injectable()
export class SavedViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async create(userId: string, workspaceId: string, dto: CreateSavedViewDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    return this.prisma.savedView.create({
      data: {
        workspaceId,
        name: dto.name,
        config: dto.config as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async findAllForWorkspace(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    return this.prisma.savedView.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } });
  }

  private async findOwnedView(userId: string, workspaceId: string, viewId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const view = await this.prisma.savedView.findUnique({ where: { id: viewId } });
    if (!view || view.workspaceId !== workspaceId) {
      throw new NotFoundException('Saved view not found');
    }
    return view;
  }

  async findOne(userId: string, workspaceId: string, viewId: string) {
    return this.findOwnedView(userId, workspaceId, viewId);
  }

  async remove(userId: string, workspaceId: string, viewId: string) {
    await this.findOwnedView(userId, workspaceId, viewId);
    await this.prisma.savedView.delete({ where: { id: viewId } });
    return { deleted: true };
  }
}
