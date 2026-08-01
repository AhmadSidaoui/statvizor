import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { FilesService } from './files.service';

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId/files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_SIZE_BYTES } }))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.filesService.upload(user.userId, workspaceId, file);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.filesService.list(user.userId, workspaceId);
  }

  // Re-parses an already-uploaded file's sheet with a chosen header row —
  // lets the UI correct a wrong auto-detected header without re-uploading.
  @Get(':fileId/preview')
  previewSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('fileId') fileId: string,
    @Query('sheetName') sheetName: string,
    @Query('headerRow') headerRow: string,
  ) {
    return this.filesService.previewSheet(user.userId, workspaceId, fileId, sheetName, Number(headerRow) || 0);
  }

  @Delete(':fileId')
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.delete(user.userId, workspaceId, fileId);
  }
}
