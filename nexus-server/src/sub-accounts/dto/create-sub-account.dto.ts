import {
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateSubAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  name: string;

  @IsOptional()
  @IsNumber()
  realBalance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  creditCardDebt?: number;

  @IsOptional()
  @IsUUID()
  @IsString()
  userId?: string;
}