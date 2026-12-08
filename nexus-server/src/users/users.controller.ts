import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateCredentialsDto } from './dto/update-credentials.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AuthGuard } from '@nestjs/passport';
import express from 'express';

type AuthenticatedRequest = express.Request & {
  user: { userId: string; email: string };
};

@UseGuards(AuthGuard('jwt'))
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getMe(@Req() req: AuthenticatedRequest) {
    return this.usersService.getMe(req.user.userId);
  }

  @Patch('me/credentials')
  updateCredentials(
      @Req() req: AuthenticatedRequest,
      @Body() dto: UpdateCredentialsDto,
  ) {
    return this.usersService.updateCredentials(req.user.userId, dto);
  }

  @Patch('me/profile')
  updateProfile(
      @Req() req: AuthenticatedRequest,
      @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(req.user.userId, dto);
  }

  // Bloqueado: el alta de usuarios debe pasar exclusivamente por /api/auth/register
  @Post()
  create() {
    throw new ForbiddenException(
        'Usa el endpoint público /api/auth/register para crear cuentas.',
    );
  }

  // OWASP A01: nunca exponer el padrón completo de usuarios; solo devuelve el perfil propio
  @Get()
  async findAll(@Req() req: AuthenticatedRequest) {
    const me = await this.usersService.getMe(req.user.userId);
    return [me];
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (id !== req.user.userId) {
      throw new ForbiddenException(
          'No tienes permiso para consultar otra cuenta.',
      );
    }
    return this.usersService.getMe(req.user.userId);
  }

  @Patch(':id')
  update(
      @Param('id') id: string,
      @Body() updateUserDto: UpdateUserDto,
      @Req() req: AuthenticatedRequest,
  ) {
    if (id !== req.user.userId) {
      throw new ForbiddenException(
          'No tienes permiso para modificar otra cuenta.',
      );
    }
    return this.usersService.update(id, updateUserDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (id !== req.user.userId) {
      throw new ForbiddenException(
          'No tienes permiso para eliminar otra cuenta.',
      );
    }
    return this.usersService.remove(id);
  }
}