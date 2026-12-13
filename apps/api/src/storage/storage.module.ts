import { Global, Module } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { ENV, type Env } from '../config/env.js';
import { FileStorage } from './file-storage.js';
import { LocalFileStorage } from './local-file-storage.js';
import { S3FileStorage } from './s3-file-storage.js';

@Global()
@Module({
  providers: [
    {
      provide: FileStorage,
      inject: [ENV],
      useFactory: (env: Env): FileStorage =>
        env.STORAGE_DRIVER === 's3'
          ? new S3FileStorage(
              new S3Client({ region: env.S3_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_FORCE_PATH_STYLE }),
              env.S3_BUCKET!,
            )
          : new LocalFileStorage(env.STORAGE_DIR),
    },
  ],
  exports: [FileStorage],
})
export class StorageModule {}
