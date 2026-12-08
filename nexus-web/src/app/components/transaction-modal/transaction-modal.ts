import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePicker } from 'primeng/datepicker';
import { Dialog } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { Observable, TimeoutError, finalize, timeout } from 'rxjs';
import {
  Transaction,
  TransactionType,
} from '../../interfaces/transaction.interface';
import { TransactionService } from '../../services/transaction';
import { SubAccount } from '../../interfaces/sub-account.interface';
import { Card } from '../../interfaces/card.interface';
import { CardService } from '../../services/card';
import { Contact } from '../../interfaces/contact.interface';
import { ContactService } from '../../services/contact';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

export type TxTab = 'INCOME' | 'EXPENSE' | 'PAYMENT';
export type ExpenseMethod = 'debit' | 'credit';
export type DestinationMode = 'contacts' | 'third_party';
export type ThirdPartyAccountType = 'card' | 'clabe';

interface ResolvedDestination {
  label: string;
  account: string;
}

@Component({
  selector: 'app-transaction-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePicker, Dialog, CurrencyFormatDirective],
  templateUrl: './transaction-modal.html',
  styleUrl: './transaction-modal.css',
})
export class TransactionModal implements OnInit, OnChanges {
  @Input() subAccountList: Array<SubAccount> = [];
  @Input() isVisible: boolean = false;
  @Input() transactionData: Transaction | null = null;
  @Output() isVisibleChange = new EventEmitter<boolean>();
  @Output() transactionSaved = new EventEmitter<boolean>();

  private messageService = inject(MessageService);
  private transactionService = inject(TransactionService);
  private cardService = inject(CardService);
  private contactService = inject(ContactService);

  // Estado reactivo sincronizado con inputs y API
  public subAccounts = signal<SubAccount[]>([]);
  public debitCard = signal<Card | null>(null);
  public creditCard = signal<Card | null>(null);
  public contacts = signal<Contact[]>([]);
  public isSubmitting = signal<boolean>(false);
  public isSavingContact = signal<boolean>(false);

  // Pestaña activa: INGRESO | GASTO | PAGO A TARJETA
  public activeTab = signal<TxTab>('EXPENSE');

  // Campos principales
  public selectedSubAccountId = signal<string>('');
  public expenseMethod = signal<ExpenseMethod>('debit');
  public amountValue = signal<number | null>(null);
  public conceptValue = signal<string>('');
  public dateValue = signal<Date>(new Date());
  public descriptionValue = signal<string>('');

  // Bloque opcional de Destino / Contactos (solo en GASTO)
  public showDestination = signal<boolean>(false);
  public destinationMode = signal<DestinationMode>('contacts');
  public selectedContactId = signal<string | null>(null);
  public thirdPartyAccountType = signal<ThirdPartyAccountType>('clabe');
  public thirdPartyDigits = signal<string>('');
  public thirdPartyBeneficiary = signal<string>('');
  public thirdPartyAlias = signal<string>('');

  public isEditMode = computed(() => Boolean(this.transactionData?.id));
  public hasCreditCard = computed<boolean>(() => Boolean(this.creditCard()));

  public selectedSubAccount = computed<SubAccount | null>(() => {
    const id = this.selectedSubAccountId();
    return this.subAccounts().find((s) => s.id === id) ?? null;
  });

  public subAccountsWithDebt = computed<SubAccount[]>(() => {
    const editTx = this.transactionData;
    return this.subAccounts().filter((s) => {
      const debt = Number(s.creditCardDebt);
      const isEditingThisPayment =
        editTx?.type === TransactionType.PAYMENT &&
        editTx.subAccount?.id === s.id;
      return debt > 0 || isEditingThisPayment;
    });
  });

  // Deuda máxima pagable en la subcuenta seleccionada (contempla edición)
  public maxPaymentAmount = computed<number>(() => {
    const sub = this.selectedSubAccount();
    if (!sub) return 0;
    let debt = Number(sub.creditCardDebt);
    const editTx = this.transactionData;
    if (
      editTx?.id &&
      editTx.type === TransactionType.PAYMENT &&
      editTx.subAccount?.id === sub.id
    ) {
      debt += Number(editTx.amount);
    }
    return Math.round(Math.max(0, debt) * 100) / 100;
  });

  // Crédito disponible efectivo (contempla edición de un gasto con crédito)
  public effectiveAvailableCredit = computed<number | null>(() => {
    const credit = this.creditCard();
    if (!credit || !credit.creditLimit) return null;
    let avail = Number(credit.availableCredit);
    const editTx = this.transactionData;
    if (
      editTx?.id &&
      editTx.type === TransactionType.EXPENSE &&
      editTx.isCreditCard
    ) {
      avail += Number(editTx.amount);
    }
    return Math.round(Math.max(0, avail) * 100) / 100;
  });

  // Validaciones del bloque opcional de destino (solo en GASTO)
  public isThirdPartyValidForSave = computed<boolean>(() => {
    const digits = this.thirdPartyDigits().replace(/\D/g, '');
    const expected = this.thirdPartyAccountType() === 'card' ? 16 : 18;
    return (
      digits.length === expected &&
      this.thirdPartyBeneficiary().trim().length >= 2
    );
  });

  public resolvedDestination = computed<ResolvedDestination | null>(() => {
    if (this.activeTab() !== 'EXPENSE' || !this.showDestination()) {
      return null;
    }

    if (this.destinationMode() === 'contacts') {
      const id = this.selectedContactId();
      if (!id) return null;
      const c = this.contacts().find((item) => item.id === id);
      if (!c) return null;
      const acct = c.clabe || c.accountNumber || '';
      return {
        label: `${c.alias} · ${c.beneficiaryName}`,
        account: acct,
      };
    }

    const digits = this.thirdPartyDigits().replace(/\D/g, '');
    const beneficiary = this.thirdPartyBeneficiary().trim();
    if (!digits && !beneficiary) return null;
    return {
      label: beneficiary || 'Cuenta externa',
      account: digits,
    };
  });

  // Proyección de saldos de la subcuenta seleccionada
  public projectedSubAccount = computed(() => {
    const sub = this.selectedSubAccount();
    const amount = Math.round(Number(this.amountValue() ?? 0) * 100) / 100;
    if (!sub) {
      return { real: 0, debt: 0 };
    }

    let baseReal = Number(sub.realBalance);
    let baseDebt = Number(sub.creditCardDebt);

    // Si estamos editando sobre la misma subcuenta, descontamos el efecto anterior para previsualizar el neto
    const editTx = this.transactionData;
    if (editTx?.id && editTx.subAccount?.id === sub.id) {
      const prevAmt = Number(editTx.amount);
      if (editTx.type === TransactionType.INCOME) {
        baseReal -= prevAmt;
      } else if (editTx.type === TransactionType.EXPENSE) {
        baseReal += prevAmt;
        if (editTx.isCreditCard) baseDebt = Math.max(0, baseDebt - prevAmt);
      } else if (editTx.type === TransactionType.PAYMENT) {
        baseDebt += prevAmt;
      }
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        real: Math.round(baseReal * 100) / 100,
        debt: Math.round(baseDebt * 100) / 100,
      };
    }

    const tab = this.activeTab();
    if (tab === 'INCOME') {
      baseReal += amount;
    } else if (tab === 'EXPENSE') {
      baseReal -= amount;
      if (this.expenseMethod() === 'credit') {
        baseDebt += amount;
      }
    } else if (tab === 'PAYMENT') {
      baseDebt = Math.max(0, baseDebt - amount);
    }

    return {
      real: Math.round(baseReal * 100) / 100,
      debt: Math.round(baseDebt * 100) / 100,
    };
  });

  public creditLimitExceeded = computed<boolean>(() => {
    if (this.activeTab() !== 'EXPENSE' || this.expenseMethod() !== 'credit') {
      return false;
    }
    const avail = this.effectiveAvailableCredit();
    const amount = Number(this.amountValue() ?? 0);
    if (avail === null || !Number.isFinite(amount) || amount <= 0) return false;
    return amount > avail;
  });

  public paymentExceedsDebt = computed<boolean>(() => {
    if (this.activeTab() !== 'PAYMENT') return false;
    const amount = Number(this.amountValue() ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return false;
    return amount > this.maxPaymentAmount();
  });

  public canSubmit = computed<boolean>(() => {
    const amount = Number(this.amountValue() ?? 0);
    const hasSub = Boolean(this.selectedSubAccountId());
    const hasConcept = this.conceptValue().trim().length > 0;
    if (!hasSub || !hasConcept || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    if (
      this.activeTab() === 'EXPENSE' &&
      this.expenseMethod() === 'credit' &&
      !this.hasCreditCard()
    ) {
      return false;
    }
    if (this.creditLimitExceeded() || this.paymentExceedsDebt()) {
      return false;
    }
    if (this.activeTab() === 'PAYMENT' && this.maxPaymentAmount() <= 0) {
      return false;
    }
    return true;
  });

  ngOnInit() {
    this.subAccounts.set(this.subAccountList ?? []);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['subAccountList']) {
      this.subAccounts.set(this.subAccountList ?? []);
    }

    if (changes['isVisible'] && this.isVisible) {
      this.subAccounts.set(this.subAccountList ?? []);
      this.loadAuxiliaryData();
      this.initializeFormState();
    } else if (changes['transactionData'] && this.isVisible) {
      this.initializeFormState();
    }
  }

  private loadAuxiliaryData() {
    this.cardService.getAll().subscribe({
      next: (res) => {
        this.debitCard.set(res.debitCard);
        this.creditCard.set(res.creditCard);
      },
      error: () => {},
    });

    this.contactService.getAll().subscribe({
      next: (list) => this.contacts.set(list),
      error: () => {},
    });
  }

  private initializeFormState() {
    const accounts = this.subAccounts();
    const tx = this.transactionData;

    this.showDestination.set(false);
    this.selectedContactId.set(null);
    this.thirdPartyDigits.set('');
    this.thirdPartyBeneficiary.set('');
    this.thirdPartyAlias.set('');

    if (tx) {
      const tab: TxTab =
        tx.type === TransactionType.INCOME
          ? 'INCOME'
          : tx.type === TransactionType.PAYMENT
            ? 'PAYMENT'
            : 'EXPENSE';

      this.activeTab.set(tab);
      this.selectedSubAccountId.set(tx.subAccount?.id ?? accounts[0]?.id ?? '');
      this.expenseMethod.set(tx.isCreditCard ? 'credit' : 'debit');
      this.amountValue.set(Number(tx.amount));
      this.conceptValue.set(tx.concept ?? '');
      this.dateValue.set(
        tx.transactionDate ? new Date(tx.transactionDate) : new Date(),
      );
      this.descriptionValue.set(tx.description ?? '');

      if (tab === 'EXPENSE' && (tx.destinationAccount || tx.destinationLabel)) {
        this.showDestination.set(true);
        this.destinationMode.set('third_party');
        const digits = (tx.destinationAccount ?? '').replace(/\D/g, '');
        this.thirdPartyAccountType.set(digits.length === 16 ? 'card' : 'clabe');
        this.thirdPartyDigits.set(digits);
        this.thirdPartyBeneficiary.set(tx.destinationLabel ?? '');
      }
      return;
    }

    this.activeTab.set('EXPENSE');
    this.selectedSubAccountId.set(accounts[0]?.id ?? '');
    this.expenseMethod.set('debit');
    this.amountValue.set(null);
    this.conceptValue.set('');
    this.dateValue.set(new Date());
    this.descriptionValue.set('');
  }

  public selectTab(tab: TxTab) {
    this.activeTab.set(tab);

    if (tab !== 'EXPENSE') {
      this.expenseMethod.set('debit');
      this.showDestination.set(false);
    }

    if (tab === 'PAYMENT') {
      const withDebt = this.subAccountsWithDebt();
      const currentHasDebt = withDebt.some(
        (s) => s.id === this.selectedSubAccountId(),
      );
      if (!currentHasDebt && withDebt[0]?.id) {
        this.selectedSubAccountId.set(withDebt[0].id);
      }
      if (!this.conceptValue().trim()) {
        this.conceptValue.set('Pago a Tarjeta de Crédito');
      }
    } else if (
      this.conceptValue().trim() === 'Pago a Tarjeta de Crédito' &&
      !this.isEditMode()
    ) {
      this.conceptValue.set('');
    }
  }

  public selectSubAccount(id?: string) {
    if (!id) return;
    this.selectedSubAccountId.set(id);
  }

  public selectExpenseMethod(method: ExpenseMethod) {
    if (method === 'credit' && !this.hasCreditCard()) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Sin tarjeta de crédito',
        detail:
          'Primero tramita tu Tarjeta de Crédito en la sección "Tarjetas y Subcuentas".',
      });
      return;
    }
    this.expenseMethod.set(method);
  }

  public onAmountChange(val: number | string | null) {
    this.amountValue.set(parseAmount(val));
  }

  public payFullSubAccountDebt() {
    const max = this.maxPaymentAmount();
    if (max > 0) {
      this.amountValue.set(max);
    }
  }

  public toggleDestination() {
    this.showDestination.update((v) => !v);
  }

  public onThirdPartyDigitsChange(raw: string) {
    const maxLen = this.thirdPartyAccountType() === 'card' ? 16 : 18;
    this.thirdPartyDigits.set((raw ?? '').replace(/\D/g, '').slice(0, maxLen));
  }

  public setThirdPartyType(type: ThirdPartyAccountType) {
    this.thirdPartyAccountType.set(type);
    const maxLen = type === 'card' ? 16 : 18;
    this.thirdPartyDigits.set(
      this.thirdPartyDigits().replace(/\D/g, '').slice(0, maxLen),
    );
  }

  public saveThirdPartyAsContact() {
    if (this.isSavingContact() || !this.isThirdPartyValidForSave()) return;

    const digits = this.thirdPartyDigits().replace(/\D/g, '');
    const beneficiaryName = this.thirdPartyBeneficiary().trim();
    const alias = this.thirdPartyAlias().trim() || beneficiaryName;

    this.isSavingContact.set(true);
    this.contactService
      .create({
        alias,
        beneficiaryName,
        ...(this.thirdPartyAccountType() === 'card'
          ? { accountNumber: digits }
          : { clabe: digits }),
      })
      .subscribe({
        next: (created) => {
          this.isSavingContact.set(false);
          this.contacts.update((list) => [created, ...list]);
          this.destinationMode.set('contacts');
          this.selectedContactId.set(created.id);
          this.messageService.add({
            severity: 'success',
            summary: 'Contacto guardado',
            detail: `"${created.alias}" se agregó a tu agenda.`,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.isSavingContact.set(false);
          this.showBackendError('No se pudo guardar el contacto', err);
        },
      });
  }

  public deleteContact(contact: Contact, event: Event) {
    event.stopPropagation();
    this.contactService.remove(contact.id).subscribe({
      next: (res) => {
        this.contacts.update((list) => list.filter((c) => c.id !== contact.id));
        if (this.selectedContactId() === contact.id) {
          this.selectedContactId.set(null);
        }
        this.messageService.add({
          severity: 'success',
          summary: 'Contacto eliminado',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.showBackendError('Error al eliminar contacto', err);
      },
    });
  }

  public closeTransactionForm() {
    this.isSubmitting.set(false);
    this.isVisibleChange.emit(false);
  }

  public onSubmit() {
    if (this.isSubmitting() || !this.canSubmit()) {
      return;
    }

    const tab = this.activeTab();
    const subAccountId = this.selectedSubAccountId();
    const amount = Math.round(Number(this.amountValue()) * 100) / 100;
    const concept = this.conceptValue().trim();
    const parsedDate = this.dateValue() ? new Date(this.dateValue()) : new Date();
    const description = this.descriptionValue().trim();
    const isCreditCard = tab === 'EXPENSE' && this.expenseMethod() === 'credit';

    const mappedType: TransactionType =
      tab === 'INCOME'
        ? TransactionType.INCOME
        : tab === 'PAYMENT'
          ? TransactionType.PAYMENT
          : TransactionType.EXPENSE;

    const payload: Record<string, unknown> = {
      amount,
      type: mappedType,
      isCreditCard,
      subAccountId,
      concept,
      transactionDate: Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString(),
    };

    if (description) {
      payload['description'] = description;
    }

    const dest = this.resolvedDestination();
    if (dest) {
      if (dest.account) payload['destinationAccount'] = dest.account;
      if (dest.label) payload['destinationLabel'] = dest.label;
    }

    this.isSubmitting.set(true);
    let requestTX: Observable<Transaction>;

    if (this.transactionData?.id) {
      requestTX = this.transactionService.updateTransaction(
        this.transactionData.id,
        payload as unknown as Transaction,
      );
    } else {
      requestTX = this.transactionService.createTransaction(
        payload as unknown as Transaction,
      );
    }

    requestTX
      .pipe(
        timeout(15000),
        finalize(() => this.isSubmitting.set(false)),
      )
      .subscribe({
        next: () => {
          this.isVisibleChange.emit(false);
          this.transactionSaved.emit(true);
          this.messageService.add({
            severity: 'success',
            summary: this.isEditMode()
              ? 'Transacción Actualizada'
              : 'Transacción Registrada',
            detail: 'Saldos de subcuenta y tarjetas sincronizados.',
          });
        },
        error: (err: unknown) => {
          if (err instanceof TimeoutError) {
            this.messageService.add({
              severity: 'error',
              summary: 'Tiempo de espera agotado',
              detail:
                'El servidor tardó demasiado en responder. Verifica tu conexión.',
            });
            return;
          }
          this.showBackendError(
            'Fallo en la transacción',
            err as HttpErrorResponse,
          );
        },
      });
  }

  private showBackendError(summary: string, err: HttpErrorResponse) {
    this.messageService.add({
      severity: 'error',
      summary,
      detail: extractBackendError(
        err,
        'Ocurrió un error al procesar la transacción.',
      ),
    });
  }
}
