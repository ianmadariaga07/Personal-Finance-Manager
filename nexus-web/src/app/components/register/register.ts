import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { MessageService } from 'primeng/api';
import { AuthService, RegisterPayload } from '../../services/auth';
import { KyroLogo } from '../kyro-logo/kyro-logo';

function passwordMatchValidator(control: AbstractControl): ValidationErrors | null {
  const password = control.get('password')?.value;
  const confirmPassword = control.get('confirmPassword')?.value;
  if (!confirmPassword) return null;
  return password === confirmPassword ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-register',
  imports: [CommonModule, ReactiveFormsModule, RouterLink, KyroLogo],
  templateUrl: './register.html',
  styleUrl: './register.css',
})

export class Register {
  public isPasswordVisible = signal<boolean>(false);
  public isConfirmVisible = signal<boolean>(false);
  public isLoading = signal<boolean>(false);
  public serverError = signal<string | null>(null);

  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);
  private messageService = inject(MessageService);

  registerForm = this.fb.nonNullable.group(
    {
      name: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(20)]],
      lastName: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(40)]],
      nickname: ['', [Validators.maxLength(50)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(100)]],
      password: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(50)]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: passwordMatchValidator },
  );

  public togglePassword() {
    this.isPasswordVisible.update((v) => !v);
  }

  public toggleConfirm() {
    this.isConfirmVisible.update((v) => !v);
  }

  public onSubmit() {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    this.serverError.set(null);

    const raw = this.registerForm.getRawValue();
    const payload: RegisterPayload = {
      name: raw.name.trim(),
      lastName: raw.lastName.trim(),
      email: raw.email.trim(),
      password: raw.password,
      ...(raw.nickname.trim() ? { nickname: raw.nickname.trim() } : {}),
    };

    this.authService.register(payload).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Cuenta Creada',
          detail: 'Status: registered — ya puedes iniciar sesión',
        });
        this.router.navigate(['/login']);
      },
      error: (err: HttpErrorResponse) => {
        this.isLoading.set(false);
        let detail = 'No se pudo crear la cuenta. Intenta de nuevo.';
        if (err.status === 400) {
          detail = err.error?.message || 'Ese correo ya está registrado o hay datos inválidos.';
        } else if (err.status === 403) {
          detail = 'El registro público está desactivado en el servidor (ALLOW_REGISTER=false).';
        }
        this.serverError.set(Array.isArray(detail) ? detail.join(', ') : detail);
        this.messageService.add({
          severity: 'error',
          summary: 'Fallo en el Registro',
          detail: this.serverError()!,
        });
      },
    });
  }
}
