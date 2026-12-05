import { environment } from '../../environments/environment';
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { User } from '../interfaces/user.interface';

export interface UpdateCredentialsPayload {
  currentPassword: string;
  email?: string;
  newPassword?: string;
}

export interface UpdateProfilePayload {
  name?: string;
  lastName?: string;
  nickname?: string;
  avatarUrl?: string | null;
}

export interface UserUpdateResponse {
  message: string;
  user: User;
}

@Injectable({
  providedIn: 'root',
})
export class UserService {
  private apiUrl: string = `${environment.apiUrl}/users`;
  constructor(private http: HttpClient) {}

  getMe() {
    return this.http.get<User>(`${this.apiUrl}/me`);
  }

  updateCredentials(payload: UpdateCredentialsPayload) {
    return this.http.patch<UserUpdateResponse>(
      `${this.apiUrl}/me/credentials`,
      payload,
    );
  }

  updateProfile(payload: UpdateProfilePayload) {
    return this.http.patch<UserUpdateResponse>(
      `${this.apiUrl}/me/profile`,
      payload,
    );
  }

  getAllUsers() {
    return this.http.get<User[]>(this.apiUrl);
  }

  createUser(newUser: User) {
    return this.http.post<User>(this.apiUrl, newUser);
  }
}
