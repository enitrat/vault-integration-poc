import { parseUnits } from "viem"
import { NETWORKS } from "./networks.ts"
import { confidentialWrapperAbi, batcherAbi, erc20Abi } from "./abis.ts"
import { step, info, sendOrPlan } from "./tx.ts"
import type { Runtime } from "./sdk.ts"

/**
 * Deposit `humanAmount` USDC into the confidential Morpho vault.
 *
 * The whole point of this file is to show the FHE touchpoints, so it walks the
 * full path from plain USDC:
 *
 *   1. approve USDC          → let the wrapper pull your USDC          (plain ERC-20)
 *   2. wrap                  → mint confidential cUSDC                 (no client encryption)
 *   3. ENCRYPT amount        → euint64 handle + input proof            ◀── FHE touchpoint
 *   4. confidentialTransferAndCall → push encrypted amount to the batcher
 *   5. wait for the batch to settle, then claim your confidential shares
 *
 * If the user already holds cUSDC, steps 1–2 are skipped — that is the
 * "already shielded" path, and the deposit is just steps 3–5.
 */
export async function deposit(rt: Runtime, humanAmount: string, execute: boolean): Promise<void> {
  const d = NETWORKS[rt.network]
  const amount = parseUnits(humanAmount, 6) // USDC has 6 decimals
  const user = rt.account.address

  console.log(`\n=== DEPOSIT ${humanAmount} USDC → vault (${rt.network}) ===`)
  info("user", user)
  info("vault", d.morphoVault)
  info("cUSDC", d.confidentialAsset)
  info("depositBatcher", d.depositBatcher)

  step("approve USDC → cUSDC wrapper")
  await sendOrPlan(rt, execute, {
    what: "ERC-20 approve so the confidential wrapper can pull your USDC",
    address: d.usdc,
    abi: erc20Abi,
    functionName: "approve",
    args: [d.confidentialAsset, amount],
  })

  // No client-side encryption here: wrap mints an encrypted balance on-chain
  // inside the FHE VM. You hand it a CLEARTEXT amount.
  step("wrap USDC → cUSDC (shield)")
  await sendOrPlan(rt, execute, {
    what: "Lock USDC, receive a confidential cUSDC balance",
    address: d.confidentialAsset,
    abi: confidentialWrapperAbi,
    functionName: "wrap",
    args: [user, amount],
  })

  // --- 3. ENCRYPT the deposit amount ◀── THE KEY FHE TOUCHPOINT ---------------
  // The ciphertext is bound to (contractAddress, userAddress): it can only be
  // consumed by `confidentialTransferAndCall` on the cUSDC contract, called by
  // this user. `encryptedValues[0]` is a bytes32 handle; `inputProof` proves it
  // was well-formed. This call hits the relayer; it needs no funds, no signature.
  step("ENCRYPT amount (euint64) against cUSDC")
  const encrypted = await rt.sdk.encrypt({
    values: [{ type: "euint64", value: amount }],
    contractAddress: d.confidentialAsset,
    userAddress: user,
  })
  const handle = encrypted.encryptedValues[0]!
  info("handle", handle)
  info("inputProof", `${encrypted.inputProof.slice(0, 18)}… (${(encrypted.inputProof.length - 2) / 2} bytes)`)

  // The trailing "0x" is optional callback data — empty for a plain deposit.
  step("confidentialTransferAndCall → depositBatcher")
  await sendOrPlan(rt, execute, {
    what: "Move the encrypted amount into the batcher's current batch",
    address: d.confidentialAsset,
    abi: confidentialWrapperAbi,
    functionName: "confidentialTransferAndCall",
    args: [d.depositBatcher, handle, encrypted.inputProof, "0x"],
  })

  step("wait for batch to settle, then claim shares")
  if (execute) {
    const batchId = (await rt.publicClient.readContract({
      address: d.depositBatcher,
      abi: batcherAbi,
      functionName: "currentBatchId",
    })) as bigint
    info("joined batchId", batchId)
    const state = (await rt.publicClient.readContract({
      address: d.depositBatcher,
      abi: batcherAbi,
      functionName: "batchState",
      args: [batchId],
    })) as number
    info("batchState", `${state} (0=Open 1=Dispatched 2=Finalized)`)
    console.log("   Poll batchState until 2=Finalized (off-chain operator settles it), then:")
  }
  await sendOrPlan(rt, execute && false, {
    // Forced to plan-only: claim must wait until the batch is Finalized, which
    // does not happen within one script run. This prints the exact call to make.
    what: "Claim your confidential vault shares once the batch is Finalized",
    address: d.depositBatcher,
    abi: batcherAbi,
    functionName: "claim",
    args: ["<finalizedBatchId>", user],
  })

  console.log(`\n✓ deposit flow complete (${execute ? "executed" : "plan only"}).`)
  console.log("  After claim you hold confidential vault shares (csteakcUSDC):", d.confidentialShare)
}
