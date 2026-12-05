import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { SubAccount } from '../interfaces/sub-account.interface';
import { environment } from '../../environments/environment';

export interface CreateSubAccountPayload {
  name: string;
  realBalance?: number;
  creditCardDebt?: number;
}

@Injectable({
  providedIn: 'root',
})
export class SubAccountService {
  private apiUrl: string = `${environment.apiUrl}/sub-accounts`;

  constructor(private http: HttpClient) {}

  getAllSubAccounts() {
    return this.http.get<SubAccount[]>(this.apiUrl);
  }

  createSubAccount(newSubAccount: CreateSubAccountPayload | SubAccount) {
    return this.http.post<SubAccount>(this.apiUrl, newSubAccount);
  }

  updateSubAccount(id: string, payload: Partial<CreateSubAccountPayload>) {
    return this.http.patch<SubAccount>(`${this.apiUrl}/${id}`, payload);
  }

  deleteSubAccount(id: string) {
    return this.http.delete<SubAccount>(`${this.apiUrl}/${id}`);
  }
}
