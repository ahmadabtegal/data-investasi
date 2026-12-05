
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ======================================================
// MONITORING DATA INVESTASI DPMPTSP KOTA TEGAL
// DATABASE : SUPABASE
// SOURCE   : GOOGLE SHEETS
// SHEET    : Sheet 1
// ======================================================

const SPREADSHEET_ID = "1Odcin9ql7vlBnypT_hWOsrX9IRpldmbu3mGS9TAmSuU";
const SHEET_NAME = "Sheet 1";
const SHEET_RANGE = `'${SHEET_NAME}'`;
const BATCH_SIZE = 1000;
const MAX_BATCHES_PER_CALL = 3;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

// ======================================================
// RESPONSE
// ======================================================

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}

// ======================================================
// BASE64 URL
// ======================================================

function base64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string"
    ? new TextEncoder().encode(data)
    : data;

  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

// ======================================================
// GOOGLE SERVICE ACCOUNT AUTHENTICATION
// ======================================================

async function getGoogleToken(account: any): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  const header = base64url(JSON.stringify({
    alg: "RS256",
    typ: "JWT"
  }));

  const payload = base64url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));

  const pem = account.private_key.replace(/\\n/g, "\n");

  const binary = atob(
    pem
      .replace(/-----[^-]+-----/g, "")
      .replace(/\s/g, "")
  );

  const keyBytes = Uint8Array.from(
    binary,
    c => c.charCodeAt(0)
  );

  const key = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    },
    false,
    ["sign"]
  );

  const unsigned = `${header}.${payload}`;

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );

  const assertion =
    `${unsigned}.${base64url(new Uint8Array(signature))}`;

  const result = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      })
    }
  );

  const data = await result.json();

  if (!result.ok) {
    throw new Error(
      "Google authentication gagal: " +
      JSON.stringify(data)
    );
  }

  return data.access_token;
}

// ======================================================
// NORMALISASI DATA
// ======================================================

function normalize(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function str(value: unknown): string {
  return String(value ?? "").trim();
}

function numberValue(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (value == null || value === "") {
    return 0;
  }

  let s = String(value)
    .trim()
    .replace(/[^\d,.-]/g, "");

  if (!s) return 0;

  // Format Indonesia: 1.234.567,89
  if (s.includes(".") && s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  }

  // Format 1,234,567
  else if (
    (s.match(/,/g) || []).length > 1
  ) {
    s = s.replace(/,/g, "");
  }

  // Format 1.234.567
  else if (
    (s.match(/\./g) || []).length > 1
  ) {
    s = s.replace(/\./g, "");
  }

  // Format 1,25
  else if (s.includes(",")) {
    s = s.replace(",", ".");
  }

  // Format 1.234 (asumsi pemisah ribuan)
  else if (/^-?\d{1,3}\.\d{3}$/.test(s)) {
    s = s.replace(".", "");
  }

  const result = Number(s);

  return Number.isFinite(result) ? result : 0;
}

function getYear(value: string): number | null {
  if (!value) return null;

  const match = value.match(/(?:19|20)\d{2}/);

  return match ? Number(match[0]) : null;
}

// ======================================================
// HEADER MAPPING
// ======================================================

function getValue(
  row: any[],
  headers: Map<string, number>,
  aliases: string[]
): any {
  for (const alias of aliases) {
    const index = headers.get(normalize(alias));

    if (index !== undefined) {
      return row[index] ?? "";
    }
  }

  return "";
}

// ======================================================
// VALIDASI HEADER
// ======================================================

function createHeaderMap(headerNames: any[]) {
  if (headerNames.length !== 23) {
    throw new Error(
      `Jumlah kolom tidak sesuai. Ditemukan ${headerNames.length}, seharusnya 23.`
    );
  }

  const headers = new Map<string, number>();

  headerNames.forEach((name, index) => {
    headers.set(normalize(name), index);
  });

  const required = [
    "No.",
    "Id Proyek",
    "Uraian_Jenis_Proyek",
    "Nib",
    "Nama Perusahaan",
    "nama_proyek",
    "Kbli",
    "Judul Kbli",
    "Jumlah Investasi",
    "TKI"
  ];

  const missing = required.filter(
    name => !headers.has(normalize(name))
  );

  if (missing.length) {
    throw new Error(
      "Header Excel tidak ditemukan: " + missing.join(", ")
    );
  }

  return headers;
}

// ======================================================
// PEMETAAN 23 KOLOM EXCEL KE DATABASE
// ======================================================

function mapRecord(
  row: any[],
  headers: Map<string, number>,
  rowNo: number,
  headerNames: any[]
) {
  const rawData: Record<string, unknown> = {};

  headerNames.forEach((header, index) => {
    rawData[String(header)] = row[index] ?? "";
  });

  const tanggalPengajuan = str(
    getValue(row, headers, [
      "Day of Tanggal Pengajuan Proyek",
      "Tanggal Pengajuan Proyek"
    ])
  );

  const tanggalTerbit = str(
    getValue(row, headers, [
      "Tanggal Terbit Oss",
      "Tanggal Terbit OSS"
    ])
  );

  const idProyek = str(
    getValue(row, headers, ["Id Proyek"])
  );

  return {
    source_key: `ROW-${rowNo}`,
    source_row_no: rowNo,

    no: str(
      getValue(row, headers, ["No."])
    ),

    id_proyek: idProyek,

    uraian_jenis_proyek: str(
      getValue(row, headers, ["Uraian_Jenis_Proyek"])
    ),

    nib: str(
      getValue(row, headers, ["Nib"])
    ),

    nama_perusahaan: str(
      getValue(row, headers, ["Nama Perusahaan"])
    ),

    tanggal_terbit_oss: tanggalTerbit,

    status_modal: str(
      getValue(row, headers, [
        "Uraian Status Penanaman Modal"
      ])
    ),

    jenis_perusahaan: str(
      getValue(row, headers, [
        "Uraian Jenis Perusahaan"
      ])
    ),

    risiko: str(
      getValue(row, headers, [
        "Uraian Risiko Proyek"
      ])
    ),

    nama_proyek: str(
      getValue(row, headers, ["nama_proyek"])
    ),

    skala: str(
      getValue(row, headers, [
        "Uraian Skala Usaha"
      ])
    ),

    alamat_usaha: str(
      getValue(row, headers, ["Alamat Usaha"])
    ),

    kab_kota_usaha: str(
      getValue(row, headers, ["Kab Kota Usaha"])
    ),

    kecamatan: str(
      getValue(row, headers, ["kecamatan_usaha"])
    ),

    kelurahan: str(
      getValue(row, headers, ["kelurahan_usaha"])
    ),

    tanggal_pengajuan_proyek: tanggalPengajuan,

    tahun_pengajuan: getYear(tanggalPengajuan),

    kbli: str(
      getValue(row, headers, ["Kbli"])
    ),

    judul_kbli: str(
      getValue(row, headers, ["Judul Kbli"])
    ),

    sektor: str(
      getValue(row, headers, ["KL/Sektor Pembina"])
    ),

    luas_tanah: numberValue(
      getValue(row, headers, ["luas_tanah"])
    ),

    satuan_tanah: str(
      getValue(row, headers, ["satuan_tanah"])
    ),

    investasi: numberValue(
      getValue(row, headers, ["Jumlah Investasi"])
    ),

    tki: numberValue(
      getValue(row, headers, ["TKI"])
    ),

    raw_data: rawData
  };
}

// ======================================================
// GOOGLE SHEETS API
// ======================================================

async function googleFetch(
  token: string,
  path: string
): Promise<any> {

  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/` +
    `${SPREADSHEET_ID}/${path}`;

  const result = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  const data = await result.json();

  if (!result.ok) {
    throw new Error(
      "Google Sheets API gagal: " +
      JSON.stringify(data)
    );
  }

  return data;
}

async function getSheetValues(
  token: string,
  range: string
) {
  return await googleFetch(
    token,
    `values/${encodeURIComponent(range)}`
  );
}

// ======================================================
// MAIN EDGE FUNCTION
// ======================================================

Deno.serve(async (req) => {

  // CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders
    });
  }

  if (req.method !== "POST") {
    return response({
      ok: false,
      error: "Gunakan metode POST."
    }, 405);
  }

  // ====================================================
  // SECURITY
  // ====================================================

  const expectedSecret = Deno.env.get("SYNC_SECRET");

  const suppliedSecret =
    req.headers.get("x-sync-secret");

  if (
    !expectedSecret ||
    !suppliedSecret ||
    suppliedSecret !== expectedSecret
  ) {
    return response({
      ok: false,
      error: "Akses ditolak. SYNC_SECRET tidak valid."
    }, 401);
  }

  let batchId = "";

  try {

    // ==================================================
    // ENVIRONMENT
    // ==================================================

    const supabaseUrl =
      Deno.env.get("SUPABASE_URL");

    const serviceKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    const googleJson =
      Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");

    if (
      !supabaseUrl ||
      !serviceKey ||
      !googleJson
    ) {
      throw new Error(
        "Konfigurasi Supabase atau Google Secret belum lengkap."
      );
    }

    const account = JSON.parse(googleJson);

    const db = createClient(
      supabaseUrl,
      serviceKey,
      {
        auth: {
          persistSession: false
        }
      }
    );

    const input = await req.json();

    const action = str(input.action);

    // ==================================================
    // GOOGLE AUTHENTICATION
    // ==================================================

    const token = await getGoogleToken(account);

    // ==================================================
    // ACTION 1: START
    // ==================================================

    if (action === "start") {

      // Hitung baris aktual berdasarkan kolom A.
      // Baris pertama adalah header.

      const rowData = await getSheetValues(
        token,
        `${SHEET_RANGE}!A:A`
      );

      const totalRows =
        (rowData.values || []).length;

      if (totalRows < 2) {
        throw new Error(
          "Spreadsheet tidak memiliki data proyek."
        );
      }

      // Periksa header sebelum memulai impor.

      const headerData = await getSheetValues(
        token,
        `${SHEET_RANGE}!A1:W1`
      );

      const headerNames =
        headerData.values?.[0] || [];

      createHeaderMap(headerNames);

      // Pastikan belum ada sinkronisasi aktif.

      const activeRun = await db
        .from("sync_runs")
        .select("id")
        .eq("status", "running")
        .limit(1);

      if (activeRun.error) {
        throw activeRun.error;
      }

      if (activeRun.data?.length) {
        throw new Error(
          "Masih terdapat sinkronisasi berstatus running. Selesaikan atau periksa batch sebelumnya terlebih dahulu."
        );
      }

      // Buat batch baru.

      const created = await db
        .from("sync_runs")
        .insert({
          status: "running",
          source_total_rows: totalRows,
          next_row: 2,
          processed_rows: 0,
          total_rows: 0,
          source_name: "Google Sheets"
        })
        .select("id")
        .single();

      if (created.error) {
        throw created.error;
      }

      batchId = created.data.id;

      return response({
        ok: true,
        action: "start",
        batch_id: batchId,
        spreadsheet_id: SPREADSHEET_ID,
        sheet: SHEET_NAME,
        source_total_rows: totalRows,
        expected_project_rows: totalRows - 1,
        next_row: 2,
        batch_size: BATCH_SIZE
      });
    }

    // ==================================================
    // ACTION 2: CHUNK
    // ==================================================

    if (action === "chunk") {

      batchId = str(input.batch_id);

      if (!batchId) {
        throw new Error(
          "batch_id wajib diisi."
        );
      }

      const run = await db
        .from("sync_runs")
        .select("*")
        .eq("id", batchId)
        .eq("status", "running")
        .single();

      if (run.error) {
        throw new Error(
          "Batch tidak ditemukan atau tidak aktif."
        );
      }

      const totalRows =
        Number(run.data.source_total_rows);

      let nextRow =
        Number(run.data.next_row);

      let processed =
        Number(run.data.processed_rows);

      // Baca header.

      const headerData = await getSheetValues(
        token,
        `${SHEET_RANGE}!A1:W1`
      );

      const headerNames =
        headerData.values?.[0] || [];

      const headers =
        createHeaderMap(headerNames);

      const requestedBatches = Number(
        input.max_batches || MAX_BATCHES_PER_CALL
      );

      const maxBatches = Math.max(
        1,
        Math.min(
          MAX_BATCHES_PER_CALL,
          Math.floor(requestedBatches)
        )
      );

      let completedBatches = 0;

      // Proses data per 1.000 baris.

      while (
        completedBatches < maxBatches &&
        nextRow <= totalRows
      ) {

        const endRow = Math.min(
          nextRow + BATCH_SIZE - 1,
          totalRows
        );

        const sheetData = await getSheetValues(
          token,
          `${SHEET_RANGE}!A${nextRow}:W${endRow}`
        );

        const values = sheetData.values || [];

        const stagingRecords = values
          .map((row: any[], index: number) => ({
            row,
            rowNo: nextRow + index
          }))
          .filter((item: any) =>
            item.row.some(
              (value: any) =>
                value !== "" && value != null
            )
          )
          .map((item: any) => {

            const record = mapRecord(
              item.row,
              headers,
              item.rowNo,
              headerNames
            );

            return {
              batch_id: batchId,
              source_key: record.source_key,
              source_row_no: record.source_row_no,
              payload: record
            };
          });

        // Simpan ke staging.
        // Upsert membuat pengulangan batch aman.

        if (stagingRecords.length > 0) {

          const saved = await db
            .from("sync_staging")
            .upsert(
              stagingRecords,
              {
                onConflict: "batch_id,source_key"
              }
            );

          if (saved.error) {
            throw new Error(
              "Gagal menyimpan staging: " +
              saved.error.message
            );
          }
        }

        processed += stagingRecords.length;

        nextRow = endRow + 1;

        // Simpan progres setelah batch berhasil.

        const progress = await db
          .from("sync_runs")
          .update({
            next_row: nextRow,
            processed_rows: processed
          })
          .eq("id", batchId)
          .eq("status", "running");

        if (progress.error) {
          throw progress.error;
        }

        completedBatches++;
      }

      return response({
        ok: true,
        action: "chunk",
        batch_id: batchId,
        batches_processed: completedBatches,
        processed_rows: processed,
        next_row: nextRow,
        source_total_rows: totalRows,
        remaining_rows: Math.max(
          0,
          totalRows - nextRow + 1
        ),
        complete: nextRow > totalRows
      });
    }

    // ==================================================
    // ACTION 3: FINALIZE
    // ==================================================

    if (action === "finalize") {

      batchId = str(input.batch_id);

      if (!batchId) {
        throw new Error(
          "batch_id wajib diisi."
        );
      }

      const run = await db
        .from("sync_runs")
        .select("*")
        .eq("id", batchId)
        .eq("status", "running")
        .single();

      if (run.error) {
        throw new Error(
          "Batch tidak ditemukan atau tidak aktif."
        );
      }

      const totalRows =
        Number(run.data.source_total_rows);

      const nextRow =
        Number(run.data.next_row);

      const processed =
        Number(run.data.processed_rows);

      if (nextRow <= totalRows) {
        throw new Error(
          "Impor belum selesai. Lanjutkan action chunk."
        );
      }

      // Hitung data staging.

      const stagingCount = await db
        .from("sync_staging")
        .select("id", {
          count: "exact",
          head: true
        })
        .eq("batch_id", batchId);

      if (stagingCount.error) {
        throw stagingCount.error;
      }

      const actualCount =
        stagingCount.count || 0;

      if (actualCount !== processed) {
        throw new Error(
          `Validasi gagal. Progres ${processed}, staging ${actualCount}.`
        );
      }

      if (actualCount === 0) {
        throw new Error(
          "Tidak ada data untuk dipublikasikan."
        );
      }

      // Publikasi secara atomik melalui PostgreSQL RPC.

      const published = await db.rpc(
        "publish_oss_sync",
        {
          p_batch_id: batchId
        }
      );

      if (published.error) {
        throw new Error(
          "Publikasi database gagal: " +
          published.error.message
        );
      }

      return response({
        ok: true,
        action: "finalize",
        message: "Sinkronisasi berhasil dipublikasikan.",
        batch_id: batchId,
        total_rows: published.data,
        source_total_rows: totalRows,
        processed_rows: processed,
        published_at: new Date().toISOString()
      });
    }

    // ==================================================
    // ACTION 4: REFRESH CHART CACHE
    // ==================================================

    if (action === "refresh_cache") {
      const refreshed = await db.rpc("refresh_oss_chart_cache");

      if (refreshed.error) {
        throw new Error(
          "Data berhasil dipublikasikan, tetapi cache grafik gagal diperbarui: " +
          refreshed.error.message
        );
      }

      return response({
        ok: true,
        action: "refresh_cache",
        cache_entries: refreshed.data,
        refreshed_at: new Date().toISOString()
      });
    }

    // ==================================================
    // INVALID ACTION
    // ==================================================

    return response({
      ok: false,
      error: "Action tidak dikenal.",
      available_actions: [
        "start",
        "chunk",
        "finalize",
        "refresh_cache"
      ]
    }, 400);

  
} catch (error) {
  console.error("SYNC ERROR DETAIL:", error);

  let errorDetail: any = {};

  if (error instanceof Error) {
    errorDetail = {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  } else if (typeof error === "object" && error !== null) {
    errorDetail = error;
  } else {
    errorDetail = {
      message: String(error)
    };
  }

  const errorMessage =
    errorDetail.message ||
    errorDetail.details ||
    errorDetail.hint ||
    errorDetail.code ||
    JSON.stringify(errorDetail);

  return response({
    ok: false,
    error: errorMessage,
    error_detail: errorDetail,
    batch_id: batchId || null
  }, 500);
}

});
