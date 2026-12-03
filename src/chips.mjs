// Caches CoinGecko's well-known Solana coins for a day (they change slowly).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const FILE = new URL('../data/bluechips.json', import.meta.url);
const TTL = 24 * 3600 * 1000;
let mem = null;

export async function getChips(cg) {
  if (mem && Date.now() - mem.at < TTL) return mem.chips;
  if (existsSync(FILE)) {
    const disk = JSON.parse(readFileSync(FILE, 'utf8'));
    if (Date.now() - disk.at < TTL) return (mem = disk).chips;
  }
  try {
    const chips = await cg.blueChips();
    if (chips.length) {
      mem = { at: Date.now(), chips };
      mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
      writeFileSync(FILE, JSON.stringify(mem));
    }
    return chips;
  } catch {
    return mem?.chips || [];
  }
}
