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
import { CardsService } from './cards.service';
import { CreateCreditCardDto } from './dto/create-credit-card.dto';
import { UpdateCreditLimitDto } from './dto/update-credit-limit.dto';
import { CreateVirtualCardDto } from './dto/create-virtual-card.dto';

@UseGuards(AuthGuard('jwt'))
@Controller('cards')
export class CardsController {
  constructor(private readonly cardsService: CardsService) {}

  @Get()
  findAll(@Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.cardsService.findAll(user.userId);
  }

  @Post('credit')
  createCreditCard(
    @Body() dto: CreateCreditCardDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.cardsService.createOrConfigureCreditCard(dto, user.userId);
  }

  @Patch('credit/:id/limit')
  updateCreditLimit(
    @Param('id') id: string,
    @Body() dto: UpdateCreditLimitDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.cardsService.updateCreditLimit(id, dto, user.userId);
  }

  @Post('virtual')
  createVirtualCard(
    @Body() dto: CreateVirtualCardDto,
    @Req() req: express.Request,
  ) {
    const user = req.user as { userId: string; email: string };
    return this.cardsService.createVirtualCard(dto, user.userId);
  }

  @Delete('virtual/:id')
  deleteVirtualCard(@Param('id') id: string, @Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.cardsService.deleteVirtualCard(id, user.userId);
  }
}
