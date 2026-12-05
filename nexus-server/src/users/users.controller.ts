import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Req,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateCredentialsDto } from './dto/update-credentials.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AuthGuard } from '@nestjs/passport';
import express from 'express';

@UseGuards(AuthGuard('jwt'))
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getMe(@Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.usersService.getMe(user.userId);
  }

  @Patch('me/credentials')
  updateCredentials(
    @Req() req: express.Request,
    @Body() dto: UpdateCredentialsDto,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.usersService.updateCredentials(user.userId, dto);
  }

  @Patch('me/profile')
  updateProfile(@Req() req: express.Request, @Body() dto: UpdateProfileDto) {
    const user = req.user as { userId: string; email: string };
    return this.usersService.updateProfile(user.userId, dto);
  }

  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.usersService.create(createUserDto);
  }

  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.usersService.update(id, updateUserDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
