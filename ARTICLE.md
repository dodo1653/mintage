# mintage: they print. it burns.

i built mintage because every coin in the trenches has the same leak, and nobody talks about it.

every coin you've ever traded is priced in something. almost always SOL, sometimes USDC. that pair decides where the money goes when your coin trades, what your coin follows when the market moves, and who gets paid when the fees are taken. right now the answer to all three is: not your coin.

this is what mintage fixes, and exactly how.

---

## the leak

follow one trade on any coin paired with SOL.

- **the buy goes through SOL.** a buyer swaps SOL into your coin. the pool holds SOL. your coin's whole price is measured in SOL.
- **the fees leave.** the trading fee goes to the dev, the platform, or both. none of it is spent on the coin that produced it.
- **your coin follows SOL.** when SOL dumps, every coin priced in SOL dumps with it, however good the coin is.

multiply that by every coin launched in the trenches, every day. all of that volume, all of those fees, flow out of our coins and into wallets and assets that give nothing back. the coins that made the money never see it again.

that's the leak. it isn't a bug in one launchpad. it's how every coin is priced.

## the enemy: money that gets printed

the things we price our coins in can all be made more of.

- **USDC** is a token for the US dollar. the dollar has lost about 97% of its buying power since 1913. between 2020 and 2022 the US money supply grew by about 40%. a dollar is backed by a printer and a promise.
- **SOL** has an issuance schedule: new SOL is created every epoch and paid out as staking rewards. its supply goes up by design.

every money that can be printed gets printed. we've been pricing our coins in exactly that.

## what mintage means

mintage is the number of coins ever struck by a mint. for every money that can be printed, that number only goes up.

$MINTAGE is a currency for memecoins whose mintage only goes down.

## what mintage does

coins launched on usemintage.vercel.app are priced in $MINTAGE instead of SOL. they launch on Meteora's Dynamic Bonding Curve, from the creator's own wallet, in one panel.

when someone buys one of those coins, they pay in SOL like always. on the way in, the SOL becomes $MINTAGE, and the $MINTAGE buys the coin. so **every buy of every coin priced in $MINTAGE buys $MINTAGE first.**

and then the fees, which used to leave, come back.

### the fee, exactly

every coin picks a trading fee of 1, 2, 3 or 5%. it's taken on every trade, in $MINTAGE.

- **Meteora keeps 20% of it.** that's Meteora's protocol fee, on every coin on their curve.
- **the coin's creator gets 40% of it**, claimable any time from the site.
- **the keeper gets 40% of it.** the keeper is named as the fee claimer in every coin's config, on chain, at launch.

on a 1% coin: 0.2% to Meteora, 0.4% to the creator, 0.4% to the keeper.

### the keeper, exactly

the keeper is one public wallet running one open script. every 60 seconds it:

1. **claims what every coin priced in $MINTAGE owes it**, in $MINTAGE.
2. **claims $MINTAGE's own trading fees**, in SOL, when there's at least 0.05 SOL to claim. it keeps 20% for transaction fees and spends 80% buying $MINTAGE.
3. **burns half of all the $MINTAGE that came in that round.** burned means gone: the total supply goes down, on chain.
4. **spends the rest buying the coins that traded since the last round.** each coin gets a share equal to its share of that round's volume. the keeper reads the volume from the fees each coin paid, so a coin with 1% fees and a coin with 5% fees are weighed fairly.
5. **burns every coin it bought.** their supply goes down too.

if no coin traded that round, the $MINTAGE waits as the pot and goes into the next coins that trade. the keeper never sells $MINTAGE.

## why it compounds

most buyback coins spend one thing: their own fees. when their own volume dries up, so do the burns.

$MINTAGE spends the fees of **every coin priced in it**. every new coin is another source of fuel. so:

- more coins priced in $MINTAGE means more volume going through $MINTAGE,
- more volume means more fees to the keeper,
- more fees means more $MINTAGE burned and more of those coins bought back and burned,
- and a currency that burns more as it's used is a better thing to price a coin in, so more coins get priced in it.

the more the trenches use it, the less of it there is.

## what it changes, side by side

| | priced in SOL or USDC | priced in $MINTAGE |
|---|---|---|
| the money behind your coin | printed or issued forever | supply only goes down |
| what your trades do | feed SOL and USDC | buy back and burn your coin |
| where the fees go | a dev wallet or a platform | half to the creator, half to burns and buybacks |
| what your coin follows | SOL | $MINTAGE |
| how you check it | trust | every step is a public transaction |

## for devs

pricing your coin in $MINTAGE costs nothing.

- you keep 40% of every trading fee, claimable any time from your wallet.
- the keeper's 40% buys back and burns your coin, every round your coin trades.
- your coin isn't tied to SOL's chart anymore.
- launching takes one panel: picture, name, ticker, fee, an optional dev buy in SOL. about 0.02 SOL plus your dev buy.

every coin starts at a 2M $MINTAGE market cap and graduates at 200M, which is about 18.18M $MINTAGE in its curve. Meteora's own keeper only graduates coins paired with SOL or USDC, so the site has a Graduate button anyone can press on a full curve. graduated coins move to a Meteora DAMM v2 pool with their liquidity locked.

## for holders

- every coin priced in $MINTAGE that trades sends fees into burns of $MINTAGE.
- every buy of any of those coins buys $MINTAGE first.
- the keeper never sells.

## how to check every word of this

nothing here asks for trust.

- **the keeper** is one wallet: `818EycBdW8gxJfJL3DHHUNbMFKCR4BB1QCFZ6EMZQe1n`. every claim, burn and buyback is a transaction you can open on Solscan.
- **the fee claimer** is written into every coin's Meteora config at launch. open any coin's pool config and you'll see the keeper's address.
- **the burned supply** is just arithmetic on chain: 1,000,000,000 minus the current supply.
- **the code** is in this repo: the site (`site/`), the launch engine (`site/assets/pairpad.js`, built from Meteora's own SDK) and the keeper (`keeper/keeper.mjs`).
- **the site** reads every number from the chain. there's no database to fake.

## straight answers

- **is $MINTAGE a stablecoin?** no. it's not pegged to anything and its price moves like any coin's. it's not legal tender and it isn't affiliated with any central bank, Meteora or Jupiter.
- **do the burns guarantee the price goes up?** no. burns remove supply; the price still depends on buyers and sellers. what's guaranteed is the mechanism: fees in, burns out, every round, in public.
- **what if nobody trades?** then there are no fees and nothing to burn. the pot waits for the next coins that trade.
- **who runs the keeper?** we do, around the clock. the script is open, so anyone can read exactly what it does.

---

they print. it burns.

**$MINTAGE** `MiNTVBi59ZcWrs1jLoD4DySFfrkTfnquxYkuTX5Wfzi`

site: https://usemintage.vercel.app
code: https://github.com/dodo1653/mintage
