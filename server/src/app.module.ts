import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { AppController } from './app.controller';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { PromptsModule } from './prompts/prompts.module';
import { CreditsModule } from './credits/credits.module';
import { OptimizeModule } from './optimize/optimize.module';
import { AdminModule } from './admin/admin.module';
import { GroupsModule } from './groups/groups.module';
import { KpiModule } from './kpi/kpi.module';
import { WorkloadModule } from './workload/workload.module';
import { SettingsModule } from './settings/settings.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
      serveRoot: '/',
    }),
    DatabaseModule,
    AuthModule,
    PromptsModule,
    CreditsModule,
    OptimizeModule,
    AdminModule,
    GroupsModule,
    KpiModule,
    WorkloadModule,
    SettingsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
