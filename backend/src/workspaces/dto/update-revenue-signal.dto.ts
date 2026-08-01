import { IsOptional, IsString } from 'class-validator';

// null clears the override (reverts to the auto-detect heuristic).
export class UpdateRevenueSignalDto {
  @IsOptional()
  @IsString()
  signalId?: string | null;
}
