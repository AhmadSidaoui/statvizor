import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { ConnectionsModule } from './connections/connections.module';
import { SourcesModule } from './sources/sources.module';
import { DataModule } from './data/data.module';
import { FilesModule } from './files/files.module';
import { SavedViewsModule } from './saved-views/saved-views.module';
import { UnitsModule } from './units/units.module';
import { HierarchiesModule } from './hierarchies/hierarchies.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    WorkspacesModule,
    ConnectionsModule,
    SourcesModule,
    DataModule,
    FilesModule,
    SavedViewsModule,
    UnitsModule,
    HierarchiesModule,
    AdminModule,
  ],
})
export class AppModule {}
