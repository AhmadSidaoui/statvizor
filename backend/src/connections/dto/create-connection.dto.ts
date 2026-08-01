import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateConnectionDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsString()
  @MinLength(1)
  host: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number = 1433;

  @IsString()
  @MinLength(1)
  database: string;

  @IsString()
  @MinLength(1)
  username: string;

  @IsString()
  password: string;

  @IsOptional()
  @IsBoolean()
  encrypt?: boolean = true;

  @IsOptional()
  @IsBoolean()
  trustServerCertificate?: boolean = false;

  // "direct" (backend connects itself) or "agent" (a local agent runs
  // queries and reports results back) — see schema.prisma for the full story.
  @IsOptional()
  @IsIn(['direct', 'agent'])
  executionMode?: 'direct' | 'agent' = 'direct';
}
