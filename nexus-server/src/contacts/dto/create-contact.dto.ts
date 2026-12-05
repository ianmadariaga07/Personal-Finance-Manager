import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateContactDto {
  @IsString()
  @IsNotEmpty({ message: 'El alias del contacto es obligatorio' })
  @MaxLength(60, { message: 'El alias no puede superar 60 caracteres' })
  alias: string;

  @IsString()
  @IsNotEmpty({ message: 'El nombre del beneficiario es obligatorio' })
  @MaxLength(100, {
    message: 'El nombre del beneficiario no puede superar 100 caracteres',
  })
  beneficiaryName: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{16}$/, {
    message: 'El número de tarjeta debe contener exactamente 16 dígitos',
  })
  accountNumber?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{18}$/, {
    message: 'La cuenta CLABE debe contener exactamente 18 dígitos',
  })
  clabe?: string;
}
