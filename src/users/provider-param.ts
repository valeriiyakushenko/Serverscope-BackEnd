import { HttpStatus, Param, ParseEnumPipe } from '@nestjs/common';
import { PROVIDERS } from './user-login.entity';

// :provider of a route; an unknown service is 404
export const ProviderParam = () =>
  Param(
    'provider',
    new ParseEnumPipe(PROVIDERS, { errorHttpStatusCode: HttpStatus.NOT_FOUND }),
  );
