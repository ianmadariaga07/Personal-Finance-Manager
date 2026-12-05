import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Card } from './entities/card.entity';
import { User } from '../users/entities/user.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  imports: [TypeOrmModule.forFeature([Card, User, SubAccount])],
  controllers: [CardsController],
  providers: [CardsService],
})
export class CardsModule {}
