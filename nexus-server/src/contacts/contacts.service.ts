import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Contact } from './entities/contact.entity';
import { CreateContactDto } from './dto/create-contact.dto';
import { User } from '../users/entities/user.entity';

@Injectable()
export class ContactsService {
  constructor(
    @InjectRepository(Contact)
    private readonly contactRepository: Repository<Contact>,
  ) {}

  async findAll(userId: string) {
    return await this.contactRepository.find({
      where: { user: { id: userId } },
      order: { createdAt: 'DESC' },
    });
  }

  async create(dto: CreateContactDto, userId: string) {
    const alias = dto.alias.trim();
    const beneficiaryName = dto.beneficiaryName.trim();
    const accountNumber = dto.accountNumber?.trim() || null;
    const clabe = dto.clabe?.trim() || null;

    if (!alias) {
      throw new BadRequestException('El alias del contacto es obligatorio');
    }
    if (!beneficiaryName) {
      throw new BadRequestException(
        'El nombre del beneficiario es obligatorio',
      );
    }
    if (!accountNumber && !clabe) {
      throw new BadRequestException(
        'Debes proporcionar un número de tarjeta (16 dígitos) o una cuenta CLABE (18 dígitos)',
      );
    }

    const contact = this.contactRepository.create({
      alias,
      beneficiaryName,
      accountNumber,
      clabe,
      user: { id: userId } as User,
    });

    return await this.contactRepository.save(contact);
  }

  async remove(id: string, userId: string) {
    const contact = await this.contactRepository.findOne({
      where: { id, user: { id: userId } },
    });
    if (!contact) {
      throw new NotFoundException('Contacto no encontrado');
    }
    await this.contactRepository.remove(contact);
    return { message: `Contacto "${contact.alias}" eliminado correctamente` };
  }
}
