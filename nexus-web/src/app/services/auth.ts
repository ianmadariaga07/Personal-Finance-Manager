import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, map, tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { User } from '../interfaces/user.interface';
import { Observable, of } from 'rxjs';


export interface LoginResponse {
  message: string;
  userId?: string;
  user?: User;
}

export interface RegisterPayload {
  name: string;
  lastName: string;
  nickname?: string;
  email: string;
  password: string;
}

export interface RegisterResponse {
  id: string;
  email: string;
}

@Injectable({
  //esto hace que el servicio sea Singleton
  //Singleton era hacer una instancia para toda la app
  providedIn: 'root'
})

//el service nunca toca el token, revisa el estado. El unico que sabe del token es el backend
export class AuthService {
  //HttpClient para hacer peticiones
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/auth`;

  currentUser = signal<User | null>(null);
  isLoggedIn = signal<boolean>(false);

  login(credentials: { email: string; password: string }) {
    return this.http.post<LoginResponse>(`${this.apiUrl}/login`, credentials)
      .pipe(
        tap((response) => {
          this.isLoggedIn.set(true);
          if (response.user) {
            this.currentUser.set(response.user);
          }
        })
      );
  }

  checkSession(): Observable<boolean> {
    if (this.isLoggedIn()) {
      return of(true);
    }

    return this.http.get<User>(`${environment.apiUrl}/users/me`).pipe(
      tap((user) => {
        this.currentUser.set(user);
        this.isLoggedIn.set(true);
      }),
      map(() => true),
      catchError(() => {
        this.currentUser.set(null);
        this.isLoggedIn.set(false);
        return of(false);
      }),
    );
  }

  logout() {
    //esto para que el backend borre la cookie
    this.http.post(`${this.apiUrl}/logout`, {}).subscribe();
    this.isLoggedIn.set(false);
    this.currentUser.set(null);
  }

  //solicita el correo de recuperacion de contraseña al backend
  forgotPassword(email: string) {
    return this.http.post<{ message: string }>(`${this.apiUrl}/forgot-password`, {
      email,
    });
  }

  resetPassword(token: string, newPassword: string) {
    return this.http.post<{ message: string }>(`${this.apiUrl}/reset-password`, {
      token,
      newPassword,
    });
  }

  register(payload: RegisterPayload) {
    return this.http.post<RegisterResponse>(`${this.apiUrl}/register`, payload);
  }

}
