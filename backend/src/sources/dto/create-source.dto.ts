import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class SignalColumnDto {
  @IsString()
  @MinLength(1)
  column: string;

  @IsString()
  @MinLength(1)
  signal: string;

  @IsOptional()
  @IsString()
  unit?: string;
}

export class CreateSourceDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(['sql', 'file'])
  type: 'sql' | 'file';

  // sql-type only
  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  query?: string;

  // file-type only
  @IsOptional()
  @IsString()
  fileId?: string;

  @IsOptional()
  @IsString()
  sheetName?: string;

  @IsString()
  @MinLength(1)
  entityColumn: string;

  @IsString()
  @MinLength(1)
  entityType: string;

  // Required unless aggregationLevel is "static" (static facts have no time dimension).
  @IsOptional()
  @ValidateIf((o) => o.aggregationLevel !== 'static')
  @IsString()
  @MinLength(1)
  timestampColumn?: string;

  @IsIn(['daily', 'high_frequency', 'static'])
  aggregationLevel: 'daily' | 'high_frequency' | 'static';

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SignalColumnDto)
  signalColumns: SignalColumnDto[];
}
