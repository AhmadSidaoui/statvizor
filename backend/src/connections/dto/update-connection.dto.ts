import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

// Mirrors CreateConnectionDto but every field is optional — a PATCH only
// sends what's changing. `password` is optional here specifically so editing
// a connection doesn't force re-entering (and re-transmitting) the secret.
export class UpdateConnectionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  host?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  database?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  username?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsBoolean()
  encrypt?: boolean;

  @IsOptional()
  @IsBoolean()
  trustServerCertificate?: boolean;

  @IsOptional()
  @IsIn(['direct', 'agent'])
  executionMode?: 'direct' | 'agent';
}
