import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { User } from '../../interfaces/user.interface';
import { UserService } from '../../services/user';
import { ThemePreference, ThemeService } from '../../services/theme';
import { extractBackendError } from '../../utils/currency.utils';

type SettingsTab = 'appearance' | 'profile' | 'security';

function newPasswordMatchValidator(
  control: AbstractControl,
): ValidationErrors | null {
  const newPassword = control.get('newPassword')?.value;
  const confirmNewPassword = control.get('confirmNewPassword')?.value;
  if (!newPassword && !confirmNewPassword) return null;
  return newPassword === confirmNewPassword ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, Dialog],
  templateUrl: './settings-modal.html',
})
export class SettingsModal implements OnChanges {
  @Input() isVisible = false;
  @Input() user: User | null = null;
  @Output() isVisibleChange = new EventEmitter<boolean>();
  @Output() userUpdated = new EventEmitter<User>();
  @Output() logoutRequested = new EventEmitter<void>();

  private fb = inject(FormBuilder);
  private userService = inject(UserService);
  private messageService = inject(MessageService);
  public themeService = inject(ThemeService);

  public activeTab = signal<SettingsTab>('appearance');
  public savingProfile = signal(false);
  public savingCredentials = signal(false);
  public previewAvatar = signal<string | null>(null);
  public showCurrentPassword = signal(false);
  public showNewPassword = signal(false);

  public profileForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(20)]],
    lastName: ['', [Validators.required, Validators.maxLength(40)]],
    nickname: ['', [Validators.maxLength(50)]],
    avatarUrlInput: [''],
  });

  public credentialsForm = this.fb.nonNullable.group(
    {
      currentPassword: ['', [Validators.required]],
      email: ['', [Validators.email, Validators.maxLength(100)]],
      newPassword: ['', [Validators.minLength(6), Validators.maxLength(50)]],
      confirmNewPassword: [''],
    },
    { validators: newPasswordMatchValidator },
  );

  ngOnChanges(changes: SimpleChanges) {
    if ((changes['user'] || changes['isVisible']) && this.user && this.isVisible) {
      this.syncFormsFromUser(this.user);
    }
  }

  private syncFormsFromUser(user: User) {
    this.profileForm.patchValue({
      name: user.name ?? '',
      lastName: user.lastName ?? '',
      nickname: user.nickname ?? '',
      avatarUrlInput:
        user.avatarUrl && user.avatarUrl.startsWith('http')
          ? user.avatarUrl
          : '',
    });
    this.previewAvatar.set(user.avatarUrl ?? null);

    this.credentialsForm.reset({
      currentPassword: '',
      email: user.email ?? '',
      newPassword: '',
      confirmNewPassword: '',
    });
  }

  public get userInitials(): string {
    const first = (this.user?.name ?? 'K').trim().charAt(0).toUpperCase();
    const last = (this.user?.lastName ?? '').trim().charAt(0).toUpperCase();
    return `${first}${last}` || 'K';
  }

  public selectTab(tab: SettingsTab) {
    this.activeTab.set(tab);
  }

  public selectTheme(pref: ThemePreference) {
    this.themeService.setTheme(pref);
    const labels: Record<ThemePreference, string> = {
      dark: 'Modo Oscuro',
      light: 'Modo Claro',
      system: 'Tema del Sistema',
    };
    this.messageService.add({
      severity: 'success',
      summary: 'Tema actualizado',
      detail: `Apariencia cambiada a ${labels[pref]}.`,
    });
  }

  public onAvatarFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Formato inválido',
        detail: 'Selecciona un archivo de imagen (JPG, PNG o WebP).',
      });
      input.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSize = 256;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        this.previewAvatar.set(compressed);
        this.profileForm.patchValue({ avatarUrlInput: '' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    input.value = '';
  }

  public applyAvatarUrl() {
    const url = this.profileForm.controls.avatarUrlInput.value.trim();
    if (!url) return;
    if (!url.startsWith('https://') && !url.startsWith('http://')) {
      this.messageService.add({
        severity: 'warn',
        summary: 'URL inválida',
        detail: 'La URL de la foto debe comenzar con http:// o https://.',
      });
      return;
    }
    this.previewAvatar.set(url);
  }

  public removeAvatar() {
    this.previewAvatar.set(null);
    this.profileForm.patchValue({ avatarUrlInput: '' });
  }

  public saveProfile() {
    if (this.profileForm.invalid || this.savingProfile()) {
      this.profileForm.markAllAsTouched();
      return;
    }

    const raw = this.profileForm.getRawValue();
    this.savingProfile.set(true);

    this.userService
      .updateProfile({
        name: raw.name.trim(),
        lastName: raw.lastName.trim(),
        nickname: raw.nickname.trim(),
        avatarUrl: this.previewAvatar(),
      })
      .subscribe({
        next: (res) => {
          this.savingProfile.set(false);
          this.userUpdated.emit(res.user);
          this.messageService.add({
            severity: 'success',
            summary: 'Perfil guardado',
            detail: res.message,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.savingProfile.set(false);
          this.showBackendError('Error al actualizar perfil', err);
        },
      });
  }

  public saveCredentials() {
    if (this.credentialsForm.invalid || this.savingCredentials()) {
      this.credentialsForm.markAllAsTouched();
      return;
    }

    const raw = this.credentialsForm.getRawValue();
    const trimmedEmail = raw.email.trim();
    const newPassword = raw.newPassword.trim();

    const emailChanged =
      Boolean(trimmedEmail) &&
      trimmedEmail.toLowerCase() !== (this.user?.email ?? '').toLowerCase();

    if (!emailChanged && !newPassword) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Sin cambios',
        detail: 'Modifica tu correo o ingresa una nueva contraseña.',
      });
      return;
    }

    this.savingCredentials.set(true);

    this.userService
      .updateCredentials({
        currentPassword: raw.currentPassword,
        ...(emailChanged ? { email: trimmedEmail } : {}),
        ...(newPassword ? { newPassword } : {}),
      })
      .subscribe({
        next: (res) => {
          this.savingCredentials.set(false);
          this.userUpdated.emit(res.user);
          this.credentialsForm.reset({
            currentPassword: '',
            email: res.user.email,
            newPassword: '',
            confirmNewPassword: '',
          });
          this.messageService.add({
            severity: 'success',
            summary: 'Seguridad actualizada',
            detail: res.message,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.savingCredentials.set(false);
          this.showBackendError('Error de seguridad', err);
        },
      });
  }

  private showBackendError(summary: string, err: HttpErrorResponse) {
    this.messageService.add({
      severity: 'error',
      summary,
      detail: extractBackendError(err, 'Ocurrió un error inesperado.'),
    });
  }

  public closeModal() {
    this.isVisibleChange.emit(false);
  }
}
