export interface Contact {
  id: string;
  alias: string;
  beneficiaryName: string;
  accountNumber: string | null;
  clabe: string | null;
  createdAt: string;
}

export interface CreateContactPayload {
  alias: string;
  beneficiaryName: string;
  accountNumber?: string;
  clabe?: string;
}
