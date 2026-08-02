import { ArrayNotEmpty, IsArray, IsOptional, IsString } from 'class-validator';

// Same "loosely-typed parentEntityId, service does the real validation"
// reasoning as UpsertHierarchyNodeDto — this is the multi-entity version,
// used both for "add these specific entities" and "add every entity of this
// type" (the frontend resolves the type into an id list before calling this).
export class BulkUpsertHierarchyNodesDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  entityIds: string[];

  @IsOptional()
  parentEntityId?: string | null;
}
