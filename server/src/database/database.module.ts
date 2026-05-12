import { Global, Module, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';

@Global()
@Module({
  providers: [
    {
      provide: 'PG_POOL',
      useFactory: () =>
        new Pool({ connectionString: process.env.DATABASE_URL }),
    },
  ],
  exports: ['PG_POOL'],
})
export class DatabaseModule implements OnModuleInit {
  constructor() {}

  async onModuleInit() {
    const { initDB } = require('./init-db');
    await initDB();
  }
}
