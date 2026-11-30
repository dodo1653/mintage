# mintage keeper

Every 60 seconds:

1. Claims the fees every paired coin owes the keeper, in $MINTAGE (the keeper is the fee claimer named in every coin launched on the site).
2. If the keeper launched $MINTAGE: claims $MINTAGE's own trading fees in SOL (skips under 0.05 SOL), keeps 20 % for gas, buys $MINTAGE with 80 %.
3. Burns half of the $MINTAGE that came in that round.
4. Spends the rest (the pot) buying the paired coins that traded since the last round, each by its share of the round's volume, and burns every coin it bought. Nothing traded: the pot waits. The keeper never sells $MINTAGE.

Paired coins are found on chain (every config whose fee claimer is the keeper), so no indexer is involved.

## Run it

```
cd keeper
npm install
# PowerShell
$env:KEEPER_KEY = "keeper-key.json"; $env:ROOT = "<$MINTAGE mint>"; node keeper.mjs
```

- `--dry` simulates one round and sends nothing. `--once` runs one round.
- Keeper wallet: see `keeper-address.txt`. Its key is `keeper-key.json` (never share it, never commit it). Keep about 0.05 SOL in it for transaction fees.
- It needs to run all the time (a PC that stays on, or a small server). Each round is a handful of RPC calls.
- Receipts: `receipts.jsonl` (local log); the site reads everything from the chain.
