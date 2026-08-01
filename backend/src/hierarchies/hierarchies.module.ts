import { Module } from '@nestjs/common';
import { HierarchiesService } from './hierarchies.service';
import { HierarchiesController } from './hierarchies.controller';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [WorkspacesModule],
  providers: [HierarchiesService],
  controllers: [HierarchiesController],
  exports: [HierarchiesService],
})
export class HierarchiesModule {}
