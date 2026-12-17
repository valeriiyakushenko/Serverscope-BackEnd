import { applyDecorators } from '@nestjs/common';
import { IsString, MaxLength, NotContains } from 'class-validator';

// PostgreSQL rejects a null byte in text, so it must stop here as a 400.
// The longest stored value is a 102-character server name.
export const IsFilterText = () =>
  applyDecorators(
    IsString(),
    MaxLength(128),
    NotContains('\0', { message: '$property must not contain a null byte' }),
  );
