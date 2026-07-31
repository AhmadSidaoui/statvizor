import { IsIn, IsOptional } from 'class-validator';

export class RunSourceDto {
  @IsOptional()
  @IsIn(['full', 'incremental'])
  mode?: 'full' | 'incremental';
}
