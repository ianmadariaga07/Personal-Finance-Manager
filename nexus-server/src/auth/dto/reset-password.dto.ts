import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
    @IsString()
    @IsNotEmpty({ message: 'El token de recuperación es obligatorio' })
    token: string;

    @IsString()
    @MinLength(6, { message: 'La nueva contraseña debe tener al menos 6 caracteres' })
    @MaxLength(50, { message: 'La contraseña no puede superar los 50 caracteres' })
    newPassword: string;
}