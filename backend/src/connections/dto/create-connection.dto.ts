import { IsBoolean, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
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
}
