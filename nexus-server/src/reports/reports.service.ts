import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Workbook } from 'exceljs';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import {
  Transaction,
  TransactionType,
} from '../transactions/entities/transaction.entity';

const MONEY_FORMAT = '"$"#,##0.00';

const TYPE_LABELS: Record<TransactionType, string> = {
  [TransactionType.INCOME]: 'Ingreso',
  [TransactionType.EXPENSE]: 'Gasto',
  [TransactionType.PAYMENT]: 'Pago',
};

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(SubAccount)
    private readonly subAccountRepository: Repository<SubAccount>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  async generateExcel(userId: string): Promise<Buffer> {
    //siempre filtramos por el usuario del token, nunca por un id que mande el cliente
    const subAccounts = await this.subAccountRepository.find({
      where: { user: { id: userId } },
      order: { name: 'ASC' },
    });

    const transactions = await this.transactionRepository.find({
      where: { subAccount: { user: { id: userId } } },
      relations: ['subAccount'],
      order: { transactionDate: 'DESC' },
    });

    const workbook = new Workbook();

    //HOJA 1: estado de cuenta por subcuenta
    const summary = workbook.addWorksheet('Estado de cuenta');
    summary.columns = [
      { header: 'Subcuenta', key: 'name', width: 30 },
      { header: 'Saldo real', key: 'realBalance', width: 18 },
      { header: 'Deuda de tarjeta', key: 'creditCardDebt', width: 20 },
      { header: 'Total', key: 'total', width: 18 },
    ];

    let totalReal = 0;
    let totalDebt = 0;

    subAccounts.forEach((account) => {
      //postgres regresa los decimales como string, por eso el Number
      const real = Number(account.realBalance);
      const debt = Number(account.creditCardDebt);
      totalReal += real;
      totalDebt += debt;
      summary.addRow({
        name: this.sanitizeExcelCell(account.name),
        realBalance: real,
        creditCardDebt: debt,
        total: real + debt,
      });
    });

    const totalRow = summary.addRow({
      name: this.sanitizeExcelCell('TOTAL'),
      realBalance: totalReal,
      creditCardDebt: totalDebt,
      total: totalReal + totalDebt,
    });
    totalRow.font = { bold: true };

    summary.getRow(1).font = { bold: true };
    ['B', 'C', 'D'].forEach((col) => {
      summary.getColumn(col).numFmt = MONEY_FORMAT;
    });

    //HOJA 2: historial de transacciones
    const history = workbook.addWorksheet('Transacciones');
    history.columns = [
      { header: 'Fecha', key: 'date', width: 20 },
      { header: 'Subcuenta', key: 'subAccount', width: 30 },
      { header: 'Concepto', key: 'concept', width: 30 },
      { header: 'Tipo', key: 'type', width: 12 },
      { header: 'Tarjeta de crédito', key: 'isCreditCard', width: 18 },
      { header: 'Monto', key: 'amount', width: 16 },
      { header: 'Descripción', key: 'description', width: 40 },
    ];

    transactions.forEach((tx) => {
      history.addRow({
        date: new Date(tx.transactionDate),
        subAccount: this.sanitizeExcelCell(tx.subAccount?.name ?? ''),
        concept: this.sanitizeExcelCell(tx.concept),
        type: TYPE_LABELS[tx.type] ?? tx.type,
        isCreditCard: tx.isCreditCard ? 'Sí' : 'No',
        amount: Number(tx.amount),
        description: this.sanitizeExcelCell(tx.description ?? ''),
      });
    });

    history.getRow(1).font = { bold: true };
    history.getColumn('A').numFmt = 'dd/mm/yyyy hh:mm';
    history.getColumn('F').numFmt = MONEY_FORMAT;

    const data = await workbook.xlsx.writeBuffer();
    return Buffer.from(data);
  }

  private sanitizeExcelCell(value?: string | null): string {
    const text = String(value ?? '');
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  }
}