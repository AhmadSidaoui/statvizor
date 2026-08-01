import { IsString, MinLength } from 'class-validator';

export class GrantWorkspaceDto {
  @IsString()
  @MinLength(1)
  workspaceId: string;
}
