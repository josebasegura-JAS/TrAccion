import { readFileSync, appendFileSync } from 'node:fs';

const [reportPath, exitCodeArg, policy = 'report'] = process.argv.slice(2);
if (!reportPath || !['report', 'release'].includes(policy)) throw new Error('Uso: report-production-audit.mjs informe.json exitCode [report|release]');
const exitCode = Number(exitCodeArg);
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const levels = ['info', 'low', 'moderate', 'high', 'critical'];
const totals = report.metadata?.vulnerabilities;
if (report.error || report.auditReportVersion !== 2 || !totals ||
    levels.some(level => !Number.isInteger(totals[level]) || totals[level] < 0) ||
    !Number.isInteger(totals.total) || totals.total !== levels.reduce((sum, level) => sum + totals[level], 0) ||
    ![0, 1].includes(exitCode) || (exitCode === 0 && totals.total !== 0) ||
    (exitCode === 1 && totals.total === 0)) {
  throw new Error('npm audit no devolvió un informe de producción válido. No se puede certificar la revisión.');
}
const lines = [
  '### Auditoría npm de producción',
  '',
  '| Gravedad | Dependencias afectadas |',
  '|---|---:|',
  ...levels.map(level => '| ' + level + ' | ' + totals[level] + ' |'),
  '| Total | ' + totals.total + ' |',
  '',
  ...Object.entries(report.vulnerabilities ?? {}).map(([name, value]) =>
    '- ' + name + ': ' + value.severity + (value.isDirect ? ' (directa)' : ' (transitiva)')),
  '',
  'El informe JSON conserva las referencias, rutas y propuestas de actualización de npm.',
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (policy === 'release' && (totals.high > 0 || totals.critical > 0)) {
  throw new Error('Distribución bloqueada: vulnerabilidades altas o críticas de producción pendientes.');
}
