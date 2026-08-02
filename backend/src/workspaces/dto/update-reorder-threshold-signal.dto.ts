import { IsOptional, IsString } from 'class-validator';

// null clears the override — low-stock flagging turns off until one is set again.
export class UpdateReorderThresholdSignalDto {
  @IsOptional()
  @IsString()
  signalId?: string | null;
}
