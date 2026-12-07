import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateSubAccountDto } from './dto/create-sub-account.dto';
import { UpdateSubAccountDto } from './dto/update-sub-account.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SubAccount } from './entities/sub-account.entity';
import { round2 } from '../common/utils/number.utils';
import { syncUserCardsFromSubAccounts } from '../cards/utils/card-sync.utils';

@Injectable()
export class SubAccountsService {
  constructor(
      @InjectRepository(SubAccount)
      private readonly subAccountRepository: Repository<SubAccount>,
      private readonly dataSource: DataSource,
  ) {}

  async create(createSubAccountDto: CreateSubAccountDto, userId: string) {
    const trimmedName = createSubAccountDto.name.trim();
    if (trimmedName.length < 2) {
      throw new BadRequestException(
          'El nombre de la subcuenta debe tener al menos 2 caracteres',
      );
    }

    const initialReal = round2(Number(createSubAccountDto.realBalance ?? 0));
    const initialDebt = round2(Number(createSubAccountDto.creditCardDebt ?? 0));

    return await this.dataSource.transaction(async (manager) => {
      const subRepo = manager.getRepository(SubAccount);
      const subAccount = subRepo.create({
        name: trimmedName,
        realBalance: initialReal,
        creditCardDebt: initialDebt,
        user: { id: userId },
      });

      const saved = await subRepo.save(subAccount);
      await syncUserCardsFromSubAccounts(manager, userId);
      return saved;
    });
  }

  async findAll(userId: string) {
    return await this.subAccountRepository.find({
      where: { user: { id: userId } },
      relations: ['user'],
      order: { createdAt: 'ASC' },
    });
  }

  async findOne(id: string, userId: string) {
    const subAccount = await this.subAccountRepository.findOne({
      where: { id, user: { id: userId } },
      relations: ['user'],
    });

    if (!subAccount) {
      throw new NotFoundException(
          'No se ha encontrado la subcuenta o no tienes acceso',
      );
    }
    return subAccount;
  }

  async update(
      id: string,
      updateSubAccountDto: UpdateSubAccountDto,
      userId: string,
  ) {
    return await this.dataSource.transaction(async (manager) => {
      const subRepo = manager.getRepository(SubAccount);
      const subAccount = await subRepo.findOne({
        where: { id, user: { id: userId } },
      });

      if (!subAccount) {
        throw new NotFoundException(
            'No se ha encontrado la subcuenta o no tienes acceso',
        );
      }

      if (updateSubAccountDto.name !== undefined) {
        const trimmed = updateSubAccountDto.name.trim();
        if (trimmed.length < 2) {
          throw new BadRequestException(
              'El nombre de la subcuenta debe tener al menos 2 caracteres',
          );
        }
        subAccount.name = trimmed;
      }

      if (updateSubAccountDto.realBalance !== undefined) {
        subAccount.realBalance = round2(Number(updateSubAccountDto.realBalance));
      }

      if (updateSubAccountDto.creditCardDebt !== undefined) {
        subAccount.creditCardDebt = round2(
            Math.max(0, Number(updateSubAccountDto.creditCardDebt)),
        );
      }

      const saved = await subRepo.save(subAccount);
      await syncUserCardsFromSubAccounts(manager, userId);
      return saved;
    });
  }

  async remove(id: string, userId: string) {
    return await this.dataSource.transaction(async (manager) => {
      const subRepo = manager.getRepository(SubAccount);
      const all = await subRepo.find({
        where: { user: { id: userId } },
      });

      const target = all.find((s) => s.id === id);
      if (!target) {
        throw new NotFoundException('No se ha encontrado la subcuenta');
      }

      if (all.length <= 1) {
        throw new BadRequestException(
            'Debes conservar al menos una subcuenta activa para operar en el sistema',
        );
      }

      if (round2(Number(target.creditCardDebt)) > 0) {
        throw new BadRequestException(
            `No puedes eliminar "${target.name}" mientras tenga deuda de tarjeta pendiente ($${Number(target.creditCardDebt).toFixed(2)} MXN)`,
        );
      }

      const removed = await subRepo.softRemove(target);
      await syncUserCardsFromSubAccounts(manager, userId);
      return removed;
    });
  }
}