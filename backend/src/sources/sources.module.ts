import { Module } from '@nestjs/common';
import { SourcesService } from './sources.service';
import { SourcesController } from './sources.controller';
import { AgentController } from './agent.controller';
import { SchedulerService } from './scheduler.service';
import { ConnectionsModule } from '../connections/connections.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { FilesModule } from '../files/files.module';

@Module({
  imports: [ConnectionsModule, WorkspacesModule, FilesModule],
  providers: [SourcesService, SchedulerService],
  controllers: [SourcesController, AgentController],
})
export class SourcesModule {}
