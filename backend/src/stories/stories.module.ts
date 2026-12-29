import { Module } from '@nestjs/common';
import { ShortsController, StoriesController } from './stories.controller';
import { StoriesService } from './stories.service';

@Module({
  controllers: [StoriesController, ShortsController],
  providers: [StoriesService],
  exports: [StoriesService],
})
export class StoriesModule {}
