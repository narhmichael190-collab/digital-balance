const fs = require('fs');
const path = require('path');

const file = path.join(process.cwd(), 'src', 'lib', 'supabase.ts');
if (!fs.existsSync(file)) throw new Error(`Could not find ${file}`);

let src = fs.readFileSync(file, 'utf8');
const hasFrame = src.includes('export async function updateProfileEquippedFrame');
const hasExchange = src.includes('export async function exchangeBalanceCoinsForPoints');

if (hasFrame && hasExchange) {
  console.log('Both Supabase exports already exist. No changes needed.');
  process.exit(0);
}

const anchor = 'export async function updateProfileUsername';
const at = src.indexOf(anchor);
if (at < 0) throw new Error('Could not find updateProfileUsername anchor. No files were changed.');

let block = '\n';

if (!hasFrame) {
  block += `export async function updateProfileEquippedFrame(frameId: string) {
  if (!supabase) return;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('You are not signed in.');
  const valid = /^frame:[a-z0-9-]+$/.test(frameId) ? frameId : 'frame:classic';
  const { error } = await supabase
    .from('profiles')
    .update({ equipped_frame: valid, updated_at: new Date().toISOString() })
    .eq('id', auth.user.id);
  if (error) throw error;
}

`;
}

if (!hasExchange) {
  block += `export async function exchangeBalanceCoinsForPoints(coins: number) {
  if (!supabase) throw new Error('Supabase is not configured yet.');
  if (!Number.isFinite(coins) || coins < 10 || coins % 10 !== 0) {
    throw new Error('Exchange Balance Coins in multiples of 10.');
  }
  const { data, error } = await supabase.rpc('exchange_balance_coins_for_points', { p_coins: Math.round(coins) });
  if (error) throw error;
  return Number(data ?? 0);
}

`;
}

src = src.slice(0, at) + block + src.slice(at);

if (!src.includes('export async function updateProfileEquippedFrame')) throw new Error('Validation failed: frame export missing.');
if (!src.includes('export async function exchangeBalanceCoinsForPoints')) throw new Error('Validation failed: exchange export missing.');

const backup = `${file}.bak-v1.7.7-supabase-exports`;
if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
fs.writeFileSync(file, src, 'utf8');

console.log('==============================================');
console.log('LIBA BILANCIA V1.7.7 SUPABASE EXPORT REPAIR');
console.log('==============================================');
console.log('Missing Supabase exports restored.');
console.log(`Backup: ${backup}`);
console.log('Next: npm.cmd run build');
