import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import express from 'express';
import { ContactsService } from './contacts.service';
import { CreateContactDto } from './dto/create-contact.dto';

@UseGuards(AuthGuard('jwt'))
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get()
  findAll(@Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.contactsService.findAll(user.userId);
  }

  @Post()
  create(@Body() dto: CreateContactDto, @Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.contactsService.create(dto, user.userId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: express.Request) {
    const user = req.user as { userId: string; email: string };
    return this.contactsService.remove(id, user.userId);
  }
}
