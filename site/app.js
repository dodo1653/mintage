// mintage: money that only burns. Coins launch on Meteora (Dynamic Bonding Curve) priced in $MINTAGE, straight from Phantom
// (window.PairLaunch, assets/pairpad.js). Fees are taken in $MINTAGE: after Meteora's fifth, half goes to the creator and half to the
// keeper (keeper/keeper.mjs), which burns $MINTAGE and buys back and burns the coins that traded. Every number here is read from the chain.
;(() => {
  const $ = (id) => document.getElementById(id), C = window.MINTAGE || {}, A = window.PairLaunch
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '')
  const toast = (t) => { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 1900) }
  const copy = async (t, what) => { try { await navigator.clipboard.writeText(t); toast(what + ' copied') } catch { prompt('Copy:', t) } }
  const say = (t, bad) => { $('msg').textContent = t || ''; $('msg').classList.toggle('bad', !!bad) }
  const num = (n, d = 0) => (n == null || !isFinite(n) ? '–' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : n.toLocaleString('en-US', { maximumFractionDigits: d }))
  const usd = (n) => (n == null || !isFinite(n) ? '' : '$' + (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : n.toFixed(n < 10 ? 2 : 0)))
  const ago = (t) => { const s = Math.max(0, Math.round(Date.now() / 1000 - t)); return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago' }
  const SUPPLY = 1_000_000_000, START_AT = 2_000_000, GRADUATE_AT = 200_000_000, LAUNCH_SOL = 0.02, BETA = 'https://api.mainnet-beta.solana.com'
  const THRESHOLD = Number(A.rules({ startAt: START_AT, graduateAt: GRADUATE_AT, feeBps: 100 }).migrationQuoteThreshold.toString()) / 1e6

  $('kAddr').textContent = C.keeper || ''
  if (C.x) { $('xl').href = C.x; $('xl').hidden = false }
  if (C.ca) { $('ca').hidden = false; $('caT').textContent = C.ca; $('ca').onclick = () => copy(C.ca, 'CA') }

  // ------------------------------------------------------------ $MINTAGE on chain: live yet, price, what it has burned
  const R = { live: false, price: null, coins: [], lastRound: 0 }
  async function readRoot() {
    if (!C.ca) { gate(); return }
    try { const s = await A.supplyOf(C.ca); R.live = true; R.burned = SUPPLY - Number(s.supply) / 10 ** s.decimals; $('fBurn').textContent = num(Math.max(0, R.burned)) } catch { R.live = false }
    try { const j = await (await fetch('https://api.jup.ag/price/v3?ids=' + C.ca)).json(); R.price = +j?.[C.ca]?.usdPrice || null } catch {}
    gate(); summary(); readCoins(); readRounds()
  }
  function gate() { $('gate').hidden = R.live; if (!owner) $('go').textContent = R.live ? 'Connect Phantom' : 'Opens when $MINTAGE is live'; $('go').disabled = !R.live }
  // the paired coins: every config whose fee claimer is the keeper, read from the chain
  async function readCoins() {
    try {
      R.coins = await A.discover({ partner: C.keeper, quote: C.ca }); $('fPairs').textContent = R.coins.length
      let back = 0; await Promise.all(R.coins.map(async (x) => { try { const s = await A.supplyOf(x.mint); x.burned = SUPPLY - Number(s.supply) / 10 ** s.decimals; if (x.burned > 0) back++ } catch {} }))
      $('fBack').textContent = back + (back === 1 ? ' coin' : ' coins')
    } catch {}
  }
  // the keeper's rounds: its transactions, newest first
  async function readRounds() {
    if (!C.keeper) return
    try {
      const r = await (await fetch(BETA, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [C.keeper, { limit: 40 }] }) })).json()
      R.sigs = (r.result || []).filter((x) => !x.err); R.lastRound = R.sigs[0]?.blockTime || 0
    } catch {}
  }
  setInterval(() => { if (!R.lastRound) return; const left = 60 - ((Math.floor(Date.now() / 1000) - R.lastRound) % 60); $('fNext').textContent = '0:' + String(left).padStart(2, '0') }, 1000)
  setInterval(readRoot, 60_000)
  document.querySelector('.ledger').onclick = () => { $('receipts').hidden = false; drawReceipts() }
  document.querySelector('.ledger').style.cursor = 'pointer'

  // ------------------------------------------------------------ sheets + intro / panel
  document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { $(b.dataset.open).hidden = false; if (b.dataset.open === 'mine') drawMine(); if (b.dataset.open === 'receipts') drawReceipts() }))
  document.querySelectorAll('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) s.hidden = true }))
  addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.sheet').forEach((s) => (s.hidden = true)) })
  $('start').onclick = () => { $('intro').hidden = true; $('panel').hidden = false; summary() }
  $('back').onclick = () => { $('panel').hidden = true; $('intro').hidden = false }

  // ------------------------------------------------------------ the form
  let fee = 1, pic = null
  const feeNote = () => { const each = (fee * 0.4).toFixed(1); $('feeNote').textContent = `${fee}% of every trade, taken in $MINTAGE. Meteora keeps a fifth. ${each}% of volume is yours; ${each}% goes to the keeper, which burns $MINTAGE and buys back and burns your coin.` }
  $('fee').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fee = +b.dataset.v; $('fee').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); feeNote() }
  feeNote()
  $('file').onchange = async () => {
    const f = $('file').files[0]; if (!f) return
    if (!/^image\//.test(f.type)) return say('Pick a png, jpg, webp or gif.', true)
    if (f.type === 'image/gif' && f.size < 1_000_000) pic = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f) })
    else { const bmp = await createImageBitmap(f), side = Math.min(bmp.width, bmp.height), cv = document.createElement('canvas'); cv.width = cv.height = 512; cv.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 512, 512); pic = cv.toDataURL('image/jpeg', 0.9) }
    $('picImg').src = pic; $('picImg').hidden = false; $('picTxt').hidden = true; say('')
  }
  $('sym').addEventListener('input', () => ($('sym').value = $('sym').value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()))

  let owner = null
  async function connect() { owner = await A.connect(); $('go').textContent = 'Launch on Meteora'; summary(); return owner }
  function summary() {
    const buy = Math.max(0, +$('buy').value || 0), total = +(buy + LAUNCH_SOL).toFixed(4), grad = R.price ? ` (about ${usd(THRESHOLD * R.price)} today)` : ''
    $('sum').innerHTML = `You pay about <b>${total} SOL</b> from ${owner ? 'Phantom <b>' + short(owner) + '</b>' : 'Phantom'} · ${buy > 0 ? 'dev buy ' + buy + ' SOL, turned into $MINTAGE first, + ' : ''}≈ ${LAUNCH_SOL} SOL to launch<br>graduates when <b>${num(THRESHOLD)} $MINTAGE</b> is in its curve${grad}`
  }
  $('buy').addEventListener('input', summary)

  // ------------------------------------------------------------ the launch
  const KEY = 'mintage-coins'
  const list = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
  const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)) } catch {} }
  const upsert = (c) => { const l = list(), i = l.findIndex((x) => x.mint === c.mint); if (i >= 0) l[i] = { ...l[i], ...c }; else l.unshift(c); save(l); count() }
  const count = () => { const n = list().length; $('mineN').hidden = !n; $('mineN').textContent = n }
  count()
  const steps = (k, s) => { if (!k) return $('steps').querySelectorAll('li').forEach((li) => (li.className = '')); const li = $('steps').querySelector(`[data-k="${k}"]`); if (li) li.className = s }
  function check() {
    if (!pic) return 'Add a picture first.'
    if (!$('name').value.trim()) return 'Give the coin a name.'
    if (!/^[A-Z0-9]{1,10}$/.test($('sym').value.trim())) return 'The ticker is 1 to 10 letters or digits.'
  }
  $('go').onclick = async () => {
    const b = $('go'); if (b.disabled) return
    if (!owner) { try { await connect() } catch (e) { say(String(e.message || e), true) } return }
    const bad = check(); if (bad) return say(bad, true)
    b.disabled = true; steps(); $('done').hidden = true; let cur = 'pic'
    const buy = Math.max(0, +$('buy').value || 0), mintKeypair = A.Keypair.generate(), name = $('name').value.trim(), symbol = $('sym').value.trim()
    const nice = (t) => {
      if (/approve your buy/.test(t)) { steps('pic', 'ok'); cur = 'quote'; steps('quote', 'run') }
      if (/building the launch/.test(t)) { if (cur !== 'quote') steps('pic', 'ok'); steps('quote', 'ok'); cur = 'launch'; steps('launch', 'run') }
      say((t.charAt(0).toUpperCase() + t.slice(1)).replace('the root coin', '$MINTAGE'))
    }
    try {
      steps('pic', 'run')
      const r = await A.launch({ owner, mintKeypair, name, symbol, description: $('desc').value.trim(), image: pic, twitter: $('x').value, website: $('web').value, telegram: $('tg').value, startAt: START_AT, graduateAt: GRADUATE_AT, feeBps: fee * 100, axis: { mint: C.ca, pool: '' }, buySol: buy }, nice)
      upsert({ mint: r.mint, pool: r.pool, name, symbol, image: r.image, fee, at: Date.now(), owner }); steps('launch', 'ok'); steps('live', 'ok'); say('')
      $('done').hidden = false
      $('done').innerHTML = `<h3>$${esc(symbol)} is minted.</h3><code>${esc(r.mint)}</code>
        <div class="row"><a href="https://jup.ag/tokens/${esc(r.mint)}" target="_blank" rel="noopener">Trade on Jupiter ↗</a><a href="https://solscan.io/token/${esc(r.mint)}" target="_blank" rel="noopener">Solscan ↗</a><button id="cpCa">Copy CA</button><button id="toMine">Your coins</button></div>
        <div class="key"><b>Priced in $MINTAGE.</b> Your share of every fee is claimable under Your coins with this wallet. From the next round on, the keeper buys back and burns your coin every minute it trades.</div>`
      $('cpCa').onclick = () => copy(r.mint, 'CA'); $('toMine').onclick = () => { $('mine').hidden = false; drawMine() }
      readCoins()
    } catch (e) {
      steps(cur, 'no'); let m = String(e?.message || e); if (/rejected|denied|cancel/i.test(m)) m = 'Cancelled in the wallet.' + (cur === 'launch' && buy > 0 ? ' Your $MINTAGE is still in your wallet: press launch again.' : ' Nothing was sent.')
      say(m.replace(/the root coin/g, '$MINTAGE').slice(0, 260), true)
    }
    b.disabled = false
  }

  // ------------------------------------------------------------ receipts: what burned, and every keeper transaction
  async function drawReceipts() {
    const el = $('recList'); el.innerHTML = '<p class="empty">Reading the chain…</p>'
    await readRoot()
    if (!R.live) { el.innerHTML = '<p class="empty">$MINTAGE is not live yet. The keeper\'s first round starts with the first fees.</p>'; return }
    const burns = [`<div><dt>$MINTAGE burned</dt><dd>${num(Math.max(0, R.burned || 0))}</dd></div>`].concat(R.coins.filter((x) => x.burned > 0).map((x) => `<div><dt>${short(x.mint)} bought back and burned</dt><dd>${num(x.burned)}</dd></div>`))
    const rows = (R.sigs || []).map((s) => `<div class="rrow"><span class="t">${s.blockTime ? ago(s.blockTime) : ''}</span><span>keeper round</span><a href="https://solscan.io/tx/${esc(s.signature)}" target="_blank" rel="noopener">${short(s.signature)} ↗</a></div>`).join('')
    $('recSum').innerHTML = `The keeper is <a href="https://solscan.io/account/${esc(C.keeper)}" target="_blank" rel="noopener" style="text-decoration:underline">${short(C.keeper)}</a>. Every line below is one of its transactions.`
    el.innerHTML = `<dl class="burns">${burns.join('')}</dl>` + (rows || '<p class="empty">No rounds yet: the keeper acts once there are fees to claim.</p>')
  }

  // ------------------------------------------------------------ your coins: fees + claim, graduate
  async function drawMine() {
    const l = list(), el = $('mineList')
    if (!l.length) { el.innerHTML = '<p class="empty">Nothing launched from this browser yet.</p>'; return }
    el.innerHTML = l.map((c, i) => `<div class="mrow"><img src="${esc(c.image || '/fav.png')}" alt=""><div><b>${esc(c.name)}</b> <span class="tk">$${esc(c.symbol)}</span>
      <small><a href="https://solscan.io/token/${esc(c.mint)}" target="_blank" rel="noopener">${short(c.mint)} ↗</a> · creator ${short(c.owner)}</small></div>
      <div class="r"><span class="amtv" id="w${i}">…</span><div class="acts"><button class="p" data-a="claim" data-i="${i}" disabled>Claim</button><button data-a="ca" data-i="${i}">CA</button><button data-a="grad" data-i="${i}" hidden>Graduate</button></div></div></div>`).join('')
    l.forEach(async (c, i) => {
      const w = $('w' + i); try {
        const [f, st] = await Promise.all([A.feesOf(c.pool, c.owner), A.state(c.pool)])
        w.textContent = `${num(f.sol, 2)} $MINTAGE fees · ${st.migrated ? 'graduated' : Math.round(Math.min(1, st.progress) * 100) + '% to graduation'}`
        el.querySelector(`[data-a=claim][data-i="${i}"]`).disabled = !(f.sol > 0); el.querySelector(`[data-a=grad][data-i="${i}"]`).hidden = !(st.full && !st.migrated)
      } catch { w.textContent = '–' }
    })
    el.onclick = async (e) => {
      const btn = e.target.closest('button[data-a]'); if (!btn) return; const c = l[+btn.dataset.i]
      if (btn.dataset.a === 'ca') return copy(c.mint, 'CA')
      btn.disabled = true
      try {
        if (!owner) await connect()
        if (owner !== c.owner && btn.dataset.a === 'claim') throw new Error('Connect the wallet that launched it: ' + short(c.owner))
        if (btn.dataset.a === 'claim') { await A.claim({ owner, pool: c.pool }); toast('Claimed') }
        if (btn.dataset.a === 'grad') { await A.graduate({ owner, pool: c.pool }); toast('Graduated') }
        setTimeout(drawMine, 1200)
      } catch (err) { toast(String(err.message || err).slice(0, 120)); btn.disabled = false }
    }
  }

  summary(); readRoot()
})()
