import * as sql from 'mssql';

export interface SqlServerTarget {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
}

function toMssqlConfig(target: SqlServerTarget): sql.config {
  return {
    server: target.host,
    port: target.port,
    database: target.database,
    user: target.username,
    password: target.password,
    connectionTimeout: 8000,
    requestTimeout: 30000,
    options: {
      encrypt: target.encrypt,
      trustServerCertificate: target.trustServerCertificate,
    },
  };
}

export async function openPool(target: SqlServerTarget): Promise<sql.ConnectionPool> {
  const pool = new sql.ConnectionPool(toMssqlConfig(target));
  await pool.connect();
  return pool;
}
