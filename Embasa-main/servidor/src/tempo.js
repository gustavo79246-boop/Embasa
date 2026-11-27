// Dia "local" de Salvador/BA (UTC-3, sem horário de verão).
export const FUSO_H = -3;
export const DIA_MS = 86400000;
const FUSO_MS = FUSO_H * 3600000;

export const diaLocal = (ms) => new Date(ms + FUSO_MS).toISOString().slice(0, 10);
export const horaLocal = (ms) => new Date(ms + FUSO_MS).getUTCHours();
/** Instante UTC (ms) da meia-noite local do dia 'AAAA-MM-DD'. */
export const inicioDiaMs = (ymd) => Date.parse(`${ymd}T00:00:00.000Z`) - FUSO_MS;
export const somarDias = (ymd, n) => diaLocal(inicioDiaMs(ymd) + n * DIA_MS + 12 * 3600000);
export const ymdCompacto = (ms) => diaLocal(ms).replaceAll('-', '');
export const ehYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
