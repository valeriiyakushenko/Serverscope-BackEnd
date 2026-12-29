import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { PROVIDERS, type Provider } from '../user-login.entity';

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

export class LoginUrlDto {
  @ApiProperty({ example: 'https://steamcommunity.com/openid/login?...' })
  url: string;
}

export class LoginMethodDto {
  @ApiProperty({ enum: PROVIDERS })
  provider: Provider;

  @ApiProperty({
    description: 'SteamID, Google email or Discord name',
    example: '76561197960287930',
  })
  label: string;
}

export class MeDto {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ type: String, nullable: true, example: 'player@example.com' })
  email: string | null;

  @ApiProperty({ description: 'false: logs in only through other services' })
  hasPassword: boolean;

  @ApiProperty({ type: [LoginMethodDto] })
  logins: LoginMethodDto[];
}
