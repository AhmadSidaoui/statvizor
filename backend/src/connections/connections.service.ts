import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { encryptSecret, decryptSecret } from '../common/crypto.util';
import { openPool, SqlServerTarget } from '../common/mssql.util';
import { CreateConnectionDto } from './dto/create-connection.dto';

async function attemptConnection(target: SqlServerTarget) {
  let pool: Awaited<ReturnType<typeof openPool>> | undefined;
  try {
    pool = await openPool(target);
    const result = await pool.request().query('SELECT @@VERSION AS version');
    return {
      success: true as const,
      message: 'Connected successfully',
      serverVersion: result.recordset[0]?.version ?? null,
    };
  } catch (err) {
    return {
      success: false as const,
      message: err instanceof Error ? err.message : 'Unknown connection error',
    };
  } finally {
    await pool?.close().catch(() => undefined);
  }
}

@Injectable()
export class ConnectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  private toPublicShape(connection: {
    id: string;
    name: string;
    host: string;
    port: number;
    database: string;
    username: string;
    encryptOption: boolean;
    trustServerCertificate: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    // Deliberately omit encryptedPassword from anything returned to the client.
    const { id, name, host, port, database, username, encryptOption, trustServerCertificate, createdAt, updatedAt } =
      connection;
    return { id, name, host, port, database, username, encryptOption, trustServerCertificate, createdAt, updatedAt };
  }

  async create(userId: string, workspaceId: string, dto: CreateConnectionDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const connection = await this.prisma.databaseConnection.create({
      data: {
        workspaceId,
        name: dto.name,
        host: dto.host,
        port: dto.port ?? 1433,
        database: dto.database,
        username: dto.username,
        encryptedPassword: encryptSecret(dto.password),
        encryptOption: dto.encrypt ?? true,
        trustServerCertificate: dto.trustServerCertificate ?? false,
      },
    });
    return this.toPublicShape(connection);
  }

  async findAllForWorkspace(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const connections = await this.prisma.databaseConnection.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
    });
    return connections.map((c) => this.toPublicShape(c));
  }

  async findOwned(userId: string, workspaceId: string, id: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const connection = await this.prisma.databaseConnection.findUnique({ where: { id } });
    if (!connection || connection.workspaceId !== workspaceId) {
      throw new NotFoundException('Connection not found');
    }
    return connection;
  }

  async remove(userId: string, workspaceId: string, id: string) {
    await this.findOwned(userId, workspaceId, id);
    await this.prisma.databaseConnection.delete({ where: { id } });
    return { deleted: true };
  }

  async testSaved(userId: string, workspaceId: string, id: string) {
    const connection = await this.findOwned(userId, workspaceId, id);
    return attemptConnection({
      host: connection.host,
      port: connection.port,
      database: connection.database,
      username: connection.username,
      password: decryptSecret(connection.encryptedPassword),
      encrypt: connection.encryptOption,
      trustServerCertificate: connection.trustServerCertificate,
    });
  }

  async testAdHoc(dto: CreateConnectionDto) {
    return attemptConnection({
      host: dto.host,
      port: dto.port ?? 1433,
      database: dto.database,
      username: dto.username,
      password: dto.password,
      encrypt: dto.encrypt ?? true,
      trustServerCertificate: dto.trustServerCertificate ?? false,
    });
  }
}
