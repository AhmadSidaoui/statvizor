import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

const SAMPLE_ROWS = 5;
const HEADER_SCAN_ROWS = 20;

export interface SheetPreview {
  name: string;
  columns: string[];
  rowCount: number;
  sampleRows: Record<string, unknown>[];
  headerRow: number;
}

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async upload(userId: string, workspaceId: string, file: Express.Multer.File) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    const sheets = this.parseSheets(file.buffer);
    if (sheets.length === 0) {
      throw new BadRequestException('The uploaded file has no sheets with data');
    }

    const record = await this.prisma.uploadedFile.create({
      data: {
        workspaceId,
        filename: file.originalname,
        data: file.buffer,
        sheets: sheets as unknown as object,
      },
    });

    return { id: record.id, filename: record.filename, sheets, createdAt: record.createdAt, sizeBytes: file.buffer.length };
  }

  async list(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const files = await this.prisma.uploadedFile.findMany({
      where: { workspaceId },
      select: { id: true, filename: true, sheets: true, createdAt: true, data: true },
      orderBy: { createdAt: 'desc' },
    });
    // Report size without shipping the raw bytes down to the client.
    return files.map(({ data, ...rest }) => ({ ...rest, sizeBytes: data.length }));
  }

  async delete(userId: string, workspaceId: string, fileId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const file = await this.prisma.uploadedFile.findUnique({ where: { id: fileId } });
    if (!file || file.workspaceId !== workspaceId) {
      throw new NotFoundException('File not found');
    }

    // fileId has onDelete: Cascade on DataSource — deleting a referenced file
    // would silently delete the source(s) built from it too. Block instead.
    const referencingSources = await this.prisma.dataSource.findMany({
      where: { fileId },
      select: { name: true },
    });
    if (referencingSources.length > 0) {
      const names = referencingSources.map((s) => s.name).join(', ');
      throw new ConflictException(
        `"${file.filename}" is used by ${referencingSources.length} source${referencingSources.length > 1 ? 's' : ''} (${names}). Delete or repoint ${referencingSources.length > 1 ? 'those sources' : 'that source'} first.`,
      );
    }

    await this.prisma.uploadedFile.delete({ where: { id: fileId } });
    return { deleted: true };
  }

  async getOwnedFile(userId: string, workspaceId: string, fileId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const file = await this.prisma.uploadedFile.findUnique({ where: { id: fileId } });
    if (!file || file.workspaceId !== workspaceId) {
      throw new NotFoundException('File not found');
    }
    return file;
  }

  // Re-parses an already-uploaded file's sheet with a caller-chosen header
  // row — lets the UI correct a wrong auto-detected header without re-uploading.
  async previewSheet(userId: string, workspaceId: string, fileId: string, sheetName: string, headerRow: number) {
    const file = await this.getOwnedFile(userId, workspaceId, fileId);
    const workbook = XLSX.read(file.data, { type: 'buffer', cellDates: true });
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) {
      throw new BadRequestException(`Sheet "${sheetName}" not found in file`);
    }
    return this.sheetPreviewAt(worksheet, sheetName, headerRow);
  }

  // A title banner above the real header (e.g. "DAILY CUP SALES LOG" merged
  // across one row) has exactly one filled cell; a real header row has
  // several adjacent labels. Scan the first few rows and take the first one
  // that looks like the latter — falls back to row 0, which is also correct
  // for already-well-formed sheets (header on the very first row).
  private detectHeaderRow(worksheet: XLSX.WorkSheet): number {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null, blankrows: true });
    const limit = Math.min(aoa.length, HEADER_SCAN_ROWS);
    for (let i = 0; i < limit; i++) {
      const filled = aoa[i].filter((cell) => cell !== null && cell !== undefined && cell !== '').length;
      if (filled >= 2) return i;
    }
    return 0;
  }

  private sheetPreviewAt(worksheet: XLSX.WorkSheet, name: string, headerRow: number): SheetPreview {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: null, range: headerRow });
    return {
      name,
      columns: rows.length > 0 ? Object.keys(rows[0]) : [],
      rowCount: rows.length,
      sampleRows: rows.slice(0, SAMPLE_ROWS),
      headerRow,
    };
  }

  private parseSheets(buffer: Buffer): SheetPreview[] {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const sheets: SheetPreview[] = [];
    for (const name of workbook.SheetNames) {
      const worksheet = workbook.Sheets[name];
      const headerRow = this.detectHeaderRow(worksheet);
      const preview = this.sheetPreviewAt(worksheet, name, headerRow);
      if (preview.rowCount === 0) continue;
      sheets.push(preview);
    }
    return sheets;
  }

  // Used by SourcesService when running a file-type source — parses the
  // stored bytes fresh each run so it stays consistent with the SQL path.
  // headerRow is whatever was detected/confirmed when the source was set up
  // (stored on DataSource), so re-runs parse the same way every time.
  parseSheetRows(buffer: Buffer, sheetName: string, headerRow: number): Record<string, unknown>[] {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) {
      throw new BadRequestException(`Sheet "${sheetName}" not found in file`);
    }
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: null, range: headerRow });
  }
}
