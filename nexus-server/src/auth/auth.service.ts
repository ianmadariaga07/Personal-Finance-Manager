import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { User } from '../users/entities/user.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { Card, CardCategory, CardTier } from '../cards/entities/card.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { MailService } from '../mail/mail.service';
import {
  generateCardNumber,
  generateClabe,
  generateExpirationDate,
} from '../cards/utils/card-generator.utils';

@Injectable()
export class AuthService {
  private readonly logger = new Logger('AuthService');

  constructor(
      @InjectRepository(User)
      private readonly userRepository: Repository<User>,
      private readonly dataSource: DataSource,
      private readonly jwtService: JwtService,
      private readonly mailService: MailService,
  ) {}

  async validateUser(email: string, password: string) {
    const user = await this.userRepository.findOne({
      where: { email },
      select: ['id', 'email', 'password'],
    });

    if (!user) throw new UnauthorizedException();
    const isPasswordValid = await argon2.verify(user.password, password);
    if (!isPasswordValid) throw new UnauthorizedException();

    return user;
  }

  async register(dto: CreateUserDto) {
    try {
      const hash = await argon2.hash(dto.password);

      const savedUser = await this.dataSource.transaction(async (manager) => {
        const userRepo = manager.getRepository(User);
        const subRepo = manager.getRepository(SubAccount);
        const cardRepo = manager.getRepository(Card);

        const user = userRepo.create({
          name: dto.name.trim(),
          lastName: dto.lastName.trim(),
          nickname: dto.nickname?.trim() || undefined,
          email: dto.email.trim().toLowerCase(),
          password: hash,
        });
        const saved = await userRepo.save(user);

        //subcuenta base por defecto en 0.00 para operar desde el primer momento
        const baseSubAccount = subRepo.create({
          name: 'Cuenta Principal',
          realBalance: 0,
          creditCardDebt: 0,
          user: saved,
        });
        await subRepo.save(baseSubAccount);

        //tarjeta de debito base en 0.00
        const holderName =
            `${saved.name ?? ''} ${saved.lastName ?? ''}`.trim() || saved.email;
        const debitCard = cardRepo.create({
          category: CardCategory.DEBIT,
          tier: CardTier.DEBIT,
          productName: 'Kyro Débito',
          cardNumber: generateCardNumber(CardCategory.DEBIT),
          clabe: generateClabe(),
          expirationDate: generateExpirationDate(5),
          holderName,
          creditLimit: 0,
          usedBalance: 0,
          balance: 0,
          user: saved,
        });
        await cardRepo.save(debitCard);

        return saved;
      });

      return { id: savedUser.id, email: savedUser.email };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new BadRequestException('Ese correo ya está registrado');
      }
      throw new InternalServerErrorException(
          'Error inesperado, revisa los logs del servidor',
      );
    }
  }

  login(user: { id: string; email: string }) {
    const payload = {
      email: user.email,
      sub: user.id,
    };

    return this.jwtService.sign(payload);
  }

  async forgotPassword(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepository.findOne({
      where: { email: normalizedEmail },
      select: ['id', 'email', 'password', 'name'],
    });

    if (!user) return null;

    const token = this.jwtService.sign(
        { sub: user.id, email: user.email, purpose: 'reset-password' },
        {
          secret: `${process.env.JWT_SECRET}${user.password}`,
          expiresIn: '15m',
        },
    );

    const frontendUrl = (process.env.FRONTEND_URL ?? 'http://localhost:4200')
        .split(',')[0]
        .trim()
        .replace(/\/+$/, '');
    const resetUrl = `${frontendUrl}/login?resetToken=${encodeURIComponent(token)}`;

    // Envío asíncrono en segundo plano: nunca bloquea ni rompe la respuesta HTTP
    void this.mailService
        .sendPasswordReset({
          to: user.email,
          recipientName: user.name || user.email,
          resetUrl,
          token,
          expiresInMinutes: 15,
        })
        .catch((error: unknown) => {
          this.logger.error(
              `No se pudo enviar el correo de recuperación a ${user.email}`,
              error instanceof Error ? error.stack : String(error),
          );
        });

    return token;
  }

  async resetPassword(token: string, newPassword: string) {
    const cleanToken = token?.trim();
    if (!cleanToken) {
      throw new BadRequestException('Enlace de recuperación inválido.');
    }

    const decoded = this.jwtService.decode(cleanToken) as {
      sub?: string;
      email?: string;
      purpose?: string;
    } | null;

    if (!decoded?.sub || decoded.purpose !== 'reset-password') {
      throw new BadRequestException(
          'El enlace de recuperación es inválido o está corrupto.',
      );
    }

    const user = await this.userRepository.findOne({
      where: { id: decoded.sub },
      select: ['id', 'email', 'password', 'name'],
    });

    if (!user) {
      throw new BadRequestException(
          'El enlace de recuperación es inválido o ha expirado.',
      );
    }

    try {
      const verified = this.jwtService.verify<{
        sub: string;
        email: string;
        purpose: string;
      }>(cleanToken, {
        secret: `${process.env.JWT_SECRET}${user.password}`,
      });

      if (verified.purpose !== 'reset-password' || verified.sub !== user.id) {
        throw new BadRequestException('Token de recuperación no válido.');
      }
    } catch {
      throw new BadRequestException(
          'El enlace de recuperación ya expiró o ya fue utilizado. Solicita uno nuevo.',
      );
    }

    const hashedPassword = await argon2.hash(newPassword);
    await this.userRepository.update(user.id, { password: hashedPassword });

    this.logger.log(`Contraseña restablecida correctamente para ${user.email}`);

    return {
      message:
          'Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.',
    };
  }
}