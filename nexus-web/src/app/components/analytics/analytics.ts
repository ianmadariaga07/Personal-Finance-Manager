import { Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  Transaction,
  TransactionType,
} from '../../interfaces/transaction.interface';
import { SubAccount } from '../../interfaces/sub-account.interface';
import { KyroBox, KyroBoxSummary } from '../../interfaces/kyro-box.interface';

type PeriodFilter = 'month' | '30d' | 'all';

interface MonthlyFlowPoint {
  key: string;
  label: string;
  income: number;
  expense: number;
  incomeHeightPct: number;
  expenseHeightPct: number;
}

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './analytics.html',
})
export class Analytics {
  public transactions = input.required<Transaction[]>();
  public subAccounts = input.required<SubAccount[]>();
  public kyroBoxes = input.required<KyroBox[]>();
  public kyroBoxesSummary = input.required<KyroBoxSummary>();
  public globalRealBalance = input.required<number>();
  public globalCreditDebt = input.required<number>();
  public globalTotalApp = input.required<number>();

  public selectedPeriod = signal<PeriodFilter>('all');
  public selectedSubAccountId = signal<string>('all');

  protected readonly TransactionType = TransactionType;

  public setPeriod(period: PeriodFilter) {
    this.selectedPeriod.set(period);
  }

  public onSubAccountChange(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    this.selectedSubAccountId.set(value);
  }

  public filteredTransactions = computed(() => {
    const period = this.selectedPeriod();
    const subId = this.selectedSubAccountId();
    const now = new Date();

    return this.transactions().filter((tx) => {
      if (subId !== 'all') {
        const txSubId = tx.subAccount?.id ?? 'main';
        if (txSubId !== subId) return false;
      }

      if (period === 'all') return true;

      const txDate = new Date(tx.transactionDate);
      if (isNaN(txDate.getTime())) return true;

      if (period === 'month') {
        return (
          txDate.getMonth() === now.getMonth() &&
          txDate.getFullYear() === now.getFullYear()
        );
      }

      if (period === '30d') {
        const thirtyDaysAgo = new Date(now);
        thirtyDaysAgo.setDate(now.getDate() - 30);
        return txDate >= thirtyDaysAgo;
      }

      return true;
    });
  });

  public totalIncome = computed(() => {
    return this.filteredTransactions()
      .filter(
        (tx) =>
          tx.type === TransactionType.INCOME && tx.cardLabel !== 'KyroBox',
      )
      .reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
  });

  public totalExpense = computed(() => {
    return this.filteredTransactions()
      .filter(
        (tx) =>
          tx.type === TransactionType.EXPENSE && tx.cardLabel !== 'KyroBox',
      )
      .reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
  });

  public netFlow = computed(() => this.totalIncome() - this.totalExpense());

  public savingsRate = computed(() => {
    const inc = this.totalIncome();
    if (inc <= 0) return 0;
    const rate = ((inc - this.totalExpense()) / inc) * 100;
    return Math.round(rate);
  });

  public flowSeries = computed<MonthlyFlowPoint[]>(() => {
    const map = new Map<
      string,
      { label: string; income: number; expense: number; sortKey: number }
    >();

    const monthNames = [
      'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
      'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
    ];

    for (const tx of this.filteredTransactions()) {
      if (tx.cardLabel === 'KyroBox') continue;

      const date = new Date(tx.transactionDate);
      if (isNaN(date.getTime())) continue;

      const year = date.getFullYear();
      const month = date.getMonth();
      const key = `${year}-${String(month + 1).padStart(2, '0')}`;
      const label = `${monthNames[month]} ${String(year).slice(-2)}`;

      if (!map.has(key)) {
        map.set(key, {
          label,
          income: 0,
          expense: 0,
          sortKey: year * 100 + month,
        });
      }

      const entry = map.get(key)!;
      const amount = Number(tx.amount || 0);

      if (tx.type === TransactionType.INCOME) {
        entry.income += amount;
      } else if (tx.type === TransactionType.EXPENSE) {
        entry.expense += amount;
      }
    }

    const sorted = Array.from(map.entries())
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .slice(-6);

    const maxVal = sorted.reduce(
      (max, [, item]) => Math.max(max, item.income, item.expense),
      1,
    );

    return sorted.map(([key, item]) => ({
      key,
      label: item.label,
      income: item.income,
      expense: item.expense,
      incomeHeightPct: Math.max(
        item.income > 0 ? 6 : 0,
        Math.round((item.income / maxVal) * 100),
      ),
      expenseHeightPct: Math.max(
        item.expense > 0 ? 6 : 0,
        Math.round((item.expense / maxVal) * 100),
      ),
    }));
  });

  public paymentSplit = computed(() => {
    let debit = 0;
    let credit = 0;

    for (const tx of this.filteredTransactions()) {
      if (tx.type !== TransactionType.EXPENSE || tx.cardLabel === 'KyroBox') {
        continue;
      }
      const amt = Number(tx.amount || 0);
      if (tx.isCreditCard) {
        credit += amt;
      } else {
        debit += amt;
      }
    }

    const total = debit + credit;
    const debitPct = total > 0 ? Math.round((debit / total) * 100) : 0;
    const creditPct = total > 0 ? 100 - debitPct : 0;

    const circumference = 263.89;
    const creditStroke = total > 0 ? (credit / total) * circumference : 0;
    const debitStroke = total > 0 ? (debit / total) * circumference : 0;

    return {
      debit,
      credit,
      total,
      debitPct,
      creditPct,
      circumference,
      creditStroke,
      debitStroke,
    };
  });

  public topExpenses = computed(() => {
    return this.filteredTransactions()
      .filter(
        (tx) =>
          tx.type === TransactionType.EXPENSE && tx.cardLabel !== 'KyroBox',
      )
      .sort((a, b) => Number(b.amount) - Number(a.amount))
      .slice(0, 5);
  });
}
