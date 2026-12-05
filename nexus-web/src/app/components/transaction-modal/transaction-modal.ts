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
import {
  Card,
  CardCategory,
  formatCardNumber,
} from '../../interfaces/card.interface';
import { CardService } from '../../services/card';
import { Contact } from '../../interfaces/contact.interface';
import { ContactService } from '../../services/contact';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

type Step1Type = 'INCOME' | 'EXPENSE' | null;
type DestinationTab = 'own' | 'third_party' | 'contacts';
type ThirdPartyAccountType = 'card' | 'clabe';

interface ResolvedDestination {
  label: string;
  account: string;
  source: DestinationTab;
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

  // Loaded data
  public debitCard = signal<Card | null>(null);
  public creditCard = signal<Card | null>(null);
  public virtualCards = signal<Card[]>([]);
  public allOwnCards = computed<Card[]>(() => {
    const list: Card[] = [];
    const d = this.debitCard();
    const c = this.creditCard();
    if (d) list.push(d);
    if (c) list.push(c);
    list.push(...this.virtualCards());
    return list;
  });
  public contacts = signal<Contact[]>([]);
  public isLoadingData = signal<boolean>(false);
  public isSubmitting = signal<boolean>(false);
  public isSavingContact = signal<boolean>(false);

  // Step 1: Tipo (solo INGRESO o GASTO)
  public txType = signal<Step1Type>(null);

  // Step 2: Método / Producto
  public selectedCategory = signal<CardCategory | null>(null);
  public selectedCardId = signal<string | null>(null);

  public selectedCard = computed<Card | null>(() => {
    const id = this.selectedCardId();
    if (!id) return null;
    return this.allOwnCards().find((c) => c.id === id) ?? null;
  });

  // Step 3: Destino / Origen y Agenda
  public destinationTab = signal<DestinationTab>('own');
  public selectedOwnDestCardId = signal<string | null>(null);
  public selectedContactId = signal<string | null>(null);
  public thirdPartyAccountType = signal<ThirdPartyAccountType>('clabe');
  public thirdPartyDigits = signal<string>('');
  public thirdPartyBeneficiary = signal<string>('');
  public thirdPartyAlias = signal<string>('');

  // Step 4: Monto
  public amountValue = signal<number | null>(null);

  // Step 5: Concepto, Fecha, Descripción
  public conceptValue = signal<string>('');
  public dateValue = signal<Date>(new Date());
  public descriptionValue = signal<string>('');

  // Computed balances & validations
  public availableBalance = computed<number>(() => {
    const card = this.selectedCard();
    if (!card) return 0;
    if (card.category === 'CREDIT') {
      return Math.max(0, Number(card.availableCredit ?? card.creditLimit - card.usedBalance));
    }
    return Math.max(0, Number(card.balance));
  });

  public availableBalanceLabel = computed<string>(() => {
    const card = this.selectedCard();
    if (!card) return 'Saldo disponible';
    if (card.category === 'DEBIT') return 'Disponible en Cuenta de ahorro (Débito)';
    if (card.category === 'VIRTUAL') return `Disponible en ${card.productName}`;
    return `Crédito disponible en ${card.productName}`;
  });

  public resolvedDestination = computed<ResolvedDestination | null>(() => {
    const tab = this.destinationTab();
    if (tab === 'own') {
      const id = this.selectedOwnDestCardId();
      if (!id) return null;
      const card = this.allOwnCards().find((c) => c.id === id);
      if (!card) return null;
      return {
        label: `${card.productName} (${formatCardNumber(card.cardNumber, true)})`,
        account: card.clabe || card.cardNumber,
        source: 'own',
      };
    }

    if (tab === 'contacts') {
      const id = this.selectedContactId();
      if (!id) return null;
      const contact = this.contacts().find((c) => c.id === id);
      if (!contact) return null;
      const acct = contact.clabe || contact.accountNumber || '';
      return {
        label: `${contact.alias} — ${contact.beneficiaryName}`,
        account: acct,
        source: 'contacts',
      };
    }

    // third_party
    const digits = this.thirdPartyDigits().replace(/\D/g, '');
    const requiredLen = this.thirdPartyAccountType() === 'card' ? 16 : 18;
    const beneficiary = this.thirdPartyBeneficiary().trim();
    if (digits.length !== requiredLen || !beneficiary) {
      return null;
    }
    const alias = this.thirdPartyAlias().trim();
    return {
      label: alias ? `${alias} — ${beneficiary}` : beneficiary,
      account: digits,
      source: 'third_party',
    };
  });

  public isThirdPartyValidForSave = computed<boolean>(() => {
    const digits = this.thirdPartyDigits().replace(/\D/g, '');
    const requiredLen = this.thirdPartyAccountType() === 'card' ? 16 : 18;
    return (
      digits.length === requiredLen &&
      this.thirdPartyBeneficiary().trim().length > 0
    );
  });

  public isInsufficientFunds = computed<boolean>(() => {
    const amount = Number(this.amountValue());
    if (!Number.isFinite(amount) || amount <= 0) return false;
    return this.txType() === 'EXPENSE' && amount > this.availableBalance();
  });

  public isAmountValid = computed<boolean>(() => {
    const amount = Number(this.amountValue());
    if (!Number.isFinite(amount) || amount <= 0) return false;
    if (this.txType() === 'EXPENSE' && amount > this.availableBalance()) {
      return false;
    }
    return true;
  });

  public estimatedResultingBalance = computed<number>(() => {
    const card = this.selectedCard();
    const amount = Number(this.amountValue()) || 0;
    const type = this.txType();
    if (!card || !type) return 0;

    if (card.category === 'CREDIT') {
      const avail = this.availableBalance();
      if (type === 'EXPENSE') {
        return Math.max(0, Math.round((avail - amount) * 100) / 100);
      }
      // INGRESO = abono a tarjeta de crédito (aumenta disponible hasta el límite)
      return Math.min(
        Number(card.creditLimit),
        Math.round((avail + amount) * 100) / 100,
      );
    }

    const bal = Number(card.balance);
    if (type === 'EXPENSE') {
      return Math.round((bal - amount) * 100) / 100;
    }
    return Math.round((bal + amount) * 100) / 100;
  });

  // Progressive step unlock flags
  public isStep1Complete = computed(() => this.txType() !== null);
  public isStep2Unlocked = computed(() => this.isStep1Complete());
  public isStep2Complete = computed(
    () => this.isStep2Unlocked() && this.selectedCard() !== null,
  );
  public isStep3Unlocked = computed(() => this.isStep2Complete());
  public isStep3Complete = computed(
    () => this.isStep3Unlocked() && this.resolvedDestination() !== null,
  );
  public isStep4Unlocked = computed(() => this.isStep3Complete());
  public isStep4Complete = computed(
    () => this.isStep4Unlocked() && this.isAmountValid(),
  );
  public isStep5Unlocked = computed(() => this.isStep4Complete());
  public isStep5Complete = computed(() => {
    const c = this.conceptValue().trim();
    return this.isStep5Unlocked() && c.length > 0 && c.length <= 64;
  });
  public isStep6Unlocked = computed(() => this.isStep5Complete());

  public completedStepsCount = computed(() => {
    let count = 0;
    if (this.isStep1Complete()) count++;
    if (this.isStep2Complete()) count++;
    if (this.isStep3Complete()) count++;
    if (this.isStep4Complete()) count++;
    if (this.isStep5Complete()) count++;
    if (this.isStep6Unlocked()) count++;
    return count;
  });

  ngOnInit() {
    this.loadCardsAndContacts();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['isVisible'] && this.isVisible) {
      this.loadCardsAndContacts();
      if (this.transactionData) {
        this.patchFromExisting(this.transactionData);
      } else {
        this.resetWizard();
      }
    } else if (changes['transactionData'] && this.isVisible) {
      if (this.transactionData) {
        this.patchFromExisting(this.transactionData);
      } else {
        this.resetWizard();
      }
    }
  }

  private loadCardsAndContacts() {
    this.isLoadingData.set(true);
    this.cardService.getAll().subscribe({
      next: (res) => {
        this.debitCard.set(res.debitCard);
        this.creditCard.set(res.creditCard);
        this.virtualCards.set(res.virtualCards);
        this.isLoadingData.set(false);

        if (this.transactionData) {
          this.syncEditCardSelection(this.transactionData);
        }
      },
      error: () => {
        this.isLoadingData.set(false);
      },
    });

    this.contactService.getAll().subscribe({
      next: (list) => this.contacts.set(list),
      error: () => {},
    });
  }

  private patchFromExisting(tx: Transaction) {
    this.txType.set(
      tx.type === TransactionType.INCOME ? 'INCOME' : 'EXPENSE',
    );
    this.amountValue.set(Number(tx.amount));
    this.conceptValue.set(tx.concept ?? '');
    this.dateValue.set(
      tx.transactionDate ? new Date(tx.transactionDate) : new Date(),
    );
    this.descriptionValue.set(tx.description ?? '');

    if (tx.destinationAccount) {
      const digits = tx.destinationAccount.replace(/\D/g, '');
      this.destinationTab.set('third_party');
      this.thirdPartyAccountType.set(digits.length === 16 ? 'card' : 'clabe');
      this.thirdPartyDigits.set(digits);
      this.thirdPartyBeneficiary.set(tx.destinationLabel || 'Cuenta registrada');
      this.thirdPartyAlias.set('');
    } else {
      this.destinationTab.set('own');
    }

    this.syncEditCardSelection(tx);
  }

  private syncEditCardSelection(tx: Transaction) {
    if (tx.cardId) {
      const found = this.allOwnCards().find((c) => c.id === tx.cardId);
      if (found) {
        this.selectedCategory.set(found.category);
        this.selectedCardId.set(found.id);
        if (!tx.destinationAccount) {
          this.selectedOwnDestCardId.set(found.id);
        }
        return;
      }
    }

    if (tx.isCreditCard && this.creditCard()) {
      this.selectedCategory.set('CREDIT');
      this.selectedCardId.set(this.creditCard()!.id);
      if (!tx.destinationAccount) {
        this.selectedOwnDestCardId.set(this.creditCard()!.id);
      }
    } else if (this.debitCard()) {
      this.selectedCategory.set('DEBIT');
      this.selectedCardId.set(this.debitCard()!.id);
      if (!tx.destinationAccount) {
        this.selectedOwnDestCardId.set(this.debitCard()!.id);
      }
    }
  }

  private resetWizard() {
    this.isSubmitting.set(false);
    this.txType.set(null);
    this.selectedCategory.set(null);
    this.selectedCardId.set(null);
    this.destinationTab.set('own');
    this.selectedOwnDestCardId.set(null);
    this.selectedContactId.set(null);
    this.thirdPartyAccountType.set('clabe');
    this.thirdPartyDigits.set('');
    this.thirdPartyBeneficiary.set('');
    this.thirdPartyAlias.set('');
    this.amountValue.set(null);
    this.conceptValue.set('');
    this.dateValue.set(new Date());
    this.descriptionValue.set('');
  }

  // Step 1 action
  public selectType(type: 'INCOME' | 'EXPENSE') {
    this.txType.set(type);
  }

  // Step 2 actions
  public selectMethodCategory(category: CardCategory) {
    if (category === 'DEBIT') {
      const d = this.debitCard();
      if (!d) return;
      this.selectedCategory.set('DEBIT');
      this.selectedCardId.set(d.id);
    } else if (category === 'CREDIT') {
      const c = this.creditCard();
      if (!c) return;
      this.selectedCategory.set('CREDIT');
      this.selectedCardId.set(c.id);
    } else if (category === 'VIRTUAL') {
      const vList = this.virtualCards();
      if (vList.length === 0) return;
      this.selectedCategory.set('VIRTUAL');
      // If previously selected card isn't in virtual list, auto-select first if only 1
      const currentIsVirtual = vList.some((v) => v.id === this.selectedCardId());
      if (!currentIsVirtual) {
        this.selectedCardId.set(vList.length === 1 ? vList[0].id : null);
      }
    }
  }

  public selectVirtualCard(cardId: string) {
    this.selectedCategory.set('VIRTUAL');
    this.selectedCardId.set(cardId);
  }

  // Step 3 actions
  public setDestinationTab(tab: DestinationTab) {
    this.destinationTab.set(tab);
  }

  public selectOwnDestinationCard(cardId: string) {
    this.selectedOwnDestCardId.set(cardId);
  }

  public selectSavedContact(contactId: string) {
    this.selectedContactId.set(contactId);
  }

  public onThirdPartyDigitsChange(raw: string) {
    const maxLen = this.thirdPartyAccountType() === 'card' ? 16 : 18;
    const cleaned = (raw ?? '').replace(/\D/g, '').slice(0, maxLen);
    this.thirdPartyDigits.set(cleaned);
  }

  public setThirdPartyType(type: ThirdPartyAccountType) {
    this.thirdPartyAccountType.set(type);
    const maxLen = type === 'card' ? 16 : 18;
    this.thirdPartyDigits.set(
      this.thirdPartyDigits().replace(/\D/g, '').slice(0, maxLen),
    );
  }

  public saveThirdPartyAsContact() {
    if (this.isSavingContact() || !this.isThirdPartyValidForSave()) {
      return;
    }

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
          this.selectedContactId.set(created.id);
          this.messageService.add({
            severity: 'success',
            summary: 'Contacto guardado',
            detail: `"${created.alias}" se agregó a tu agenda de contactos.`,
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

  // Step 4 actions
  public onAmountChange(val: number | string | null) {
    this.amountValue.set(parseAmount(val));
  }

  public useMaxAvailable() {
    const avail = Math.round(this.availableBalance() * 100) / 100;
    if (avail > 0) {
      this.amountValue.set(avail);
    }
  }

  // Step 6 Quick Edit jump
  public scrollToStep(stepNumber: number) {
    const el = document.getElementById(`tx-step-${stepNumber}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  public formatMasked(num?: string | null): string {
    return formatCardNumber(num ?? '', true);
  }

  public closeTransactionForm() {
    this.isSubmitting.set(false);
    this.isVisibleChange.emit(false);
    this.resetWizard();
  }

  public onSubmit() {
    if (this.isSubmitting() || !this.isStep6Unlocked()) {
      return;
    }

    const type = this.txType();
    const card = this.selectedCard();
    const dest = this.resolvedDestination();
    const amount = Math.round(Number(this.amountValue()) * 100) / 100;
    const concept = this.conceptValue().trim();
    const parsedDate = this.dateValue() ? new Date(this.dateValue()) : new Date();
    const description = this.descriptionValue().trim();

    if (!type || !card || !dest || !Number.isFinite(amount) || amount <= 0 || !concept) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Pasos incompletos',
        detail: 'Completa los 5 pasos anteriores antes de confirmar.',
      });
      return;
    }

    if (type === 'EXPENSE' && amount > this.availableBalance()) {
      this.messageService.add({
        severity: 'error',
        summary: 'Saldo insuficiente',
        detail: 'Saldo insuficiente en la tarjeta seleccionada.',
      });
      return;
    }

    const payload: Record<string, unknown> = {
      amount,
      type: type === 'INCOME' ? TransactionType.INCOME : TransactionType.EXPENSE,
      cardId: card.id,
      isCreditCard: card.category === 'CREDIT',
      concept,
      transactionDate: Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString(),
      destinationAccount: dest.account,
      destinationLabel: dest.label,
    };

    if (description) {
      payload['description'] = description;
    }

    if (this.subAccountList[0]?.id) {
      payload['subAccountId'] = this.subAccountList[0].id;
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
          this.resetWizard();
          this.messageService.add({
            severity: 'success',
            summary: 'Transacción Completada',
            detail: 'Movimiento registrado y saldos actualizados en tiempo real.',
          });
        },
        error: (err: unknown) => {
          if (err instanceof TimeoutError) {
            this.messageService.add({
              severity: 'error',
              summary: 'Tiempo de espera agotado',
              detail:
                'El servidor tardó demasiado en responder (más de 15 segundos). Verifica el estado de tu operación.',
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
        'Ocurrió un error al procesar la solicitud.',
      ),
    });
  }
}
