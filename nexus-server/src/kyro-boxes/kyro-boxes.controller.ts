import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import express from 'express';
import { KyroBoxesService } from './kyro-boxes.service';
import { CreateKyroBoxDto } from './dto/create-kyro-box.dto';
import { MoveKyroBoxFundsDto } from './dto/move-kyro-box-funds.dto';
import { FreezeKyroBoxDto } from './dto/freeze-kyro-box.dto';

@UseGuards(AuthGuard('jwt'))
@Controller('kyro-boxes')
export class KyroBoxesController {
  constructor(private readonly kyroBoxesService: KyroBoxesService) {}

  @Get()
  findAll(@Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.findAll(user.userId);
  }

  @Post()
  create(@Body() dto: CreateKyroBoxDto, @Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.create(dto, user.userId);
  }

  @Post(':id/deposit')
  deposit(
    @Param('id') id: string,
    @Body() dto: MoveKyroBoxFundsDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.deposit(id, dto, user.userId);
  }

  @Post(':id/withdraw')
  withdraw(
    @Param('id') id: string,
    @Body() dto: MoveKyroBoxFundsDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.withdraw(id, dto, user.userId);
  }

  @Patch(':id/freeze')
  freeze(
    @Param('id') id: string,
    @Body() dto: FreezeKyroBoxDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.freeze(id, dto, user.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.kyroBoxesService.remove(id, user.userId);
  }
}
