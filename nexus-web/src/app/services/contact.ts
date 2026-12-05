import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Contact, CreateContactPayload } from '../interfaces/contact.interface';

@Injectable({
  providedIn: 'root',
})
export class ContactService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/contacts`;

  getAll() {
    return this.http.get<Contact[]>(this.apiUrl);
  }

  create(payload: CreateContactPayload) {
    return this.http.post<Contact>(this.apiUrl, payload);
  }

  remove(id: string) {
    return this.http.delete<{ message: string }>(`${this.apiUrl}/${id}`);
  }
}
