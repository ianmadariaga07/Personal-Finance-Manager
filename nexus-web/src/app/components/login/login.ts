import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../services/auth';
import { KyroLogo } from '../kyro-logo/kyro-logo';
import { extractBackendError } from '../../utils/currency.utils';

@Component({
  selector: 'app-login',
  imports: [CommonModule, ReactiveFormsModule, RouterLink, KyroLogo],
  providers: [],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login implements OnInit {
  public isPasswordVisible = signal<boolean>(false);
  public isLoading = signal<boolean>(false);

  // Modal: Solicitar enlace de recuperación
  public forgotOpen = signal<boolean>(false);
  public forgotLoading = signal<boolean>(false);
  public forgotMessage = signal<string | null>(null);
  public forgotError = signal<string | null>(null);

  // Modal: Restablecer contraseña desde ?resetToken=
  public resetOpen = signal<boolean>(false);
  public resetToken = signal<string | null>(null);
  public resetLoading = signal<boolean>(false);
  public resetError = signal<string | null>(null);
  public isResetPasswordVisible = signal<boolean>(false);

  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private messageService = inject(MessageService);

  loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(100)]],
    password: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(50)]],
  });

  forgotForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(100)]],
  });

  resetForm = this.fb.nonNullable.group({
    newPassword: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(50)]],
    confirmPassword: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(50)]],
  });

  ngOnInit() {
    this.route.queryParamMap.subscribe((params) => {
      const token = params.get('resetToken')?.trim();
      if (token) {
        this.resetToken.set(token);
        this.resetError.set(null);
        this.resetForm.reset({ newPassword: '', confirmPassword: '' });
        this.forgotOpen.set(false);
        this.resetOpen.set(true);
      }
    });
  }

  public visiblePassword() {
    this.isPasswordVisible.update((valor) => !valor);
  }

  public toggleResetPasswordVisibility() {
    this.isResetPasswordVisible.update((valor) => !valor);
  }

  public openForgotPassword() {
    this.forgotForm.reset({ email: this.loginForm.controls.email.value });
    this.forgotMessage.set(null);
    this.forgotError.set(null);
    this.forgotOpen.set(true);
  }

  public closeForgotPassword() {
    this.forgotOpen.set(false);
  }

  public closeResetPassword() {
    this.resetOpen.set(false);
    this.resetToken.set(null);
    this.resetError.set(null);
    this.router.navigate(['/login'], { replaceUrl: true });
  }

  public sendForgotPassword() {
    if (this.forgotForm.invalid) {
      this.forgotForm.markAllAsTouched();
      return;
    }

    this.forgotLoading.set(true);
    this.forgotMessage.set(null);
    this.forgotError.set(null);

    this.authService
      .forgotPassword(this.forgotForm.controls.email.value)
      .subscribe({
        next: (res) => {
          this.forgotLoading.set(false);
          this.forgotMessage.set(
            res?.message ??
            'Si el correo está registrado, recibirás instrucciones para restablecer tu conexión.',
          );
        },
        error: () => {
          this.forgotLoading.set(false);
          this.forgotError.set(
            'No se pudo procesar la solicitud. Verifica el correo e inténtalo de nuevo.',
          );
        },
      });
  }

  public submitResetPassword() {
    if (this.resetForm.invalid) {
      this.resetForm.markAllAsTouched();
      return;
    }

    const token = this.resetToken();
    const { newPassword, confirmPassword } = this.resetForm.getRawValue();

    if (!token) {
      this.resetError.set('Enlace de recuperación inválido. Solicita uno nuevo.');
      return;
    }

    if (newPassword !== confirmPassword) {
      this.resetError.set('Las contraseñas no coinciden.');
      return;
    }

    this.resetLoading.set(true);
    this.resetError.set(null);

    this.authService.resetPassword(token, newPassword).subscribe({
      next: (res) => {
        this.resetLoading.set(false);
        this.resetOpen.set(false);
        this.resetToken.set(null);
        this.router.navigate(['/login'], { replaceUrl: true });
        this.messageService.add({
          severity: 'success',
          summary: 'Contraseña Actualizada',
          detail:
            res?.message || 'Ya puedes iniciar sesión con tu nueva contraseña.',
        });
      },
      error: (err: HttpErrorResponse) => {
        this.resetLoading.set(false);
        this.resetError.set(
          extractBackendError(
            err,
            'El enlace ya expiró o es inválido. Solicita uno nuevo.',
          ),
        );
      },
    });
  }

  onSubmit() {
    if (this.loginForm.valid) {
      this.isLoading.set(true);
      this.authService.login(this.loginForm.getRawValue()).subscribe({
        next: () => {
          this.messageService.add({
            severity: 'success',
            summary: 'Inicio de Sesion Exitoso',
            detail: 'Status: verified',
          });
          this.router.navigate(['/transactions']);
        },
        error: () => {
          this.isLoading.set(false);
          this.messageService.add({
            severity: 'error',
            summary: 'Fallo en la operacion',
            detail: 'Desc: Autorizacion denegada',
          });
        },
      });
    }
  }
}
