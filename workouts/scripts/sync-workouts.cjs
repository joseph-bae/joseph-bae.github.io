const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('../sheet-config.js');
const { parseGoogleSheetCsv } = require('../workout-import.js');

async function main() {
  const csvUrl = process.env.WORKOUTS_CSV_URL || config.csvUrl;
  if (!csvUrl) {
    console.log('WORKOUTS_CSV_URL is not configured; retaining the bundled workout data.');
    return;
  }
  const freshUrl = new URL(csvUrl);
  freshUrl.searchParams.set('_refresh', String(Date.now()));
  const response = await fetch(freshUrl.toString(), {
    cache: 'no-store',
    headers: { accept: 'text/csv,text/plain;q=0.9,*/*;q=0.1' }
  });
  if (!response.ok) throw new Error(`Google Sheets CSV returned HTTP ${response.status}`);
  const { profiles, profileNames } = parseGoogleSheetCsv(await response.text());
  for (const name of ['athlete1', 'athlete2', 'athlete3']) {
    if (!Array.isArray(profiles[name]) || profiles[name].length === 0) {
      throw new Error(`Import validation failed: no ${profileNames[name]} entries were parsed. Existing data was left intact.`);
    }
  }
  const dataPath = path.join(__dirname, '..', 'workouts.data.js');
  const nextBody = `window.WORKOUT_PROFILES = ${JSON.stringify(profiles)};\nwindow.WORKOUT_PROFILE_NAMES = ${JSON.stringify(profileNames)};\n`;
  let previousBody = '';
  try {
    const existing = await fs.readFile(dataPath, 'utf8');
    previousBody = existing.replace(/window\.WORKOUT_DATA_UPDATED_AT\s*=\s*.*?;\s*$/, '');
  } catch (_error) {}
  const changed = nextBody !== previousBody;
  if (changed) {
    const updatedAt = new Date().toISOString();
    const output = `${nextBody}window.WORKOUT_DATA_UPDATED_AT = ${JSON.stringify(updatedAt)};\n`;
    await fs.writeFile(dataPath, output, 'utf8');
  }
  const summary = Object.entries(profiles)
    .map(([key, rows]) => {
      const latest = rows.reduce((max, row) => (row.date > max ? row.date : max), '');
      return `${profileNames[key]}: ${rows.length} (latest ${latest || 'none'})`;
    })
    .join(', ');
  console.log(`${changed ? 'Imported' : 'No data changes'} — ${summary}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
