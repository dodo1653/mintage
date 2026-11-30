// mintage keeper. Every round (60 s):
//   1. claims the fees every paired coin owes the keeper (in $MINTAGE: the keeper is the fee claimer of every coin launched on the site)
//   2. claims $MINTAGE's own creator fees (SOL) when the keeper launched $MINTAGE and there is at least MIN_SOL; keeps 20 % for gas and
//      buys $MINTAGE with the other 80 %
//   3. burns half of the $MINTAGE that came in this round
//   4. spends everything else it holds (the pot) buying the paired coins that traded since the last round, each by its share of the
//      round's volume (read from the fees it paid), and burns every coin it bought. No paired coin traded: the pot waits.
// The keeper never sells $MINTAGE. Everything it does is a plain on-chain transaction from its own wallet.
//
//   node keeper.mjs [--once] [--dry]
//   env: KEEPER_KEY = path to the keeper's secret key (JSON array), ROOT = $MINTAGE's mint, ROOT_POOL = its Meteora pool (optional,
//        found on chain), RPC (default publicnode), DISC_RPC (an RPC that allows getProgramAccounts, default mainnet-beta),
//        MIN_SOL (default 0.05), EVERY (seconds, default 60)
import fs from 'node:fs'
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction, ComputeBudgetProgram } from '@solana/web3.js'
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createBurnCheckedInstruction, getTokenMetadata, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import * as M from '@meteora-ag/dynamic-bonding-curve-sdk'
import BN from 'bn.js'

const arg = (f) => process.argv.includes(f), DRY = arg('--dry'), ONCE = arg('--once') || DRY
const RPC = process.env.RPC || 'https://solana-rpc.publicnode.com', EVERY = +(process.env.EVERY || 60), MIN_SOL = +(process.env.MIN_SOL || 0.05)
const ROOT = new PublicKey(process.env.ROOT || die('set ROOT (the $MINTAGE mint)')), JUP = 'https://lite-api.jup.ag/swap/v1', SLIP = 300
const WSOL = 'So11111111111111111111111111111111111111112', STATE = new URL('./state.json', import.meta.url), LOG = new URL('./receipts.jsonl', import.meta.url)
const keeper = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.KEEPER_KEY || die('set KEEPER_KEY'), 'utf8'))))
// --dry with SIM_AS=<address>: simulate the round as that (funded) wallet, without its key. Nothing can be sent in a dry run
const SIM = DRY && process.env.SIM_AS ? new PublicKey(process.env.SIM_AS) : null
const c = new Connection(RPC, 'confirmed'), dbc = new M.DynamicBondingCurveClient(c, 'confirmed'), ME = SIM || keeper.publicKey
function die(m) { console.error(m); process.exit(1) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), big = (b) => BigInt(b?.toString?.() ?? b ?? 0), now = () => new Date().toISOString().slice(11, 19)
const say = (...a) => console.log(now(), ...a)
const load = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) } catch { return { pools: {}, burned: { root: '0' }, rounds: 0 } } }
const keep = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1))
const receipt = (r) => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ...r }) + '\n')

// ---------------------------------------------------------------- chain helpers
const progOf = async (mint) => (await c.getAccountInfo(new PublicKey(mint))).owner
const decOf = async (mint) => (await c.getAccountInfo(new PublicKey(mint))).data[44]
const ata = (mint, prog) => getAssociatedTokenAddressSync(new PublicKey(mint), ME, false, prog)
const balanceOf = async (mint, prog) => { const a = await c.getAccountInfo(ata(mint, prog)); return a ? a.data.readBigUInt64LE(64) : 0n }
async function send(tx, label) {
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash()
  if (tx instanceof VersionedTransaction) { if (!SIM) tx.sign([keeper]) } else {
    if (!tx.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId))) tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 150_000 }))
    tx.feePayer = ME; tx.recentBlockhash = blockhash; if (!SIM) tx.sign(keeper)
  }
  if (DRY) {
    const v = tx instanceof VersionedTransaction ? tx : new VersionedTransaction(tx.compileMessage())
    const sim = await c.simulateTransaction(v, { sigVerify: false, replaceRecentBlockhash: true })
    say('  [dry]', label, sim.value.err ? 'FAIL ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).slice(-3).join(' | ') : 'ok')
    return null
  }
  const sig = await c.sendRawTransaction(tx.serialize(), { maxRetries: 3 })
  await c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed'); say('  ', label, sig); return sig
}
async function jupTx(inMint, outMint, amount) {
  const q = await (await fetch(`${JUP}/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${amount}&slippageBps=${SLIP}`)).json(); if (!q.outAmount) throw new Error('no Jupiter route ' + inMint.slice(0, 4) + '>' + outMint.slice(0, 4))
  const s = await (await fetch(`${JUP}/swap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: ME.toBase58(), dynamicComputeUnitLimit: true, prioritizationFeeLamports: 'auto' }) })).json()
  if (!s.swapTransaction) throw new Error('no Jupiter swap'); return VersionedTransaction.deserialize(Buffer.from(s.swapTransaction, 'base64'))
}
async function poolState(pool) {
  const g = await dbc.state.getPool(new PublicKey(pool)), p = g?.poolState || g; if (!p) return null
  const cfg = await dbc.state.getPoolConfig(p.config)
  return { g, p, cfg, full: big(p.quoteReserve) >= big(cfg.migrationQuoteThreshold), migrated: !!p.isMigrated, mint: p.baseMint.toBase58() }
}
// a buy on a curve (partial fill, so the last buy can finish a curve), or through Jupiter once it has left the curve
async function buyTx(pool, st, inMint, amountIn) {
  if (st.full || st.migrated) return jupTx(inMint, st.mint, amountIn.toString())
  const slot = await c.getSlot(), block = await c.getBlockTime(slot), fees = await M.getSwapQuoteTransferFees(c, st.cfg)
  let min = new BN(1)
  try { min = dbc.pool.swapQuote({ ...fees, virtualPool: st.g, config: st.cfg, swapBaseForQuote: false, amountIn: new BN(amountIn.toString()), slippageBps: SLIP, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint: new BN(block || Math.floor(Date.now() / 1000)) }).minimumAmountOut } catch {}
  return dbc.pool.swap2({ owner: ME, pool: new PublicKey(pool), swapBaseForQuote: false, referralTokenAccount: null, payer: ME, swapMode: M.SwapMode.PartialFill, amountIn: new BN(amountIn.toString()), minimumAmountOut: min })
}
const burnTx = (mint, prog, amount, dec) => new Transaction().add(createBurnCheckedInstruction(ata(mint, prog), new PublicKey(mint), ME, amount, dec, [], prog))

// ---------------------------------------------------------------- the paired coins, read from the chain: every config whose fee claimer is
// the keeper (one per coin launched on the site), then the pools under each. No indexer, nothing to trust.
const disc = new M.DynamicBondingCurveClient(new Connection(process.env.DISC_RPC || 'https://api.mainnet-beta.solana.com', 'confirmed'), 'confirmed')
async function discover(S) {
  try {
    const configs = await disc.state.getPoolConfigsByOwner(ME)
    for (const cf of configs) {
      if (cf.account.quoteMint.toBase58() !== ROOT.toBase58()) continue
      for (const p of await disc.state.getPoolsByConfig(cf.publicKey)) {
        const pool = p.publicKey.toBase58(); if (S.pools[pool]) continue
        const ps = p.account.poolState || p.account, mint = ps.baseMint.toBase58(); let symbol = mint.slice(0, 4)
        try { symbol = (await getTokenMetadata(c, new PublicKey(mint), 'confirmed', TOKEN_2022_PROGRAM_ID))?.symbol || symbol } catch {}
        S.pools[pool] = { mint, symbol, burned: '0' }; say('found paired coin $' + symbol, pool)
      }
    }
  } catch (e) { say('discover failed', e.message) }
  if (!S.rootPool && process.env.ROOT_POOL) S.rootPool = process.env.ROOT_POOL
  if (!S.rootPool) try { const p = await disc.state.getPoolByBaseMint(ROOT); if (p) S.rootPool = p.publicKey.toBase58() } catch {}
}

// ---------------------------------------------------------------- one round
async function round(S) {
  S.rounds++; await discover(S)
  const rootProg = await progOf(ROOT), rootDec = await decOf(ROOT), before = await balanceOf(ROOT, rootProg)
  if (!(await c.getAccountInfo(ata(ROOT, rootProg)))) await send(new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(ME, ata(ROOT, rootProg), ME, ROOT, rootProg)), 'open the $MINTAGE account')

  // 1. fees owed by the paired coins (the keeper is their fee claimer), each pool's share of the round = its fee / its fee rate
  const traded = []
  for (const [pool, info] of Object.entries(S.pools)) {
    let st; try { st = await poolState(pool) } catch { continue }
    if (!st || st.cfg.feeClaimer.toBase58() !== ME.toBase58()) { info.foreign = true; continue }
    const owed = big(st.p.partnerQuoteFee); if (owed <= 0n) continue
    const rate = Number(big(st.cfg.poolFees?.baseFee?.cliffFeeNumerator) || 10_000_000n)       // fee numerator, 1e9 = 100 %
    const max = new BN('18446744073709551615')
    await send(await dbc.partner.claimPartnerTradingFee({ feeClaimer: ME, payer: ME, pool: new PublicKey(pool), maxBaseAmount: max, maxQuoteAmount: max }), `claim ${info.symbol} fees`)
    traded.push({ pool, info, st, weight: Number(owed) / rate })
  }

  // 2. $MINTAGE's own fees, in SOL: 20 % stays for gas, 80 % buys $MINTAGE
  if (S.rootPool) try {
    const st = await poolState(S.rootPool)
    if (st && st.p.creator.toBase58() === ME.toBase58()) {
      const owed = Number(big(st.p.creatorQuoteFee)) / 1e9
      if (owed >= MIN_SOL) {
        const max = new BN('18446744073709551615'), solBefore = await c.getBalance(ME)
        await send(await dbc.creator.claimCreatorTradingFee({ creator: ME, payer: ME, pool: new PublicKey(S.rootPool), maxBaseAmount: max, maxQuoteAmount: max }), `claim $MINTAGE's own fees (${owed.toFixed(4)} SOL)`)
        const got = DRY ? Math.floor(owed * 1e9) : Math.max(0, (await c.getBalance(ME)) - solBefore), spend = BigInt(Math.floor(got * 0.8))
        if (spend > 0n) await send(await buyTx(S.rootPool, st, WSOL, spend), `buy $MINTAGE with ${(Number(spend) / 1e9).toFixed(4)} SOL`)
      }
    }
  } catch (e) { say('own fees skipped:', e.message) }

  // 3. half of what came in this round is burned
  const after = await balanceOf(ROOT, rootProg), came = after > before ? after - before : 0n, burn = came / 2n
  if (burn > 0n) { const sig = await send(burnTx(ROOT, rootProg, burn, rootDec), `burn ${(Number(burn) / 10 ** rootDec).toLocaleString()} $MINTAGE`); if (sig) { S.burned.root = (big(S.burned.root) + burn).toString(); receipt({ kind: 'burn-root', amount: burn.toString(), sig }) } }

  // 4. the pot buys the coins that traded, by volume share, and burns them. Nothing traded: the pot waits
  const pot = await balanceOf(ROOT, rootProg), total = traded.reduce((n, x) => n + x.weight, 0)
  if (!traded.length || pot <= 0n) { say(`round ${S.rounds}: ${traded.length ? '' : 'no paired coin traded, '}pot ${(Number(pot) / 10 ** rootDec).toLocaleString()} $MINTAGE waits`); return }
  for (const x of traded) {
    const amt = BigInt(Math.floor(Number(pot) * (x.weight / total))); if (amt <= 0n) continue
    try {
      const prog = await progOf(x.info.mint), dec = await decOf(x.info.mint), b0 = await balanceOf(x.info.mint, prog)
      const st = await poolState(x.pool)
      const sig = await send(await buyTx(x.pool, st, ROOT.toBase58(), amt), `buy $${x.info.symbol} with ${(Number(amt) / 10 ** rootDec).toLocaleString()} $MINTAGE`)
      const got = (await balanceOf(x.info.mint, prog)) - b0
      if (got > 0n) { const bs = await send(burnTx(x.info.mint, prog, got, dec), `burn ${(Number(got) / 10 ** dec).toLocaleString()} $${x.info.symbol}`); if (bs) { x.info.burned = (big(x.info.burned) + got).toString(); receipt({ kind: 'burn-pair', mint: x.info.mint, symbol: x.info.symbol, spent: amt.toString(), amount: got.toString(), buy: sig, sig: bs }) } }
    } catch (e) { say(`  $${x.info.symbol} skipped:`, e.message) }
  }
  say(`round ${S.rounds}: ${traded.length} paired coin${traded.length > 1 ? 's' : ''} bought back and burned`)
}

if (DRY && process.env.TEST) {
  const rootProg = await progOf(ROOT), rootDec = await decOf(ROOT), bal = await balanceOf(ROOT, rootProg); say('test wallet holds', Number(bal) / 10 ** rootDec, 'root')
  if (bal > 0n) await send(burnTx(ROOT, rootProg, bal / 10n, rootDec), 'burn a tenth of the root')
  if (process.env.ROOT_POOL) await send(await buyTx(process.env.ROOT_POOL, await poolState(process.env.ROOT_POOL), WSOL, 10_000_000n), 'buy the root with 0.01 SOL')
  if (process.env.PAIR_POOL && bal > 0n) { const st = await poolState(process.env.PAIR_POOL); await send(await buyTx(process.env.PAIR_POOL, st, ROOT.toBase58(), bal / 10n), 'buy a paired coin with the root') }
  process.exit(0)
}
say(`mintage keeper ${ME.toBase58()} · root ${ROOT.toBase58()} · ${DRY ? 'dry run' : 'live'} · every ${EVERY}s`)
for (;;) {
  const S = load()
  try { await round(S) } catch (e) { say('round failed:', e.message) }
  if (!DRY) keep(S)
  if (ONCE) break
  await sleep(EVERY * 1000)
}
