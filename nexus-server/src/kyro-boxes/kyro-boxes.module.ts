import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KyroBox } from './entities/kyro-box.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { KyroBoxesController } from './kyro-boxes.controller';
import { KyroBoxesService } from './kyro-boxes.service';

@Module({
  imports: [TypeOrmModule.forFeature([KyroBox, SubAccount])],
  controllers: [KyroBoxesController],
  providers: [KyroBoxesService],
})
export class KyroBoxesModule {}
