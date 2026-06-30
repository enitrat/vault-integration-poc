import { parseUnits, decodeEventLog, type Log } from "viem"
import { NETWORKS } from "./networks.ts"
import { confidentialWrapperAbi, batcherAbi, erc4626Abi } from "./abis.ts"
import { step, info, sendOrPlan } from "./tx.ts"
import type { Runtime } from "./sdk.ts"

/**
 * Withdraw from the vault. There are two paths; this file demonstrates both
 * because they exercise different FHE touchpoints.
 *
 *   A) ASYNC REDEEM (batched) — the mirror image of deposit. You ENCRYPT a
 *      share amount and push it to the redeem batcher; after the batch settles
 *      you claim cUSDC. Only ENCRYPT is involved.
 *
 *   B) FAST REDEEM (unshield → ERC-4626 redeem) — for users who want cleartext
 *      USDC immediately. This is where DECRYPT shows up:
 *        ENCRYPT shares → unwrap (burns, opens a public decryption) →
 *        DECRYPT the burnt amount → finalizeUnwrap (mints clear ERC-4626 shares)
 *        → ERC-4626 redeem (clear shares → USDC).
 */
export async function withdraw(rt: Runtime, humanAmount: string, execute: boolean): Promise<void> {
  const d = NETWORKS[rt.network]
  const shares = parseUnits(humanAmount, 6)
  const user = rt.account.address

  console.log(`\n=== WITHDRAW ${humanAmount} shares from vault (${rt.network}) ===`)
  info("user", user)
  info("csteakcUSDC", d.confidentialShare)

  // =========================================================================
  // PATH A — async redeem via the batcher (encrypt only)
  // =========================================================================
  console.log("\n--- Path A: async redeem (batched) ---")

  step("ENCRYPT share amount (euint64) against csteakcUSDC")
  const encrypted = await rt.sdk.encrypt({
    values: [{ type: "euint64", value: shares }],
    contractAddress: d.confidentialShare,
    userAddress: user,
  })
  const handle = encrypted.encryptedValues[0]!
  info("handle", handle)

  step("confidentialTransferAndCall → redeemBatcher")
  await sendOrPlan(rt, execute, {
    what: "Move encrypted shares into the redeem batcher's current batch",
    address: d.confidentialShare,
    abi: confidentialWrapperAbi,
    functionName: "confidentialTransferAndCall",
    args: [d.redeemBatcher, handle, encrypted.inputProof, "0x"],
  })

  step("wait for batch to settle, then claim cUSDC")
  await sendOrPlan(rt, execute && false, {
    what: "Claim your cUSDC once the redeem batch is Finalized",
    address: d.redeemBatcher,
    abi: batcherAbi,
    functionName: "claim",
    args: ["<finalizedBatchId>", user],
  })

  // =========================================================================
  // PATH B — fast redeem (unshield, then ERC-4626 redeem). DECRYPT touchpoint.
  // =========================================================================
  console.log("\n--- Path B: fast redeem (unshield + ERC-4626) ---")

  // `unwrap` burns confidential shares and opens an ASYNC public decryption of
  // the burnt amount. It emits `UnwrapRequested`; `unwrapRequestId` is the
  // handle we decrypt in the next step.
  step("ENCRYPT + unwrap (burn confidential shares, open decryption)")
  const unwrapEnc = await rt.sdk.encrypt({
    values: [{ type: "euint64", value: shares }],
    contractAddress: d.confidentialShare,
    userAddress: user,
  })
  const unwrapTx = await sendOrPlan(rt, execute, {
    what: "Burn confidential shares; the chain opens a public decryption",
    address: d.confidentialShare,
    abi: confidentialWrapperAbi,
    functionName: "unwrap",
    args: [user, user, unwrapEnc.encryptedValues[0]!, unwrapEnc.inputProof],
  })

  // --- DECRYPT the burnt amount ◀── THE KEY DECRYPT TOUCHPOINT -----------------
  // Public decryption: no user signature needed (unlike reading your private
  // balance, which is permit-gated — see README). We pull `unwrapRequestId`
  // from the tx logs, ask the relayer to decrypt it, and get back the cleartext
  // plus a proof the on-chain `finalizeUnwrap` will verify.
  step("DECRYPT burnt amount (public decryption)");
  let unwrapRequestId = "0x<unwrapRequestId from UnwrapRequested event>"
  let cleartext: bigint | string = "<decrypted amount>"
  let decryptionProof = "0x<decryptionProof>"
  if (execute && unwrapTx) {
    const receipt = await rt.publicClient.waitForTransactionReceipt({ hash: unwrapTx })
    unwrapRequestId = findUnwrapRequestId(receipt.logs) ?? unwrapRequestId
    info("unwrapRequestId", unwrapRequestId)
    const decrypted = await rt.sdk.decryption.decryptPublicValues([unwrapRequestId as `0x${string}`])
    cleartext = decrypted.clearValues[unwrapRequestId as `0x${string}`] as bigint
    decryptionProof = decrypted.decryptionProof
    info("cleartext", cleartext)
  } else {
    info("note", "run with --execute to perform the real public decryption")
  }

  step("finalizeUnwrap (settle with decrypted cleartext + proof)")
  await sendOrPlan(rt, execute, {
    what: "Finalize the unwrap; mints clear ERC-4626 vault shares",
    address: d.confidentialShare,
    abi: confidentialWrapperAbi,
    functionName: "finalizeUnwrap",
    args: [unwrapRequestId, cleartext, decryptionProof],
  })

  step("ERC-4626 redeem (clear shares → USDC)")
  await sendOrPlan(rt, execute, {
    what: "Burn the clear ERC-4626 shares and receive underlying USDC",
    address: d.morphoVault,
    abi: erc4626Abi,
    functionName: "redeem",
    args: [shares, user, user],
  })

  console.log(`\n✓ withdraw flows complete (${execute ? "executed" : "plan only"}).`)
}

function findUnwrapRequestId(logs: readonly Log[]): string | null {
  for (const log of logs) {
    try {
      const decoded = decodeEventLog({ abi: confidentialWrapperAbi, data: log.data, topics: log.topics })
      if (decoded.eventName === "UnwrapRequested") {
        return (decoded.args as { unwrapRequestId: string }).unwrapRequestId
      }
    } catch {
      // not one of our events — skip
    }
  }
  return null
}
