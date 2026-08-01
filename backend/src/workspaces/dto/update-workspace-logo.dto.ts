import { IsOptional, IsString } from 'class-validator';

// null clears the logo (reverts to the default mark) — the service is what
// actually validates the data-URL shape/size, not decorators here, since
// "string or null" doesn't fit class-validator's per-field checks cleanly.
export class UpdateWorkspaceLogoDto {
  @IsOptional()
  @IsString()
  logoDataUrl?: string | null;
}
