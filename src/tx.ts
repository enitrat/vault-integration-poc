import type { Abi, Address } from "viem"
import type { Runtime } from "./sdk.ts"

let stepCounter = 0

export function step(title: string): void {
  stepCounter += 1
  console.log(`\n── step ${stepCounter}: ${title} ${"─".repeat(Math.max(0, 48 - title.length))}`)
}

export function info(label: string, value: unknown): void {
  const rendered =
    typeof value === "string"
      ? value
      : JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  console.log(`   ${label.padEnd(18)} ${rendered}`)
}

export interface CallPlan {
  what: string
  address: Address
  abi: Abi
  functionName: string
  args: readonly unknown[]
}

/**
 * Either send a contract call, or — in PLAN mode — just print exactly what
 * would be sent. This is what makes the script a safe "simulation": every
 * encrypt/decrypt actually runs against the relayer, but on-chain writes are
 * only described unless you pass `--execute` with a funded key.
 */
export async function sendOrPlan(rt: Runtime, execute: boolean, plan: CallPlan): Promise<`0x${string}` | null> {
  console.log(`   → ${plan.what}`)
  info("contract", plan.address)
  info("function", plan.functionName)
  info("args", plan.args.map(stringifyArg))

  if (!execute) {
    console.log("   (plan mode — not broadcast)")
    return null
  }
  if (!rt.canBroadcast) {
    throw new Error("--execute requires PRIVATE_KEY in your environment.")
  }

  const hash = await rt.walletClient.writeContract({
    account: rt.account,
    chain: rt.walletClient.chain,
    address: plan.address,
    abi: plan.abi,
    functionName: plan.functionName,
    args: plan.args as never,
  })
  info("tx hash", hash)
  const receipt = await rt.publicClient.waitForTransactionReceipt({ hash })
  info("status", receipt.status)
  return hash
}

function stringifyArg(arg: unknown): unknown {
  if (typeof arg === "bigint") return arg.toString()
  if (typeof arg === "string" && arg.length > 24) return `${arg.slice(0, 12)}…${arg.slice(-8)}`
  return arg
}
