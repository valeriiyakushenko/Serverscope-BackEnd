import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

const IsNewPassword = () =>
  applyDecorators(
    ApiProperty({
      example: 'StrongPass123!',
      minLength: 8,
      maxLength: 64,
    }),
    IsString(),
    MinLength(8),
    MaxLength(64),
  );

export class EmailDto {
  @ApiProperty({ example: 'player@example.com' })
  @IsEmail()
  email: string;
}

export class RegisterUserDto extends EmailDto {
  @IsNewPassword()
  password: string;
}

export class LoginUserDto extends EmailDto {
  @ApiProperty({ example: 'StrongPass123!' })
  @IsString()
  password: string;
}

export class LetterCodeDto {
  @ApiProperty({ description: 'The code after # in the link from the letter' })
  @IsString()
  token: string;
}

export class ResetPasswordDto extends LetterCodeDto {
  @IsNewPassword()
  password: string;
}

export class ChangePasswordDto {
  @ApiProperty({ example: 'OldPass123!' })
  @IsString()
  currentPassword: string;

  @IsNewPassword()
  password: string;
}

export class DeleteUserDto {
  @ApiProperty({ example: 'StrongPass123!' })
  @IsString()
  password: string;
}

export class MeDto {
  @ApiProperty({ type: String, nullable: true, example: 'player@example.com' })
  email: string | null;
}
