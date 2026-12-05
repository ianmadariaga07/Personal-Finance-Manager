import {
  Injectable,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateCredentialsDto } from './dto/update-credentials.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { User } from './entities/user.entity';
import * as argon2 from 'argon2';

@Injectable()
export class UsersService {
  //el logger es para ver los errores bonitos en terminal
  private readonly logger = new Logger('UsersService');

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  private toSafeProfile(user: User) {
    return {
      id: user.id,
      name: user.name,
      lastName: user.lastName,
      nickname: user.nickname ?? '',
      email: user.email,
      avatarUrl: user.avatarUrl ?? null,
      isActive: user.isActive,
      roles: user.roles,
      createdAt: user.createdAt,
    };
  }

  async getMe(userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }
    return this.toSafeProfile(user);
  }

  async updateCredentials(userId: string, dto: UpdateCredentialsDto) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: [
        'id',
        'name',
        'lastName',
        'nickname',
        'email',
        'avatarUrl',
        'password',
        'isActive',
        'roles',
        'createdAt',
      ],
    });

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const isPasswordValid = await argon2.verify(
      user.password,
      dto.currentPassword,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('La contraseña actual es incorrecta');
    }

    const normalizedEmail = dto.email?.trim().toLowerCase();
    const hasEmailChange =
      Boolean(normalizedEmail) && normalizedEmail !== user.email.toLowerCase();
    const hasPasswordChange = Boolean(dto.newPassword?.trim());

    if (!hasEmailChange && !hasPasswordChange) {
      throw new BadRequestException(
        'Indica un correo nuevo o una contraseña nueva para actualizar',
      );
    }

    if (hasEmailChange && normalizedEmail) {
      const existing = await this.userRepository.findOne({
        where: { email: normalizedEmail },
      });
      if (existing && existing.id !== user.id) {
        throw new ConflictException(
          'Ese correo electrónico ya está registrado en otra cuenta',
        );
      }
      user.email = normalizedEmail;
    }

    if (hasPasswordChange && dto.newPassword) {
      user.password = await argon2.hash(dto.newPassword);
    }

    const saved = await this.userRepository.save(user);
    return {
      message: 'Credenciales actualizadas correctamente',
      user: this.toSafeProfile(saved),
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (dto.name !== undefined) {
      const trimmed = dto.name.trim();
      if (!trimmed) {
        throw new BadRequestException('El nombre no puede estar vacío');
      }
      user.name = trimmed;
    }

    if (dto.lastName !== undefined) {
      const trimmed = dto.lastName.trim();
      if (!trimmed) {
        throw new BadRequestException('El apellido no puede estar vacío');
      }
      user.lastName = trimmed;
    }

    if (dto.nickname !== undefined) {
      user.nickname = dto.nickname ? dto.nickname.trim() : '';
    }

    if (dto.avatarUrl !== undefined) {
      if (dto.avatarUrl === null || dto.avatarUrl.trim() === '') {
        user.avatarUrl = null;
      } else {
        const value = dto.avatarUrl.trim();
        const isAllowed =
          value.startsWith('data:image/') ||
          value.startsWith('https://') ||
          value.startsWith('http://');
        if (!isAllowed) {
          throw new BadRequestException(
            'La imagen de perfil debe ser una imagen válida o una URL http(s)',
          );
        }
        user.avatarUrl = value;
      }
    }

    const saved = await this.userRepository.save(user);
    return {
      message: 'Perfil actualizado correctamente',
      user: this.toSafeProfile(saved),
    };
  }

  //METODO CREATE
  async create(createUserDto: CreateUserDto) {
    try {
      const hashPassword = await argon2.hash(createUserDto.password);
      //con el dto limpio el repositorio crea la instancia y la guarda en memoria. Todavia no pasa a la db
      //al usar los tres puntos (...) abrimos el objeto (createUSerDto) y le decimos que la propiedad password
      //la cambie por hashPassword
      //Copiamos un objeto y sobreescribimos una propiedad sin tener que ir linea por linea
      const user = this.userRepository.create({
        ...createUserDto,
        password: hashPassword,
      });
      //guardamos en la db, el repositorio conecta con docker y hace un insert. Aqui se generan los datos faltantes
      await this.userRepository.save(user);
      return user;
    } catch (error) {
      //código 23505 = Unique Violation, correo duplicado en Postgres
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (error.code === '23505') {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        throw new BadRequestException(error.detail);
      }
      this.logger.error(error);
      throw new InternalServerErrorException(
        'Error inesperado, revisa los logs del servidor',
      );
    }
  }

  //METODO DE LECTURA, busca a todos los users
  findAll() {
    return this.userRepository.find();
  }
  //METODO DE LECTURA, busca por su id
  async findOne(id: string) {
    const user = await this.userRepository.findOneBy({ id });
    if (!user) {
      throw new BadRequestException(`El usuario con id ${id} no existe`);
    }
    return user;
  }

  //METODO UPDATE
  async update(id: string, updateUserDto: UpdateUserDto) {
    const user = await this.findOne(id);
    //combina los datos actuales con los nuevos
    const updatedUser = Object.assign(user, updateUserDto);
    return await this.userRepository.save(updatedUser);
  }

  //METODO DELETE
  remove(id: string) {
    return `This action removes a #${id} user`;
  }
}
