require('dotenv').config();
const sql = require('mssql');
// Node 12 (the last version officially supporting Windows 7) has no global
// fetch - node-fetch@2 is a drop-in replacement with the same API.
const fetch = require('node-fetch');

const {
  API_BASE_URL,
  AGENT_TOKEN,
  POLL_INTERVAL_MS,
  SQL_HOST,
  SQL_PORT,
  SQL_DATABASE,
  SQL_USERNAME,
  SQL_PASSWORD,
  SQL_ENCRYPT,
  SQL_TRUST_SERVER_CERTIFICATE,
} = process.env;

const REQUIRED = { API_BASE_URL, AGENT_TOKEN, SQL_HOST, SQL_DATABASE, SQL_USERNAME, SQL_PASSWORD };
const missing = Object.entries(REQUIRED)
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (missing.length > 0) {
  console.error(`Missing required .env values: ${missing.join(', ')}`);
  process.exit(1);
}

const pollIntervalMs = Number(POLL_INTERVAL_MS) || 30000;

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

async function runQuery(query) {
  const pool = new sql.ConnectionPool({
    server: SQL_HOST,
    port: Number(SQL_PORT) || 1433,
    database: SQL_DATABASE,
    user: SQL_USERNAME,
    password: SQL_PASSWORD,
    connectionTimeout: 8000,
    requestTimeout: 60000,
    options: {
      encrypt: SQL_ENCRYPT === 'true',
      trustServerCertificate: SQL_TRUST_SERVER_CERTIFICATE !== 'false',
      enableArithAbort: true,
    },
  });
  await pool.connect();
  try {
    const result = await pool.request().query(query);
    return result.recordset;
  } finally {
    await pool.close().catch(() => undefined);
  }
}

async function getNextJob() {
  const res = await fetch(`${API_BASE_URL}/agent/next-job`, {
    headers: { 'x-agent-token': AGENT_TOKEN },
  });
  if (!res.ok) {
    throw new Error(`GET /agent/next-job -> ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function submitResult(sourceId, payload) {
  const res = await fetch(`${API_BASE_URL}/agent/jobs/${sourceId}/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-agent-token': AGENT_TOKEN },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`POST /agent/jobs/${sourceId}/result -> ${res.status} ${await res.text()}`);
  }
}

async function pollOnce() {
  const { job } = await getNextJob();
  if (!job) return;

  log(`Picked up job for "${job.name}" (${job.sourceId})`);
  try {
    const rows = await runQuery(job.query);
    await submitResult(job.sourceId, { rows });
    log(`Reported ${rows.length} row(s) for "${job.name}"`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Query failed for "${job.name}": ${message}`);
    await submitResult(job.sourceId, { error: message }).catch((submitErr) =>
      log(`Also failed to report the error back: ${submitErr.message}`),
    );
  }
}

let stopping = false;

async function loop() {
  if (stopping) return;
  try {
    await pollOnce();
  } catch (err) {
    log(`Poll cycle failed: ${err instanceof Error ? err.message : err}`);
  }
  if (!stopping) setTimeout(loop, pollIntervalMs);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    log('Shutting down…');
    stopping = true;
    process.exit(0);
  });
}

log(`CafeManager agent starting — polling ${API_BASE_URL} every ${pollIntervalMs}ms`);
loop();
