import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Transaction, TransactionType } from './entities/transaction.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { Card, CardCategory } from '../cards/entities/card.entity';
import { User } from '../users/entities/user.entity';
import { MailService } from '../mail/mail.service';
import type { TransactionTypeValue } from '../mail/mail.templates';
import { round2 } from '../common/utils/number.utils';
import { syncUserCardsFromSubAccounts } from '../cards/utils/card-sync.utils';

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger('TransactionsService');

  constructor(
      @InjectRepository(SubAccount)
      private readonly subAccountRepository: Repository<SubAccount>,
      @InjectRepository(Transaction)
      private readonly transactionRepository: Repository<Transaction>,
      @InjectRepository(Card)
      private readonly cardRepository: Repository<Card>,
      @InjectRepository(User)
      private readonly userRepository: Repository<User>,
      private readonly dataSource: DataSource,
      private readonly mailService: MailService,
  ) {}

  private async resolveTargetSubAccount(
      manager: EntityManager,
      userId: string,
      subAccountId?: string,
  ): Promise<SubAccount> {
    const subRepo = manager.getRepository(SubAccount);

    if (subAccountId) {
      const found = await subRepo.findOne({
        where: { id: subAccountId, user: { id: userId } },
        relations: ['user'],
      });
      if (!found) {
        throw new NotFoundException('No se ha encontrado la subcuenta');
      }
      return found;
    }

    const first = await subRepo.findOne({
      where: { user: { id: userId } },
      relations: ['user'],
      order: { createdAt: 'ASC' },
    });

    if (first) return first;

    const owner = await manager.getRepository(User).findOneBy({ id: userId });
    if (!owner) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const created = subRepo.create({
      name: 'Cuenta Principal',
      realBalance: 0,
      creditCardDebt: 0,
      user: owner,
    });
    const saved = await subRepo.save(created);
    saved.user = owner;
    return saved;
  }

  private async validateCreditLimitIfActive(
      manager: EntityManager,
      userId: string,
      additionalDebt: number,
  ): Promise<Card | null> {
    const creditCard = await manager.getRepository(Card).findOne({
      where: { user: { id: userId }, category: CardCategory.CREDIT },
    });

    if (!creditCard) {
      return null;
    }

    const allSubAccounts = await manager.getRepository(SubAccount).find({
      where: { user: { id: userId } },
    });
    const currentTotalDebt = round2(
        allSubAccounts.reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
    );
    const creditLimit = round2(Number(creditCard.creditLimit));
    const projectedDebt = round2(currentTotalDebt + additionalDebt);

    if (creditLimit > 0 && projectedDebt > creditLimit) {
      const availableCredit = round2(
          Math.max(0, creditLimit - currentTotalDebt),
      );
      throw new BadRequestException(
          `Crédito disponible insuficiente en ${creditCard.productName}. Disponible: $${availableCredit.toFixed(2)} MXN`,
      );
    }

    return creditCard;
  }

  private normalizeIsCreditCard(
      type: TransactionType,
      isCreditCard?: boolean,
  ): boolean {
    //solo un EXPENSE puede marcarse con tarjeta de credito
    return type === TransactionType.EXPENSE ? Boolean(isCreditCard) : false;
  }

  private applyBalanceRule(
      type: TransactionType,
      isCreditCard: boolean,
      subAccount: SubAccount,
      amount: number,
  ) {
    const currentReal = round2(Number(subAccount.realBalance));
    const currentDebt = round2(Number(subAccount.creditCardDebt));

    if (type === TransactionType.INCOME) {
      subAccount.realBalance = round2(currentReal + amount);
    } else if (type === TransactionType.EXPENSE) {
      //se permite saldo negativo
      subAccount.realBalance = round2(currentReal - amount);
      if (isCreditCard) {
        subAccount.creditCardDebt = round2(currentDebt + amount);
      }
    } else if (type === TransactionType.PAYMENT) {
      if (amount > currentDebt) {
        throw new BadRequestException(
            `El pago ($${amount.toFixed(2)}) supera la deuda de "${subAccount.name}" ($${currentDebt.toFixed(2)} MXN)`,
        );
      }
      subAccount.creditCardDebt = round2(currentDebt - amount);
    } else {
      throw new BadRequestException('Tipo de transacción no válido');
    }
  }

  private revertBalanceRule(transaction: Transaction, subAccount: SubAccount) {
    const amount = round2(Number(transaction.amount));
    const currentReal = round2(Number(subAccount.realBalance));
    const currentDebt = round2(Number(subAccount.creditCardDebt));

    if (transaction.type === TransactionType.INCOME) {
      subAccount.realBalance = round2(currentReal - amount);
    } else if (transaction.type === TransactionType.EXPENSE) {
      subAccount.realBalance = round2(currentReal + amount);
      if (transaction.isCreditCard) {
        subAccount.creditCardDebt = round2(Math.max(0, currentDebt - amount));
      }
    } else if (transaction.type === TransactionType.PAYMENT) {
      subAccount.creditCardDebt = round2(currentDebt + amount);
    } else {
      throw new BadRequestException('Tipo de transacción no válido');
    }
  }

  async create(createTransactionDto: CreateTransactionDto, userId: string) {
    const amount = round2(Number(createTransactionDto.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException(
          'El monto debe ser un número positivo mayor a 0',
      );
    }

    const isCreditCard = this.normalizeIsCreditCard(
        createTransactionDto.type,
        createTransactionDto.isCreditCard,
    );

    const result = await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(Transaction);
      const subRepo = manager.getRepository(SubAccount);
      const cardRepo = manager.getRepository(Card);

      const subAccount = await this.resolveTargetSubAccount(
          manager,
          userId,
          createTransactionDto.subAccountId,
      );

      let resolvedCard: Card | null = null;
      if (createTransactionDto.type === TransactionType.EXPENSE && isCreditCard) {
        resolvedCard = await this.validateCreditLimitIfActive(
            manager,
            userId,
            amount,
        );
      } else if (createTransactionDto.type === TransactionType.PAYMENT) {
        resolvedCard = await cardRepo.findOne({
          where: { user: { id: userId }, category: CardCategory.CREDIT },
        });
      } else {
        resolvedCard = await cardRepo.findOne({
          where: { user: { id: userId }, category: CardCategory.DEBIT },
        });
      }

      this.applyBalanceRule(
          createTransactionDto.type,
          isCreditCard,
          subAccount,
          amount,
      );

      await subRepo.save(subAccount);

      const transaction = txRepo.create({
        amount,
        type: createTransactionDto.type,
        isCreditCard,
        concept: createTransactionDto.concept.trim(),
        description: createTransactionDto.description?.trim() || undefined,
        transactionDate: createTransactionDto.transactionDate
            ? new Date(createTransactionDto.transactionDate)
            : new Date(),
        cardId: resolvedCard?.id ?? null,
        cardLabel: resolvedCard?.productName ?? (isCreditCard ? 'Tarjeta de Crédito' : 'Kyro Débito'),
        destinationAccount:
            createTransactionDto.type === TransactionType.EXPENSE
                ? createTransactionDto.destinationAccount?.trim() || null
                : null,
        destinationLabel:
            createTransactionDto.type === TransactionType.EXPENSE
                ? createTransactionDto.destinationLabel?.trim() || null
                : null,
        subAccount,
      });

      const saved = await txRepo.save(transaction);
      await syncUserCardsFromSubAccounts(manager, userId);

      return {
        transaction: saved,
        owner: subAccount.user,
        subAccountName: subAccount.name,
      };
    });

    //notificacion por correo en segundo plano, sin bloquear la respuesta HTTP
    const owner = result.owner;
    if (owner?.email) {
      void this.mailService
          .sendTransactionAlert({
            to: owner.email,
            recipientName: owner.name || owner.email,
            amount,
            type: result.transaction.type as TransactionTypeValue,
            concept: result.transaction.concept,
            description: result.transaction.description,
            subAccountName: result.subAccountName,
            transactionDate: result.transaction.transactionDate ?? new Date(),
            isCreditCard: result.transaction.isCreditCard,
          })
          .catch((error: unknown) => {
            this.logger.error(
                `No se pudo enviar la alerta de movimiento de la transacción ${result.transaction.id}`,
                error instanceof Error ? error.stack : String(error),
            );
          });
    }

    return result.transaction;
  }

  async findAll(userId: string) {
    return await this.transactionRepository.find({
      where: {
        subAccount: {
          user: { id: userId },
        },
      },
      relations: ['subAccount'],
      order: {
        transactionDate: 'DESC',
      },
    });
  }

  async findOne(id: string, userId: string) {
    const transaction = await this.transactionRepository.findOne({
      where: {
        id,
        subAccount: {
          user: { id: userId },
        },
      },
      relations: ['subAccount'],
    });
    if (!transaction) {
      throw new NotFoundException('No se ha encontrado la transaccion');
    }
    return transaction;
  }

  async update(
      id: string,
      updateTransactionDto: UpdateTransactionDto,
      userId: string,
  ) {
    return await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(Transaction);
      const subRepo = manager.getRepository(SubAccount);
      const cardRepo = manager.getRepository(Card);

      const transaction = await txRepo.findOne({
        where: {
          id,
          subAccount: { user: { id: userId } },
        },
        relations: ['subAccount'],
      });

      if (!transaction) {
        throw new NotFoundException('No se ha encontrado la transaccion');
      }

      if (transaction.cardLabel === 'KyroBox') {
        throw new BadRequestException(
            'Los movimientos de KyroBox se gestionan directamente desde la pestaña de KyroBoxes',
        );
      }

      const originalSubAccount = transaction.subAccount;
      //revertir el impacto previo en la subcuenta original
      this.revertBalanceRule(transaction, originalSubAccount);
      await subRepo.save(originalSubAccount);

      //resolver nuevos valores validados
      const nextType = updateTransactionDto.type ?? transaction.type;
      const nextIsCreditCard = this.normalizeIsCreditCard(
          nextType,
          updateTransactionDto.isCreditCard ?? transaction.isCreditCard,
      );
      const nextAmount = round2(
          Number(updateTransactionDto.amount ?? transaction.amount),
      );
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        throw new BadRequestException(
            'El monto debe ser un número positivo mayor a 0',
        );
      }

      let targetSubAccount = originalSubAccount;
      if (
          updateTransactionDto.subAccountId &&
          updateTransactionDto.subAccountId !== originalSubAccount.id
      ) {
        const found = await subRepo.findOne({
          where: {
            id: updateTransactionDto.subAccountId,
            user: { id: userId },
          },
        });
        if (!found) {
          throw new NotFoundException(
              'La nueva subcuenta seleccionada no existe',
          );
        }
        targetSubAccount = found;
      }

      //validar limite de credito si aplica
      let resolvedCard: Card | null = null;
      if (nextType === TransactionType.EXPENSE && nextIsCreditCard) {
        resolvedCard = await this.validateCreditLimitIfActive(
            manager,
            userId,
            nextAmount,
        );
      } else if (nextType === TransactionType.PAYMENT) {
        resolvedCard = await cardRepo.findOne({
          where: { user: { id: userId }, category: CardCategory.CREDIT },
        });
      } else {
        resolvedCard = await cardRepo.findOne({
          where: { user: { id: userId }, category: CardCategory.DEBIT },
        });
      }

      //aplicar el nuevo impacto y guardar
      this.applyBalanceRule(
          nextType,
          nextIsCreditCard,
          targetSubAccount,
          nextAmount,
      );
      await subRepo.save(targetSubAccount);

      transaction.amount = nextAmount;
      transaction.type = nextType;
      transaction.isCreditCard = nextIsCreditCard;
      transaction.subAccount = targetSubAccount;
      transaction.cardId = resolvedCard?.id ?? null;
      transaction.cardLabel =
          resolvedCard?.productName ??
          (nextIsCreditCard ? 'Tarjeta de Crédito' : 'Kyro Débito');

      if (updateTransactionDto.concept !== undefined) {
        transaction.concept = updateTransactionDto.concept.trim();
      }
      if (updateTransactionDto.description !== undefined) {
        transaction.description = updateTransactionDto.description.trim();
      }
      if (updateTransactionDto.transactionDate !== undefined) {
        transaction.transactionDate = new Date(
            updateTransactionDto.transactionDate,
        );
      }
      if (nextType === TransactionType.EXPENSE) {
        if (updateTransactionDto.destinationAccount !== undefined) {
          transaction.destinationAccount =
              updateTransactionDto.destinationAccount.trim() || null;
        }
        if (updateTransactionDto.destinationLabel !== undefined) {
          transaction.destinationLabel =
              updateTransactionDto.destinationLabel.trim() || null;
        }
      } else {
        transaction.destinationAccount = null;
        transaction.destinationLabel = null;
      }

      const saved = await txRepo.save(transaction);
      await syncUserCardsFromSubAccounts(manager, userId);
      return saved;
    });
  }

  async remove(id: string, userId: string) {
    return await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(Transaction);
      const subRepo = manager.getRepository(SubAccount);

      const transaction = await txRepo.findOne({
        where: {
          id,
          subAccount: { user: { id: userId } },
        },
        relations: ['subAccount'],
      });
      if (!transaction) {
        throw new NotFoundException('No se ha encontrado la transaccion');
      }

      if (transaction.cardLabel === 'KyroBox') {
        throw new BadRequestException(
            'Los movimientos de KyroBox no se eliminan manualmente; retira o deposita desde la pestaña de KyroBoxes',
        );
      }

      const subAccount = transaction.subAccount;
      this.revertBalanceRule(transaction, subAccount);
      await subRepo.save(subAccount);
      await txRepo.softRemove(transaction);
      await syncUserCardsFromSubAccounts(manager, userId);

      return { message: 'Transacción anulada correctamente' };
    });
  }
}