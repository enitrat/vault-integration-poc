# Zama Confidential Vault — Integration Recipe Book

A **minimal, framework-agnostic** reference for depositing into and withdrawing
from a Zama confidential Morpho vault.

The goal is to show you **exactly which calls to make, which values to encrypt
and decrypt, and when** — so you can port the flow anywhere.
It targets **Sepolia** (for testing) and **Ethereum Mainnet** (production) with
a single `--network` switch.

---

## TL;DR — the mental model

A confidential vault deposit is just a **confidential ERC-20 transfer to a
batcher contract**, with the amount encrypted client-side first.

Withdraw is the mirror image, plus an optional "fast" path that **decrypts** the
amount to exit straight to cleartext USDC.

Three FHE touchpoints, and that's the entire crypto surface:

| When                                    | Operation                           | SDK call                                   | Needs a wallet signature?           |
| --------------------------------------- | ----------------------------------- | ------------------------------------------ | ----------------------------------- |
| Before any confidential transfer/unwrap | **Encrypt** the amount              | `sdk.encrypt(...)`                         | No (proof is bound to your address) |
| Finalizing an unwrap (fast withdraw)    | **Public-decrypt** the burnt amount | `sdk.decryption.decryptPublicValues([id])` | No                                  |
| Reading your own confidential balance   | **User-decrypt** a handle           | `sdk.decryption.decryptValues([...])`      | Yes — one EIP-712 permit, cached    |

---

## Quick start

```bash
bun install
cp .env.example .env        # set RPC_URL (Sepolia by default)

# PLAN mode (safe): runs a REAL encryption against the relayer, then prints
# every transaction it would send. No funds, no broadcasting.
bun run deposit  --amount 10
bun run withdraw --amount 10

# Switch network
bun run deposit  --amount 10 --network mainnet

# EXECUTE mode: actually broadcasts. Needs a funded PRIVATE_KEY with USDC.
bun run deposit  --amount 10 --network sepolia --execute

# Read your confidential balance (demonstrates permit-gated user decryption)
bun run balance --network sepolia
```

> **PLAN vs EXECUTE.** Without `--execute` nothing is broadcast, but encryption
> still hits the relayer for real — so you can confirm the FHE wiring works
> before you have funds. `--execute` requires `PRIVATE_KEY` in `.env` and the
> relevant token balances on-chain.

---

## File map

| File              | What it holds                                                                   |
| ----------------- | ------------------------------------------------------------------------------- |
| `src/networks.ts` | **All addresses**, both networks — vault, batchers, cUSDC, share wrapper, USDC. |
| `src/abis.ts`     | **Minimal ABIs** — only the functions/events the flows touch.                   |
| `src/sdk.ts`      | Wires `ZamaSDK` to viem clients. The one piece of setup boilerplate.            |
| `src/deposit.ts`  | The deposit lifecycle, step by step.                                            |
| `src/withdraw.ts` | Both withdraw paths (async redeem + fast unshield).                             |
| `src/index.ts`    | CLI + the `balance` (user-decrypt) example.                                     |
| `src/tx.ts`       | Tiny plan/execute + logging helper (not part of the integration).               |

---

## SDK setup (the only boilerplate)

See `src/sdk.ts`. The pattern:

1. Start from the built-in chain preset (`mainnet` / `sepolia` from
   `@zama-fhe/sdk`). It already carries every FHE system-contract address.
2. Override `network` (your RPC) and optionally `relayerUrl` / `auth`.
3. Hand the SDK your viem `publicClient` + `walletClient` via `createConfig`
   from `@zama-fhe/sdk/viem`.
4. `new ZamaSDK(config)` — done. Use `sdk.encrypt` and `sdk.decryption.*`.

```ts
import { ZamaSDK, sepolia, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node"; // browser: import { web } from "@zama-fhe/sdk/web"

const fheChain = { ...sepolia, network: RPC_URL };
const config = createConfig({
  chains: [fheChain],
  relayers: { [fheChain.id]: node() },
  publicClient,
  walletClient,
  storage: memoryStorage, // browser: indexedDBStorage (persists the permit)
});
const sdk = new ZamaSDK(config);
```

**Browser note.** In a React app use `@zama-fhe/react-sdk` (`createConfig` from
`@zama-fhe/react-sdk/wagmi`, the `<ZamaProvider>`, and hooks like `useEncrypt`,
`useDecryptValues`, `useGrantPermit`). It is a thin wrapper over exactly the
calls shown here — the contract calls and encrypt/decrypt semantics are
identical.

-
