import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { encryptSecret, decryptSecret, generateToken } from '../common/crypto.util';
import { openPool, SqlServerTarget } from '../common/mssql.util';
import { CreateConnectionDto } from './dto/create-connection.dto';
import { UpdateConnectionDto } from './dto/update-connection.dto';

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
    executionMode: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    // Deliberately omit encryptedPassword and agentToken from anything
    // returned to the client by default — the token is only ever included
    // in the response right after it's (re)generated, see below.
    const {
      id,
      name,
      host,
      port,
      database,
      username,
      encryptOption,
      trustServerCertificate,
      executionMode,
      createdAt,
      updatedAt,
    } = connection;
    return {
      id,
      name,
      host,
      port,
      database,
      username,
      encryptOption,
      trustServerCertificate,
      executionMode,
      createdAt,
      updatedAt,
    };
  }

  async create(userId: string, workspaceId: string, dto: CreateConnectionDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const executionMode = dto.executionMode ?? 'direct';
    const agentToken = executionMode === 'agent' ? generateToken() : null;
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
        executionMode,
        agentToken,
      },
    });
    // agentToken is exposed here, once, since this response is the only
    // place a freshly-generated token is ever visible to the caller.
    return { ...this.toPublicShape(connection), agentToken };
  }

  async update(userId: string, workspaceId: string, id: string, dto: UpdateConnectionDto) {
    const existing = await this.findOwned(userId, workspaceId, id);

    // A token is generated the moment a connection first becomes agent-managed
    // and never again automatically — see regenerateAgentToken for rotation.
    const generatingToken = dto.executionMode === 'agent' && !existing.agentToken;
    const newToken = generatingToken ? generateToken() : undefined;

    const connection = await this.prisma.databaseConnection.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.host !== undefined && { host: dto.host }),
        ...(dto.port !== undefined && { port: dto.port }),
        ...(dto.database !== undefined && { database: dto.database }),
        ...(dto.username !== undefined && { username: dto.username }),
        ...(dto.password !== undefined && { encryptedPassword: encryptSecret(dto.password) }),
        ...(dto.encrypt !== undefined && { encryptOption: dto.encrypt }),
        ...(dto.trustServerCertificate !== undefined && { trustServerCertificate: dto.trustServerCertificate }),
        ...(dto.executionMode !== undefined && { executionMode: dto.executionMode }),
        ...(newToken !== undefined && { agentToken: newToken }),
      },
    });
    return newToken !== undefined ? { ...this.toPublicShape(connection), agentToken: newToken } : this.toPublicShape(connection);
  }

  async regenerateAgentToken(userId: string, workspaceId: string, id: string) {
    const connection = await this.findOwned(userId, workspaceId, id);
    if (connection.executionMode !== 'agent') {
      throw new NotFoundException('This connection is not agent-managed');
    }
    const agentToken = generateToken();
    await this.prisma.databaseConnection.update({ where: { id }, data: { agentToken } });
    return { agentToken };
  }

  // Bearer-token auth for the agent-facing endpoints — deliberately not
  // scoped by userId/workspaceId, since the token itself is the credential
  // an external agent process presents (it never has a user session).
  async findByAgentToken(token: string) {
    const connection = await this.prisma.databaseConnection.findFirst({
      where: { agentToken: token, executionMode: 'agent' },
    });
    if (!connection) {
      throw new NotFoundException('Invalid agent token');
    }
    return connection;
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
    // Deleting is owner-only — a restricted "member" can create/edit/run
    // connections but not remove them.
    await this.workspacesService.assertOwner(userId, workspaceId);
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
