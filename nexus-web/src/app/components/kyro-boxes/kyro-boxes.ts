import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { SubAccount } from '../../interfaces/sub-account.interface';
import {
  KyroBox,
  KyroBoxSummary,
  KyroBoxType,
} from '../../interfaces/kyro-box.interface';
import { KyroBoxService } from '../../services/kyro-box';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

interface FreezeOption {
  months: number;
  label: string;
  bonus: number;
  desc: string;
}

@Component({
  selector: 'app-kyro-boxes',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, Dialog, CurrencyFormatDirective],
  templateUrl: './kyro-boxes.html',
})
export class KyroBoxes implements OnInit {
  @Input() subAccounts: SubAccount[] = [];
  @Output() balancesChanged = new EventEmitter<void>();

  private kyroBoxService = inject(KyroBoxService);
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);

  public readonly TURBO_MAX = 25000;
  public readonly MAX_NORMAL_BOXES = 10;

  public readonly freezeOptions: FreezeOption[] = [
    { months: 0, label: 'Flexible', bonus: 0, desc: 'Retira sin penalización' },
    { months: 3, label: '3 meses', bonus: 0.5, desc: '+0.5% anual extra' },
    { months: 6, label: '6 meses', bonus: 1.0, desc: '+1.0% anual extra' },
    { months: 12, label: '12 meses', bonus: 2.0, desc: '+2.0% anual extra' },
  ];

  public readonly lockOnlyOptions: FreezeOption[] = this.freezeOptions.filter(
    (o) => o.months > 0,
  );

  public boxes = signal<KyroBox[]>([]);
  public summary = signal<KyroBoxSummary>({
    totalInvested: 0,
    totalEstimatedAnnualYield: 0,
    totalAccruedYield: 0,
    hasTurboBox: true,
    turboBalance: 0,
    turboMaxBalance: 25000,
    normalBoxCount: 0,
    maxNormalBoxes: 10,
  });
  public isLoading = signal(false);
  public isSubmitting = signal(false);

  public turboBox = computed(
    () => this.boxes().find((b) => b.type === 'TURBO') ?? null,
  );
  public normalBoxes = computed(() =>
    this.boxes().filter((b) => b.type === 'NORMAL'),
  );

  // Create modal state
  public createModalVisible = signal(false);
  public createBoxType = signal<KyroBoxType>('NORMAL');

  // Deposit / Withdraw modal state
  public moveModalVisible = signal(false);
  public moveMode = signal<'deposit' | 'withdraw'>('deposit');
  public selectedBox = signal<KyroBox | null>(null);

  // Early withdrawal penalty confirmation dialog
  public penaltyWarningVisible = signal(false);
  public pendingWithdraw = signal<{
    box: KyroBox;
    subAccountId: string;
    subAccountName: string;
    requestedAmount: number;
    penaltyAmount: number;
    netAmount: number;
  } | null>(null);

  // Freeze modal state
  public freezeModalVisible = signal(false);
  public selectedFreezeMonths = signal<number>(3);

  public createForm = this.fb.group({
    name: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(60)]),
    initialAmount: this.fb.control<number | null>(null, [Validators.min(0)]),
    subAccountId: this.fb.nonNullable.control(''),
    freezeMonths: this.fb.nonNullable.control(0),
  });

  public moveForm = this.fb.group({
    amount: this.fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
    subAccountId: this.fb.nonNullable.control('', [Validators.required]),
  });

  ngOnInit() {
    this.loadBoxes();
  }

  public loadBoxes() {
    this.isLoading.set(true);
    this.kyroBoxService.getAll().subscribe({
      next: (res) => {
        this.boxes.set(res.boxes);
        this.summary.set(res.summary);
        this.isLoading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.isLoading.set(false);
        this.showError('Error al cargar KyroBoxes', err);
      },
    });
  }

  public getPreviewRate(type: KyroBoxType, freezeMonths: number): number {
    const base = type === 'TURBO' ? 15 : 7;
    const bonus =
      this.freezeOptions.find((o) => o.months === freezeMonths)?.bonus ?? 0;
    return base + bonus;
  }

  public getTurboProgressPercent(box: KyroBox): number {
    return Math.min(100, Math.round((Number(box.balance) / this.TURBO_MAX) * 100));
  }

  public getRemainingTurboCap(box: KyroBox | null): number {
    if (!box) return this.TURBO_MAX;
    return Math.max(0, Math.round((this.TURBO_MAX - Number(box.balance)) * 100) / 100);
  }

  public openCreateModal() {
    if (this.summary().normalBoxCount >= this.MAX_NORMAL_BOXES) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Límite alcanzado',
        detail: `Has alcanzado el máximo de ${this.MAX_NORMAL_BOXES} Boxes normales.`,
      });
      return;
    }

    this.createBoxType.set('NORMAL');
    const defaultSub = this.subAccounts[0]?.id ?? '';
    this.createForm.reset({
      name: '',
      initialAmount: null,
      subAccountId: defaultSub,
      freezeMonths: 0,
    });
    this.createModalVisible.set(true);
  }

  public selectCreateFreeze(months: number) {
    this.createForm.controls.freezeMonths.setValue(months);
  }

  public submitCreateBox() {
    if (this.isSubmitting()) return;
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }

    const raw = this.createForm.getRawValue();
    const type = this.createBoxType();
    const initialAmount = parseAmount(raw.initialAmount) ?? 0;
    const freezeMonths = Number(raw.freezeMonths ?? 0);

    if (!Number.isFinite(initialAmount) || initialAmount < 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Monto inválido',
        detail: 'El depósito inicial debe ser mayor o igual a 0.',
      });
      return;
    }

    if (type === 'TURBO' && initialAmount > this.TURBO_MAX) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Límite BoxTurbo excedido',
        detail: 'BoxTurbo permite un máximo de $25,000.00 MXN.',
      });
      return;
    }

    if (initialAmount > 0) {
      if (!raw.subAccountId) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Subcuenta requerida',
          detail: 'Selecciona una subcuenta de origen para el depósito inicial.',
        });
        return;
      }
      const sub = this.subAccounts.find((s) => s.id === raw.subAccountId);
      if (sub && Number(sub.realBalance) < initialAmount) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Fondos insuficientes',
          detail: `${sub.name} tiene disponible $${Number(sub.realBalance).toFixed(2)} MXN.`,
        });
        return;
      }
    }

    if (freezeMonths > 0 && initialAmount <= 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Depósito requerido para congelar',
        detail: 'Para crear la caja congelada, ingresa un monto inicial mayor a $0.',
      });
      return;
    }

    this.isSubmitting.set(true);
    this.kyroBoxService
      .create({
        name: raw.name.trim(),
        type,
        initialAmount,
        ...(initialAmount > 0 && raw.subAccountId
          ? { subAccountId: raw.subAccountId }
          : {}),
        freezeMonths,
      })
      .subscribe({
        next: (created) => {
          this.isSubmitting.set(false);
          this.createModalVisible.set(false);
          this.loadBoxes();
          if (initialAmount > 0) {
            this.balancesChanged.emit();
          }
          this.messageService.add({
            severity: 'success',
            summary: 'KyroBox creada',
            detail: `${created.name} activa con tasa de ${created.annualRate}% anual.`,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          this.showError('No se pudo crear la KyroBox', err);
        },
      });
  }

  public openMoveModal(box: KyroBox, mode: 'deposit' | 'withdraw') {
    if (mode === 'withdraw' && Number(box.balance) <= 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Sin saldo',
        detail: 'Esta KyroBox no tiene saldo disponible para retirar.',
      });
      return;
    }

    if (mode === 'deposit' && box.type === 'TURBO' && this.getRemainingTurboCap(box) <= 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Límite BoxTurbo completo',
        detail: 'Tu BoxTurbo ya alcanzó el tope máximo de $25,000.00 MXN.',
      });
      return;
    }

    this.selectedBox.set(box);
    this.moveMode.set(mode);
    const defaultSub = this.subAccounts[0]?.id ?? '';
    this.moveForm.reset({
      amount: null,
      subAccountId: defaultSub,
    });
    this.moveModalVisible.set(true);
  }

  public fillMaxMoveAmount() {
    const box = this.selectedBox();
    if (!box) return;

    if (this.moveMode() === 'withdraw') {
      this.moveForm.controls.amount.setValue(Number(box.balance));
      return;
    }

    const subId = this.moveForm.controls.subAccountId.value;
    const sub = this.subAccounts.find((s) => s.id === subId);
    const availableSub = Math.max(0, Number(sub?.realBalance ?? 0));
    if (box.type === 'TURBO') {
      const maxAllowed = Math.min(availableSub, this.getRemainingTurboCap(box));
      this.moveForm.controls.amount.setValue(Math.round(maxAllowed * 100) / 100);
    } else {
      this.moveForm.controls.amount.setValue(Math.round(availableSub * 100) / 100);
    }
  }

  public submitMoveFunds() {
    if (this.isSubmitting()) return;
    const box = this.selectedBox();
    if (!box) return;

    if (this.moveForm.invalid) {
      this.moveForm.markAllAsTouched();
      return;
    }

    const raw = this.moveForm.getRawValue();
    const amount = Math.round((parseAmount(raw.amount) ?? 0) * 100) / 100;
    const sub = this.subAccounts.find((s) => s.id === raw.subAccountId);

    if (!Number.isFinite(amount) || amount <= 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Monto inválido',
        detail: 'Ingresa un monto mayor a $0.',
      });
      return;
    }

    if (this.moveMode() === 'deposit') {
      if (sub && Number(sub.realBalance) < amount) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Fondos insuficientes',
          detail: `${sub.name} tiene disponible $${Number(sub.realBalance).toFixed(2)} MXN.`,
        });
        return;
      }

      if (box.type === 'TURBO' && Number(box.balance) + amount > this.TURBO_MAX) {
        const cap = this.getRemainingTurboCap(box);
        this.messageService.add({
          severity: 'warn',
          summary: 'Límite BoxTurbo excedido',
          detail: `Cupo disponible en BoxTurbo: $${cap.toFixed(2)} MXN (límite $25,000.00).`,
        });
        return;
      }

      this.isSubmitting.set(true);
      this.kyroBoxService
        .deposit(box.id, { amount, subAccountId: raw.subAccountId })
        .subscribe({
          next: (res) => {
            this.isSubmitting.set(false);
            this.moveModalVisible.set(false);
            this.loadBoxes();
            this.balancesChanged.emit();
            this.messageService.add({
              severity: 'success',
              summary: 'Depósito realizado',
              detail: res.message,
            });
          },
          error: (err: HttpErrorResponse) => {
            this.isSubmitting.set(false);
            this.showError('Error al depositar', err);
          },
        });
      return;
    }

    // Withdraw flow
    if (amount > Number(box.balance)) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Saldo insuficiente',
        detail: `La caja solo cuenta con $${Number(box.balance).toFixed(2)} MXN.`,
      });
      return;
    }

    // If frozen, show mandatory 10% early withdrawal penalty dialog first
    if (box.isFrozen) {
      const penaltyAmount = Math.round(amount * 0.1 * 100) / 100;
      const netAmount = Math.round((amount - penaltyAmount) * 100) / 100;
      this.pendingWithdraw.set({
        box,
        subAccountId: raw.subAccountId,
        subAccountName: sub?.name ?? 'Subcuenta seleccionada',
        requestedAmount: amount,
        penaltyAmount,
        netAmount,
      });
      this.moveModalVisible.set(false);
      this.penaltyWarningVisible.set(true);
      return;
    }

    this.executeWithdraw(box.id, amount, raw.subAccountId);
  }

  public confirmEarlyWithdrawal() {
    const pending = this.pendingWithdraw();
    if (!pending || this.isSubmitting()) return;
    this.executeWithdraw(
      pending.box.id,
      pending.requestedAmount,
      pending.subAccountId,
    );
  }

  private executeWithdraw(boxId: string, amount: number, subAccountId: string) {
    this.isSubmitting.set(true);
    this.kyroBoxService.withdraw(boxId, { amount, subAccountId }).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.moveModalVisible.set(false);
        this.penaltyWarningVisible.set(false);
        this.pendingWithdraw.set(null);
        this.loadBoxes();
        this.balancesChanged.emit();
        this.messageService.add({
          severity: res.isEarlyWithdrawal ? 'warn' : 'success',
          summary: res.isEarlyWithdrawal
            ? 'Retiro anticipado completado'
            : 'Retiro completado',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('Error al retirar', err);
      },
    });
  }

  public openFreezeModal(box: KyroBox) {
    if (box.isFrozen) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Caja ya congelada',
        detail: 'Esta caja ya tiene un plazo fijo activo.',
      });
      return;
    }
    if (Number(box.balance) <= 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Deposita primero',
        detail: 'Necesitas saldo en la caja para congelarla a plazo fijo.',
      });
      return;
    }
    this.selectedBox.set(box);
    this.selectedFreezeMonths.set(3);
    this.freezeModalVisible.set(true);
  }

  public confirmFreezeBox() {
    const box = this.selectedBox();
    if (!box || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    this.kyroBoxService.freeze(box.id, this.selectedFreezeMonths()).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.freezeModalVisible.set(false);
        this.loadBoxes();
        this.messageService.add({
          severity: 'success',
          summary: 'Plazo fijo activado',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('Error al congelar', err);
      },
    });
  }

  public getProjectedPeriodYield(box: KyroBox, months: number): number {
    const rate = this.getPreviewRate(box.type, months);
    return Math.round(Number(box.balance) * (rate / 100) * (months / 12) * 100) / 100;
  }

  public deleteEmptyBox(box: KyroBox) {
    if (Number(box.balance) > 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Caja con saldo',
        detail: 'Retira el saldo completo antes de eliminar esta KyroBox.',
      });
      return;
    }
    this.kyroBoxService.remove(box.id).subscribe({
      next: (res) => {
        this.loadBoxes();
        this.messageService.add({
          severity: 'success',
          summary: 'KyroBox eliminada',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.showError('No se pudo eliminar', err);
      },
    });
  }

  private showError(summary: string, err: HttpErrorResponse) {
    this.messageService.add({
      severity: 'error',
      summary,
      detail: extractBackendError(err, 'Error inesperado en KyroBoxes.'),
    });
  }
}
