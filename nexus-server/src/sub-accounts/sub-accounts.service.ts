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
import { Transaction } from '../transactions/entities/transaction.entity';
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
    const name = createSubAccountDto.name?.trim();
    if (!name || name.length < 2) {
      throw new BadRequestException(
          'El nombre de la subcuenta debe tener al menos 2 caracteres',
      );
    }

    const initialReal = round2(Number(createSubAccountDto.realBalance ?? 0));
    if (!Number.isFinite(initialReal) || initialReal < 0) {
      throw new BadRequestException(
          'El saldo inicial de la subcuenta debe ser mayor o igual a $0.00',
      );
    }

    return await this.dataSource.transaction(async (manager) => {
      const subRepo = manager.getRepository(SubAccount);
      const subAccount = subRepo.create({
        name,
        realBalance: initialReal,
        creditCardDebt: 0,
        user: { id: userId },
      });

      const saved = await subRepo.save(subAccount);
      await syncUserCardsFromSubAccounts(manager, userId);
      return saved;
    });
  }

  async findAll(userId: string) {
    return await this.subAccountRepository.find({
      where: {
        user: { id: userId },
      },
      relations: ['user'],
      order: {
        createdAt: 'ASC',
      },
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
        if (trimmed.length < 2 || trimmed.length > 40) {
          throw new BadRequestException(
              'El nombre de la subcuenta debe tener entre 2 y 40 caracteres',
          );
        }
        subAccount.name = trimmed;
      }

      const saved = await subRepo.save(subAccount);
      await syncUserCardsFromSubAccounts(manager, userId);
      return saved;
    });
  }

  async remove(id: string, userId: string, targetSubAccountId?: string) {
    return await this.dataSource.transaction(async (manager) => {
      const subRepo = manager.getRepository(SubAccount);
      const txRepo = manager.getRepository(Transaction);

      const userSubAccounts = await subRepo.find({
        where: { user: { id: userId } },
      });

      const source = userSubAccounts.find((s) => s.id === id);
      if (!source) {
        throw new NotFoundException(
            'No se ha encontrado la subcuenta o no tienes acceso',
        );
      }

      if (userSubAccounts.length <= 1) {
        throw new BadRequestException(
            'Debes conservar al menos una subcuenta activa en tu perfil.',
        );
      }

      const sourceReal = round2(Number(source.realBalance));
      const sourceDebt = round2(Number(source.creditCardDebt));
      const cleanTargetId = targetSubAccountId?.trim();

      if (cleanTargetId) {
        // CAMINO 1: Transferir saldo, deuda e historial a otra subcuenta
        if (cleanTargetId === source.id) {
          throw new BadRequestException(
              'La subcuenta destino debe ser diferente a la que vas a eliminar.',
          );
        }

        const target = userSubAccounts.find((s) => s.id === cleanTargetId);
        if (!target) {
          throw new NotFoundException(
              'La subcuenta destino seleccionada no existe o no te pertenece.',
          );
        }

        target.realBalance = round2(Number(target.realBalance) + sourceReal);
        target.creditCardDebt = round2(
            Number(target.creditCardDebt) + sourceDebt,
        );
        await subRepo.save(target);

        // Reasignar todo el historial de transacciones a la subcuenta destino
        await txRepo.update(
            { subAccount: { id: source.id } },
            { subAccount: { id: target.id } },
        );

        source.realBalance = 0;
        source.creditCardDebt = 0;
        await subRepo.save(source);
        await subRepo.softRemove(source);
        await syncUserCardsFromSubAccounts(manager, userId);

        return {
          message: `Subcuenta "${source.name}" eliminada. Su saldo, deuda e historial se transfirieron a "${target.name}".`,
          mode: 'transfer',
          targetSubAccountName: target.name,
        };
      }

      // CAMINO 2: Descartar saldo e historial (solo permitido sin deuda activa en TDC)
      if (sourceDebt > 0) {
        throw new BadRequestException(
            `No puedes descartar "${source.name}" porque tiene una deuda activa en tarjeta de crédito ($${sourceDebt.toFixed(2)} MXN). Transfiérela a otra subcuenta o liquídala primero.`,
        );
      }

      await txRepo.softDelete({ subAccount: { id: source.id } });

      source.realBalance = 0;
      source.creditCardDebt = 0;
      await subRepo.save(source);
      await subRepo.softRemove(source);
      await syncUserCardsFromSubAccounts(manager, userId);

      return {
        message: `Subcuenta "${source.name}", su saldo y su historial fueron eliminados.`,
        mode: 'discard',
      };
    });
  }
}