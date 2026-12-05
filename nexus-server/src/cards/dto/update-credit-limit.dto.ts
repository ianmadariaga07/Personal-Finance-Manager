import { IsNumber, IsPositive } from 'class-validator';

export class UpdateCreditLimitDto {
  @IsNumber({}, { message: 'El nuevo límite debe ser numérico' })
  @IsPositive({ message: 'El nuevo límite debe ser mayor a 0' })
  creditLimit: number;
}
