import { IsString, MaxLength, MinLength } from 'class-validator';

export class ExchangeOAuthCodeDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  code: string;
}
