import { Module } from '@nestjs/common';
import { DataService } from './data.service';
import { DataController } from './data.controller';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { UnitsModule } from '../units/units.module';

@Module({
  imports: [WorkspacesModule, UnitsModule],
  providers: [DataService],
  controllers: [DataController],
})
export class DataModule {}
