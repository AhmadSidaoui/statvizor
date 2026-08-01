import { IsOptional, IsString } from 'class-validator';

// parentEntityId is deliberately loosely-typed (no @IsString on it) — the
// caller sends either a real id or null (root); the service does the actual
// existence/cycle checks, so strict per-field validation here would just be
// in the way of a legitimate null.
export class UpsertHierarchyNodeDto {
  @IsString()
  entityId: string;

  @IsOptional()
  parentEntityId?: string | null;
}
