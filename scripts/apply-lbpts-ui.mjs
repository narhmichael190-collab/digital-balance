// Swaps the old inline transfer panel in App.tsx for the LbptsTransfers component. Never commits.
import { readFileSync, writeFileSync } from 'node:fs';
const raw = readFileSync('src/App.tsx', 'utf8');
if (raw.includes("components/LbptsTransfers")) { console.log('Already applied.'); process.exit(0); }
let text = raw.replaceAll('\r\n', '\n');
const cut = (from, to, insert, keepEnd) => {
  const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
  if (a < 0 || b < 0 || text.indexOf(from, a + 1) >= 0) throw new Error(`App.tsx changed, nothing written: ${from.trim().slice(0, 50)}`);
  text = text.slice(0, a) + insert + text.slice(keepEnd ? b : b + to.length);
};
cut('  const [transferSearch,setTransferSearch]', '  const openProfile=', '', true);
cut('    <section className="panel" style={{padding:20,marginBottom:18}}>\n      <div className="panel-head"><div><span className="section-label">LBPTS TRANSFERS', '\n    </section>',
  '    <LbptsTransfers userId={userId} onChanged={refresh} />', false);
for (const name of ['searchLbptsRecipients', 'createLbptsTransfer', 'respondLbptsTransfer', 'cancelLbptsTransfer', 'fetchLbptsTransfers', 'fetchLbptsTransferNotifications', 'markLbptsTransferNotificationRead']) {
  if (!text.includes(`  ${name},\n`)) throw new Error(`Import not found, nothing written: ${name}`);
  text = text.replace(`  ${name},\n`, '');
}
text = text.replace(/^(\uFEFF?)/, "$1import LbptsTransfers from './components/LbptsTransfers';\n");
writeFileSync('src/App.tsx', raw.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text);
console.log('App.tsx updated. Review with: git diff src/App.tsx');
