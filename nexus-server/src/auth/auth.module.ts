import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module';
import { User } from '../users/entities/user.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { Card } from '../cards/entities/card.entity';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;

        if (!secret) {
          throw new Error('Falta JWT_SECRET en las variables de entorno');
        }

        return {
          secret,
          signOptions: { expiresIn: '1d' },
        };
      },
    }),
    UsersModule,
    TypeOrmModule.forFeature([User, SubAccount, Card]),
    MailModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
})
export class AuthModule {}