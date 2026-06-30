import { createRuntime } from "./sdk.ts"
import { resolveNetwork, NETWORKS } from "./networks.ts"
import { deposit } from "./deposit.ts"
import { withdraw } from "./withdraw.ts"
import { step, info } from "./tx.ts"

/**
 * Tiny CLI:
 *
 *   bun run deposit  --amount 10 [--network sepolia|mainnet] [--execute]
 *   bun run withdraw --amount 10 [--network sepolia|mainnet] [--execute]
 *   bun run balance            [--network sepolia|mainnet]
 *
 * Without --execute the script runs in PLAN mode: every FHE encrypt/decrypt
 * runs for real against the relayer, but on-chain writes are only printed.
 */
function getFlag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i !== -1 ? process.argv[i + 1] : undefined
}
function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

async function main(): Promise<void> {
  const command = process.argv[2]
  const network = resolveNetwork(getFlag("network") ?? process.env.NETWORK)
  const amount = getFlag("amount") ?? "10"
  const execute = hasFlag("execute")

  const rt = createRuntime(network)
  console.log(`network: ${network}    mode: ${execute ? "EXECUTE (broadcasting)" : "PLAN (dry-run)"}`)
  if (execute && !rt.canBroadcast) {
    throw new Error("--execute needs PRIVATE_KEY in your .env")
  }

  switch (command) {
    case "deposit":
      await deposit(rt, amount, execute)
      break
    case "withdraw":
      await withdraw(rt, amount, execute)
      break
    case "balance":
      await showBalance(rt)
      break
    default:
      console.log("Usage: bun run src/index.ts <deposit|withdraw|balance> [--amount N] [--network sepolia|mainnet] [--execute]")
      process.exit(1)
  }
}

/**
 * Read your CONFIDENTIAL cUSDC balance. The on-chain value is a ciphertext
 * handle; turning it into a number is a USER decryption — permit-gated, unlike
 * the public decryption used in `finalizeUnwrap`.
 *
 *   1. `confidentialBalanceOf` returns a bytes32 handle.
 *   2. The user signs an EIP-712 permit ONCE (the SDK manages the keypair +
 *      signature; `decryptValues` triggers it on first use and caches it).
 *   3. The relayer re-encrypts the ciphertext to the user's transport key and
 *      the SDK decrypts it locally to a bigint.
 */
async function showBalance(rt: ReturnType<typeof createRuntime>): Promise<void> {
  const d = NETWORKS[rt.network]
  const user = rt.account.address
  console.log(`\n=== CONFIDENTIAL BALANCE (${rt.network}) ===`)
  info("user", user)

  step("read confidentialBalanceOf → ciphertext handle")
  const handle = (await rt.publicClient.readContract({
    address: d.confidentialAsset,
    abi: [
      {
        type: "function",
        name: "confidentialBalanceOf",
        stateMutability: "view",
        inputs: [{ name: "account", type: "address" }],
        outputs: [{ name: "", type: "bytes32" }],
      },
    ],
    functionName: "confidentialBalanceOf",
    args: [user],
  })) as `0x${string}`
  info("handle", handle)

  step("USER-decrypt the handle (permit-gated, EIP-712)")
  if (!rt.canBroadcast) {
    info("note", "user decryption needs a real PRIVATE_KEY to sign the permit — set one in .env")
    return
  }
  const clear = await rt.sdk.decryption.decryptValues([
    { encryptedValue: handle, contractAddress: d.confidentialAsset },
  ])
  info("cleartext cUSDC", clear[handle])
}

main().catch((err) => {
  console.error("\n✗", err instanceof Error ? err.message : err)
  process.exit(1)
})
